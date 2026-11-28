import type { Metadata } from "next";
import "./globals.css";

// Şablondaki Geist fontu kaldırıldı: yalnızca "latin" alt kümesiyle
// yüklendiği için ş, ğ, İ gibi Türkçe karakterler yedek fonta düşüyordu.
// Sistem fontu (globals.css) Türkçeyi eksiksiz gösterir ve ağdan indirme gerektirmez.
export const metadata: Metadata = {
  title: "Demirtaş Yapı Market",
  description: "Ön muhasebe, stok ve saha satış sistemi",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
