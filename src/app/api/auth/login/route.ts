// Giriş uç noktası. Henüz oturum olmadığı için withApi(roller, ...)
// sarmalayıcısını KULLANAMAYIZ (o, zaten giriş yapılmış olmayı varsayar);
// CSRF kontrolünü burada elle çağırıyoruz.
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { normalizeEmail } from "@/lib/auth/email";
import { createSession } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { isSameOriginRequest, csrfRejectedResponse } from "@/lib/security/csrf";

const MAX_FAILURES = 10;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
// Süreç başına bir kez üretilir; hiçbir parolayla eşleşmez.
const dummyHash = hashPassword(crypto.randomUUID());

const loginSchema = z.object({
  // Önce normalleştir, sonra doğrula: "Patron@..." ve "PATRON@DEMİRTAS..."
  // da kayıtlı küçük harfli adresle eşleşsin. Parolaya DOKUNULMAZ; parolalar
  // büyük/küçük harfe duyarlıdır.
  email: z
    .string()
    .transform(normalizeEmail)
    .pipe(z.string().email("Geçerli bir e-posta adresi girin.")),
  password: z.string().min(1, "Parola boş olamaz."),
});

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return csrfRejectedResponse();
  }

  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Geçersiz giriş verisi.", details: parsed.error.issues },
      { status: 400 },
    );
  }

  const { email, password } = parsed.data;
  const windowStart = new Date(Date.now() - ATTEMPT_WINDOW_MS);

  // Veritabanı kapalıysa genel bir 500 yerine ne olduğunu söyleyen bir
  // mesaj dönüyoruz; aksi halde kullanıcı bunu "yanlış parola" sanıyor.
  let user;
  try {
    const failures = await db.loginAttempt.count({ where: { email, createdAt: { gte: windowStart } } });
    if (failures >= MAX_FAILURES) {
      return Response.json(
        { error: "Çok fazla hatalı deneme yapıldı. 15 dakika sonra tekrar deneyin." },
        { status: 429 },
      );
    }
    user = await db.user.findUnique({ where: { email } });
  } catch (error) {
    console.error("[login] veritabanı hatası:", error);
    return Response.json(
      { error: "Veritabanına ulaşılamıyor. Sunucu yöneticisine haber verin." },
      { status: 503 },
    );
  }

  // Kullanıcı bulunamadıysa VE yanlış parola durumunda AYNI genel mesajı
  // döndürüyoruz ("e-posta veya parola hatalı"); farklı mesajlar
  // ("kullanıcı yok" / "parola yanlış") bir saldırganın hangi e-postaların
  // sistemde kayıtlı olduğunu anlamasına (user enumeration) yol açar.
  // Kullanıcı yoksa da sahte bir hash doğrulanır: yanıt süresinden "bu e-posta
  // kayıtlı mı" anlaşılmasın.
  const passwordValid = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
  if (!user || !user.isActive || !passwordValid) {
    await db.loginAttempt.create({ data: { email } });
    return Response.json(
      { error: "E-posta veya parola hatalı." },
      { status: 401 },
    );
  }

  await createSession({
    userId: user.id,
    role: user.role,
    fullName: user.fullName,
    sessionVersion: user.sessionVersion,
  });
  // Başarılı giriş sayacı sıfırlar.
  await db.loginAttempt.deleteMany({ where: { email } });

  await writeAuditLog({
    userId: user.id,
    action: "LOGIN",
    entityType: "User",
    entityId: user.id,
  });

  return Response.json({ role: user.role, fullName: user.fullName });
}
