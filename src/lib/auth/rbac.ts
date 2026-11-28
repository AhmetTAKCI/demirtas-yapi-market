// Yetkilendirme (RBAC) yardımcıları.
//
// Kural: HER API route handler'ı, kendi başında requireRole(...) çağırır.
// Arayüzde bir menü öğesini gizlemek sadece kullanıcı deneyimi içindir;
// gerçek güvenlik sınırı burasıdır. Brif bunu açıkça istiyor: "yetkisiz
// işlemler sunucu tarafında engellenmeli".
import "server-only";
// bkz. jwt.ts'teki not: Role'ü hafif enums.ts dosyasından alıyoruz.
import { Role } from "@/generated/prisma/enums";
import { getSession, type SessionPayload } from "./session";

export class AuthError extends Error {
  readonly status: 401 | 403;
  constructor(status: 401 | 403, message: string) {
    super(message);
    this.status = status;
    this.name = "AuthError";
  }
}

// Sadece "giriş yapılmış mı" kontrolü — rol farketmez.
export async function requireSession(): Promise<SessionPayload> {
  const session = await getSession();
  if (!session) {
    throw new AuthError(401, "Oturum bulunamadı, lütfen giriş yapın.");
  }
  return session;
}

// "Giriş yapılmış VE rolü izin verilenler arasında mı" kontrolü.
// Kullanım: const session = await requireRole([Role.PATRON, Role.MUHASEBE]);
export async function requireRole(allowedRoles: Role[]): Promise<SessionPayload> {
  const session = await requireSession();
  if (!allowedRoles.includes(session.role)) {
    throw new AuthError(
      403,
      `Bu işlem için yetkiniz yok (gerekli rol: ${allowedRoles.join(", ")}).`,
    );
  }
  return session;
}

// Route handler'larda try/catch tekrarını azaltan yardımcı: AuthError'ı
// uygun HTTP durum koduna ve Türkçe mesaja çevirir.
export function authErrorToResponse(error: unknown): Response | null {
  if (error instanceof AuthError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return null;
}

// Sayfa seviyesinde erişim haritası — middleware.ts burayı kullanır.
// NOT: Bu harita sadece sayfa YÖNLENDİRMESİ için bir kolaylıktır; her API
// rotasının kendi requireRole çağrısının yerini TUTMAZ.
export const PAGE_ACCESS: Record<string, Role[]> = {
  "/panel": [Role.PATRON],
  "/cari": [Role.PATRON, Role.MUHASEBE],
  "/stok": [Role.PATRON, Role.MUHASEBE, Role.DEPO],
  "/siparisler": [Role.PATRON, Role.MUHASEBE, Role.DEPO, Role.SATISCI],
  "/faturalar": [Role.PATRON, Role.MUHASEBE],
  "/cekler": [Role.PATRON, Role.MUHASEBE],
  "/kullanicilar": [Role.PATRON],
  "/aktarim": [Role.PATRON, Role.MUHASEBE],
};
