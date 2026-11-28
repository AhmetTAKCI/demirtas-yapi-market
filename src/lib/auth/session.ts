// Çereze (cookie) dayalı oturum okuma/yazma. Sadece Node çalışma zamanında
// (Server Component, Route Handler, Server Action) kullanılır — middleware.ts
// içinde DEĞİL (bkz. jwt.ts'teki not). "server-only" paketi, bu dosyanın
// yanlışlıkla istemci (tarayıcı) tarafına paketlenmesini derleme anında
// engeller.
import "server-only";
import { cookies } from "next/headers";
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
export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}
