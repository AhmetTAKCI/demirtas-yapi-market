// KULLANICI YÖNETİMİ (Modül 01): ekleme, rol/aktiflik değişikliği, parola sıfırlama.
// Yalnız patron çağırır (rotalarda zorlanır). Kullanıcı SİLİNMEZ, pasifleştirilir:
// eski sipariş ve işlem kayıtları kime ait olduğunu kaybetmemeli.
import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { writeAuditLog } from "@/lib/audit";
import { hashPassword } from "@/lib/auth/password";
import { normalizeEmail } from "@/lib/auth/email";
import type { SessionPayload } from "@/lib/auth/session";

const roleEnum = z.enum(["PATRON", "MUHASEBE", "DEPO", "SATISCI"]);

// bcrypt yalnız ilk 72 baytı kullanır; daha uzunu sessizce kesilmesin diye reddedilir.
const password = z
  .string()
  .min(8, "Parola en az 8 karakter olmalı.")
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "Parola çok uzun (en fazla 72 bayt).")
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), "Parolada en az bir harf ve bir rakam olmalı.");

export const createUserSchema = z.object({
  email: z.string().transform(normalizeEmail).pipe(z.string().email("Geçerli bir e-posta girin.")),
  fullName: z.string().trim().min(3, "Ad soyad girin.").max(100),
  role: roleEnum,
  password,
});
export const updateUserSchema = z.object({
  fullName: z.string().trim().min(3).max(100),
  role: roleEnum,
  isActive: z.boolean(),
});
export const passwordSchema = z.object({ password });

// Parola özeti işlem kaydına ASLA yazılmaz; bu yüzden alanlar tek tek seçilir.
const PUBLIC = { id: true, email: true, fullName: true, role: true, isActive: true } as const;

export async function createUser(input: z.infer<typeof createUserSchema>, session: SessionPayload) {
  if (await db.user.findUnique({ where: { email: input.email } })) {
    throw new BusinessRuleError("Bu e-posta zaten kayıtlı.", 409);
  }
  const user = await db.user.create({
    data: { email: input.email, fullName: input.fullName, role: input.role, passwordHash: await hashPassword(input.password) },
    select: PUBLIC,
  });
  await writeAuditLog({ userId: session.userId, action: "USER_CREATE", entityType: "User", entityId: user.id, after: user });
  return user;
}

export async function updateUser(id: string, input: z.infer<typeof updateUserSchema>, session: SessionPayload) {
  const before = await db.user.findUnique({ where: { id }, select: PUBLIC });
  if (!before) throw new BusinessRuleError("Kullanıcı bulunamadı.", 404);
  // Patron kendini kilitleyemez: sistemde her zaman en az bir aktif patron kalır.
  if (id === session.userId && (!input.isActive || input.role !== "PATRON")) {
    throw new BusinessRuleError("Kendi hesabınızı pasifleştiremez veya rolünüzü değiştiremezsiniz.", 409);
  }
  const after = await db.user.update({ where: { id }, data: input, select: PUBLIC });
  await writeAuditLog({ userId: session.userId, action: "USER_UPDATE", entityType: "User", entityId: id, before, after });
  return after;
}

export async function resetPassword(id: string, newPassword: string, session: SessionPayload) {
  const user = await db.user.findUnique({ where: { id }, select: PUBLIC });
  if (!user) throw new BusinessRuleError("Kullanıcı bulunamadı.", 404);
  await db.user.update({
    where: { id },
    // sürüm artışı: bu kullanıcının açık tüm oturumları anında düşer.
    data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
  });
  await db.loginAttempt.deleteMany({ where: { email: user.email } });
  await writeAuditLog({ userId: session.userId, action: "USER_PASSWORD_RESET", entityType: "User", entityId: id });
}
