// Oturum token'ının imzalanması/doğrulanması — next/headers'a bağımlı
// DEĞİLDİR, bu yüzden hem route handler'larda/server action'larda hem de
// Edge runtime'da çalışan middleware.ts içinde güvenle kullanılabilir.
// Çerez okuma/yazma (next/headers.cookies()) ise ayrı dosyada: session.ts.
import { SignJWT, jwtVerify } from "jose";
// Dikkat: Role'ü "@/generated/prisma/client" yerine "@/generated/prisma/enums"
// dosyasından alıyoruz. client.ts, Node'a özgü modülleri (node:path, node:url)
// içe aktarıyor; bu dosya ise hem Node runtime'da (route handler'lar) hem de
// Edge runtime'da (middleware/proxy) çalışmak zorunda, bu yüzden tamamen
// bağımlılıksız olan enums.ts'yi tercih ediyoruz.
import type { Role } from "@/generated/prisma/enums";

export const SESSION_COOKIE_NAME = "dym_session";
export const SESSION_DURATION_SECONDS = 8 * 60 * 60; // 8 saatlik mesai oturumu.

export type SessionPayload = {
  userId: string;
  role: Role;
  fullName: string;
  // Parola sıfırlanınca değişir; eski sürümlü token'lar geçersiz olur.
  sessionVersion: number;
};

function getSecretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    // Zayıf/boş bir anahtarla üretime çıkmak imzayı tahmin edilebilir kılar;
    // bu yüzden erken ve gürültülü şekilde hata veriyoruz.
    throw new Error(
      "AUTH_SECRET tanımlı değil veya çok kısa. .env dosyasını kontrol edin.",
    );
  }
  return new TextEncoder().encode(secret);
}

// Mobil oturum uzun sürer: satışçı günlerce çevrimdışı kalabilir. Pasifleştirme ve
// parola sıfırlama her istekte denetlendiği için token yine anında iptal edilebilir.
export const MOBILE_SESSION_SECONDS = 30 * 24 * 60 * 60;

export async function signSessionToken(payload: SessionPayload, durationSeconds = SESSION_DURATION_SECONDS): Promise<string> {
  return new SignJWT({ role: payload.role, fullName: payload.fullName, sv: payload.sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${durationSeconds}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(
  token: string,
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (typeof payload.sub !== "string") return null;
    return {
      userId: payload.sub,
      role: payload.role as Role,
      fullName: payload.fullName as string,
      sessionVersion: typeof payload.sv === "number" ? payload.sv : 0,
    };
  } catch {
    // İmza geçersiz, süresi dolmuş veya bozulmuş bir token — oturum yok say.
    return null;
  }
}
