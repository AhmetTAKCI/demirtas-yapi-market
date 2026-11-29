import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next 16'nın "Cache Components" özelliği, varsayılanı statik/ISR
  // üretime göre optimize eder ve cookies()/headers() gibi dinamik erişimleri
  // bir Suspense sınırına almayı zorunlu kılar. Bu uygulamanın tamamı oturuma
  // (cookie) bağlı, her zaman dinamik render edilen bir iç sistemdir (sahte
  // statik önbellekleme getirisi yoktur); bu yüzden özelliği kapatıp
  // standart istek-bazlı render'a geri dönüyoruz.

  // pdfkit kendi veri dosyalarını (font metrikleri) __dirname üzerinden diskten
  // okur; paketlenirse bu yollar bozulur. Paketlemeden, node_modules'tan yüklensin.
  serverExternalPackages: ["pdfkit"],

  // PDF fontları çalışma anında diskten okunur; canlı ortama (ör. Vercel)
  // yüklenen dosyalara dahil edilmeleri için açıkça belirtiyoruz.
  outputFileTracingIncludes: {
    "/api/parties/[id]/statement": ["./src/server/pdf/fonts/**"],
  },

  // Tüm yanıtlara güvenlik başlıkları: sayfa başka sitede çerçevelenemez
  // (clickjacking), içerik türü tahmin edilmez, formlar dışarı gönderilemez.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },

  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
