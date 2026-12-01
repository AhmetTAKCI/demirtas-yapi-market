# Yapay zekâ beyanı

Bu projede yapay zekâ araçlarını yoğun kullandım. Aşağıda hangi aracın hangi işte kullanıldığı yazıyor.

| Araç | Nerede |
|---|---|
| **Claude Code (Anthropic, Claude Opus 5.5)**, VS Code içinde | Kodun tamamına yakınının yazımı (web, mobil, testler, veri aktarımı, e-Fatura), hata ayıklama, uçtan uca test betikleri, Vercel/Neon/Expo yayın adımları, README ve 36. saat raporu taslağı |
| **Claude Code** | Pazarlama: rakip fiyatlarının resmî sayfalardan okunması, anahtar kelime önerileri, kampanya metinleri, takvim, hedef tablosu, tanıtım sitesi, tasarımlar, broşür ve demo videosunun kodla üretimi |
| **Google Gemini API** (gemini-flash-lite, gemini-3.5-flash) | Yalnız ürünün içindeki Modül 09 asistanı; geliştirmede kullanılmadı |

**Görsel üretim modeli kullanılmadı:** tasarımlar HTML/CSS ile, ekranlar çalışan sistemden alındı (test veritabanı, demo verisi).

## Bana ait olanlar
Teknoloji ve modül sırası, hangi özelliğin gerekip gerekmediği, ekran ve düğme istekleri, tarayıcıda deneme ve hata bildirimi, hesapların açılması ve yayın kararları.

## Doğrulama
- 211 birim testi (KDV, iskonto, yaşlandırma, stok, aktarım, mobil kuyruk); test veritabanında uçtan uca senaryolar.
- e-Fatura çıktısı GİB'in resmî XSD'siyle doğrulandı; schematron çalıştırılmadı.
- Canlıda rol erişimi, aktarım, PDF, kur, mobil API, asistan ve demo formu denendi.

## Yapay zekânın yaptığı ve düzeltilen hatalar (örnek)
- Risk hesabında sevk edilmiş ama faturalanmamış mal sayılmıyordu.
- Faturada net + KDV, yuvarlama yüzünden toplamı tutmuyordu.
- Yayında mobil API klasörü yanlışlıkla dışlanmıştı.
- README'deki kontrol sayısı yanlış yazılmıştı (29 değil 36).

Kimlik bilgileri depoya konmadı. Pazarlama dosyalarındaki maliyet ve dönüşüm oranları ölçüm değil, belgelerde belirtildiği gibi planlama varsayımıdır.
