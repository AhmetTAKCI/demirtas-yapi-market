import type { ReactNode } from "react";
import { getSession } from "@/lib/auth/session";
import { LogoutButton } from "./logout-button";

// Bu grup altındaki tüm sayfalar oturuma (cookie) bağlıdır ve asla statik
// olarak önbelleğe alınmamalıdır; her istekte yeniden render edilir.
export const dynamic = "force-dynamic";

const ROLE_LABELS: Record<string, string> = {
  PATRON: "Patron",
  MUHASEBE: "Muhasebe",
  DEPO: "Depo",
  SATISCI: "Satışçı",
};

// Bu düzen (layout), parantezli "(dashboard)" grubundaki TÜM sayfalarda
// (panel, cari, stok, siparisler, faturalar, kullanicilar) ortak üst bar'ı
// sağlar. Parantezli klasör adı Next.js'te URL'e yansımaz, sadece dosya
// organizasyonu amaçlıdır.
//
// Buradaki getSession() çağrısı middleware'in YERİNE geçmez: middleware zaten
// oturumsuz/erişimsiz isteği bu sayfaya hiç ulaştırmadan yönlendirmiştir.
// Burada sadece üst barda isim/rol göstermek için session'ı okuyoruz.
export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getSession();

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
        <span className="text-sm font-semibold text-slate-900">
          Demirtaş Yapı Market
        </span>
        {session && (
          <div className="flex items-center gap-3 text-sm text-slate-600">
            <span>{session.fullName}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {ROLE_LABELS[session.role] ?? session.role}
            </span>
            <LogoutButton />
          </div>
        )}
      </header>
      <main className="px-6 py-8">{children}</main>
    </div>
  );
}
