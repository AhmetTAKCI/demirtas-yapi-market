import type { ReactNode } from "react";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { PAGE_ACCESS } from "@/lib/auth/rbac";
import { LogoutButton } from "./logout-button";

const NAV_ITEMS = [
  { href: "/panel", label: "Panel" },
  { href: "/asistan", label: "Asistan" },
  { href: "/siparisler", label: "Siparişler" },
  { href: "/cari", label: "Cari" },
  { href: "/faturalar", label: "Faturalar" },
  { href: "/cekler", label: "Çekler" },
  { href: "/stok", label: "Stok" },
  { href: "/aktarim", label: "Veri Aktarımı" },
  { href: "/kullanicilar", label: "Kullanıcılar" },
  { href: "/islem-kaydi", label: "İşlem Kaydı" },
];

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

  // Menü, proxy.ts'in kullandığı aynı PAGE_ACCESS haritasından üretilir;
  // böylece kullanıcı yalnızca girebileceği sayfaların bağlantısını görür
  // ve menü ile erişim kuralları birbirinden ayrışamaz.
  const navItems = NAV_ITEMS.filter(
    (item) => session && PAGE_ACCESS[item.href]?.includes(session.role),
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3">
        <div className="flex flex-wrap items-center gap-6">
          <span className="text-sm font-semibold text-slate-900">
            Demirtaş Yapı Market
          </span>
          <nav className="flex flex-wrap gap-1 text-sm">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-md px-2.5 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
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
