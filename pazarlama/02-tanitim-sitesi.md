# 02 · Tanıtım sitesi: https://yapidefter.vercel.app

## Anahtar kelime araştırması (Google arama önerileri, Türkiye, 01.12.2026)
Arama hacmi için Google Ads hesabındaki Anahtar Kelime Planlayıcı gerekir; hesap açılmadığı için hacim verilmedi. Google'ın önerdiği gerçek sorgular:

| Niyet | Sorgular | Sitede nerede |
|---|---|---|
| Sektörel (ana) | hırdavat programı, hırdavat satış programı, hırdavat stok programı, yapı market programı, yapı market satış programı, nalbur programı | Başlık, H1, görsel metinleri |
| Saha | saha satış programı, mobil saha satış programı, plasiyer programı, plasiyer takip programı | Açıklama, fiyat, SSS |
| Cari | cari hesap takip programı, müşteri cari takip programı, çek takip programı | Özellik başlığı |
| Geçiş | excel cari hesap takibi, excel cari hesap tablosu | SSS: Excel'den aktarım |

Kararlar: ana sorgu sektörel, çünkü "cari takip programı" aramalarının çoğu "ücretsiz", "excel", "gezginler" ekiyle geliyor; satın alma niyeti zayıf. "risk limiti" ve "çevrimdışı sipariş" aranmıyor: bunlar başlıkta değil, sayfada ikna metni.

## SEO
Başlık ve açıklama, canonical, Open Graph, `SoftwareApplication` + `FAQPage` yapılandırılmış verisi, görsel alt metinleri, robots.txt, sitemap.xml, mobil uyum.

## Ölçüm
**Eksik:** GA4 ve Meta Pixel kodu ile dönüşüm olayları hazır ve sahte kimlikle denendi; gerçek hesap kimlikleri girilmedi, şu an veri toplanmıyor. Yapılacak: `site/config.js`'ye iki kimlik yazmak, GA4'te `generate_lead`'i anahtar etkinlik yapmak, canlıda doğrulamak.

- **GA4:** `generate_lead` (demo talebi, GA4'te anahtar etkinlik yapılır), `demo_form_start`.
- **Meta Pixel:** `PageView`, `Lead`.
- Dönüşüm, düğmeye basınca değil **sunucu yeni talebi kaydedince** gönderilir. Aynı telefon 24 saat içinde tekrar gönderirse dönüşüm sayılmaz.
- KVKK: ziyaretçi onaylamadan iki araç da yüklenmez; onay geri alınabilir.
- `value: 350` TL: teklif algoritmasına verilen temkinli başlangıç değeri; gerçek satış oranı ölçülünce güncellenir.
- Reklam kaynağı (utm) talep kaydına yazılır.
- Kimlikler `site/config.js` içindedir.
