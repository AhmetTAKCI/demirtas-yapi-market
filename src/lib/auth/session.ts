// Çereze (cookie) dayalı oturum okuma/yazma. Sadece Node çalışma zamanında
// (Server Component, Route Handler, Server Action) kullanılır — middleware.ts
// içinde DEĞİL (bkz. jwt.ts'teki not). "server-only" paketi, bu dosyanın
// yanlışlıkla istemci (tarayıcı) tarafına paketlenmesini derleme anında
// engeller.
import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  SESSION_DURATION_SECONDS,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "./jwt";

export type { SessionPayload };

// Giriş başarılı olduğunda çağrılır: imzalı token'ı httpOnly çereze yazar.
// httpOnly olması, bir XSS açığında dahi JavaScript'in bu çerezi
// okuyamaması anlamına gelir — brifin istediği XSS korumasının oturum
// tarafındaki karşılığı budur.
export async function createSession(payload: SessionPayload): Promise<void> {
  const token = await signSessionToken(payload);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // "lax": çapraz-site bir form/istek bu çerezi taşımaz (temel CSRF
    // savunması), ama normal site-içi gezinmeyi bozmaz.
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  });
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

// Sunucu tarafında "şu an giriş yapan kim" sorusunun cevabı.
//
// İmza tek başına yetmez: token 8 saat geçerlidir, ama kullanıcı bu arada pasif
// yapılmış, rolü değişmiş veya parolası sıfırlanmış olabilir. Bu yüzden güncel
// durum her istekte veritabanından okunur; token'daki rol KULLANILMAZ.
// cache(): aynı istekte birden çok çağrı tek sorgu yapar.
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  // Mobil uygulama: Authorization: Bearer <token>. Bu başlık varsa çereze HİÇ
  // bakılmaz; withApi bu isteklerde CSRF kontrolünü atladığı için şart (bkz. csrf.ts).
  const authorization = (await headers()).get("authorization");
  if (authorization !== null) return authorization.startsWith("Bearer ") ? sessionFromToken(authorization.slice(7)) : null;

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return sessionFromToken(token);
});

export async function sessionFromToken(token: string): Promise<SessionPayload | null> {
  const payload = await verifySessionToken(token);
  if (!payload) return null;
  const user = await db.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, role: true, fullName: true, isActive: true, sessionVersion: true },
  });
  if (!user || !user.isActive || user.sessionVersion !== payload.sessionVersion) return null;
  return { userId: user.id, role: user.role, fullName: user.fullName, sessionVersion: user.sessionVersion };
}
