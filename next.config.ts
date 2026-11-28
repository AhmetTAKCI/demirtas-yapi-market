import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next 16'nın "Cache Components" özelliği, varsayılanı statik/ISR
  // üretime göre optimize eder ve cookies()/headers() gibi dinamik erişimleri
  // bir Suspense sınırına almayı zorunlu kılar. Bu uygulamanın tamamı oturuma
  // (cookie) bağlı, her zaman dinamik render edilen bir iç sistemdir (sahte
  // statik önbellekleme getirisi yoktur); bu yüzden özelliği kapatıp
  // standart istek-bazlı render'a geri dönüyoruz.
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
