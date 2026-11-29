// Next.js 16 "proxy" dosya kuralı (eski adıyla "middleware"): her istekten
// ÖNCE, Edge runtime'da çalışır. Dosya adı ve dışa aktarılan fonksiyon adı
// `proxy` olmalıdır (Next.js'in yeni beklediği isim budur).
//
// Burada yaptığımız kontrol SAYFA SEVİYESİNDE bir kolaylıktır — kullanıcıyı
// yetkisiz bir ekranı görmeden login'e yönlendirir. GERÇEK güvenlik sınırı
// yine her API route'un kendi requireRole çağrısıdır (bkz. src/lib/api-handler.ts);
// biri bu kontrolü atlatsa bile (örn. doğrudan API'ye istek atarak) o
// kontrol orada ayrıca çalışır.
import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/jwt";
import { PAGE_ACCESS } from "@/lib/auth/page-access";

export const config = {
  // Statik dosyalar, API rotaları (kendi kontrolünü kendi yapıyor) ve
  // Next.js'in iç yollarını bu kontrolün dışında tutuyoruz.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|giris).*)"],
};

export async function proxy(request: NextRequest) {
  const matchedPrefix = Object.keys(PAGE_ACCESS).find((prefix) =>
    request.nextUrl.pathname.startsWith(prefix),
  );

  // Harita dışındaki yollar (ör. ana sayfa) herkese açıktır.
  if (!matchedPrefix) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    const loginUrl = new URL("/giris", request.url);
    loginUrl.searchParams.set("redirectTo", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  const allowedRoles = PAGE_ACCESS[matchedPrefix];
  if (!allowedRoles.includes(session.role)) {
    return NextResponse.redirect(new URL("/yetkisiz", request.url));
  }

  return NextResponse.next();
}
