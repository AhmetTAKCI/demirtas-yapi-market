// CSRF (Cross-Site Request Forgery) koruması — "aynı kaynak" (same-origin)
// denetimi.
//
// Oturum çerezimiz zaten `sameSite: "lax"` ile işaretli (bkz. auth/session.ts);
// bu tek başına çoğu tarayıcıda çapraz-site POST isteklerinin çerezi
// taşımasını engeller. Buna EK bir savunma katmanı olarak, durum
// değiştiren (POST/PUT/PATCH/DELETE) her istekte tarayıcının gönderdiği
// Origin başlığının bizim kendi adresimizle eşleştiğini doğruluyoruz.
// Normal bir form ya da fetch çağrısı bu başlığı sahte giremez; bu yüzden
// kontrol güvenilirdir.
import "server-only";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isSameOriginRequest(request: Request): boolean {
  if (!MUTATING_METHODS.has(request.method)) return true;

  // CSRF, tarayıcının çerezi KENDİLİĞİNDEN eklemesine dayanır. Authorization
  // başlığını tarayıcı kendiliğinden eklemez ve başka site CORS izni olmadan
  // ekleyemez; bu isteklerde oturum yalnız o başlıktan okunur (session.ts).
  if (request.headers.has("authorization")) return true;

  const origin = request.headers.get("origin");
  // Bazı eski istemciler Origin yerine sadece Referer gönderebilir;
  // ikisi de yoksa isteği reddetmek daha güvenlidir (fail-closed).
  const referer = request.headers.get("referer");
  const host = request.headers.get("host");
  if (!host) return false;

  const candidate = origin ?? referer;
  if (!candidate) return false;

  try {
    const candidateHost = new URL(candidate).host;
    return candidateHost === host;
  } catch {
    return false;
  }
}

export function csrfRejectedResponse(): Response {
  return Response.json(
    { error: "İstek kaynağı doğrulanamadı (CSRF koruması)." },
    { status: 403 },
  );
}
