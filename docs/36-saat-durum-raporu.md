**Konu:** Demirtaş Yapı Market – 36. saat durum raporu

Merhaba,

36. saat itibarıyla durumum aşağıdadır.

**Biten (yazılım 01–07)**
- **01 Altyapı:** 4 rol, sunucu tarafında yetki, kullanıcı yönetimi, işlem kaydı.
- **02 Cari:** kartlar, PDF ekstre, yaşlandırma, risk limiti, TCMB'den otomatik EUR kuru ve kur farkı.
- **03 Stok:** iki depo, transfer, sayım, birim dönüşümü, geçmiş tarihli stok.
- **04 Sipariş → İrsaliye → Fatura → Tahsilat:** kısmi sevk, karışık KDV, iskonto, patron onayı, çek takibi.
- **05 e-Fatura:** UBL-TR 1.2 XML. GİB'in resmî XSD'sinden geçti; schematron kuralları henüz çalıştırılmadı.
- **06 Veri aktarımı:** 810 satırın 788'i aktarıldı (73'ü düzeltilerek, 86'sı kontrol uyarısıyla), 22'si gerekçesiyle aktarılmadı. İkinci çalıştırmada kayıt çoğalmadı.
- **07 Patron paneli:** günlük durum, 30 günlük nakit tahmini, ürün kârlılığı.
- 207 birim testi geçiyor.

**Devam eden**
- **08 Mobil (Expo):** kod hazır. Çevrimdışı sipariş kuyruğu gerçek sunucuya karşı test edildi: yanıt yolda kaybolduğunda ve aynı sipariş aynı anda birkaç kez gönderildiğinde tek kayıt oluştu. APK'yı henüz derlemedim, cihazda denemedim.

**Kalan sürede planım (sırayla)**
1. Canlı yayın (HTTPS) ve GitHub
2. 08 Mobil: APK derlemesi ve telefonda deneme
3. 09 Yapay zekâ asistanı
4. Bölüm B: rakip analizi, tanıtım sitesi, kampanyalar, içerik, broşür, hedefler
5. Demo kaydı, README ve yapay zekâ beyanı

**Gördüğüm riskler**
- **Yayın:** sistem şu an yalnız yerelde çalışıyor. Bu yüzden ilk sıraya aldım.
- **Mobil:** APK canlı sunucu adresine bağlanacağı için yayına bağlı; cihaz denemesinde sorun çıkabilir. Kapsamı tek akışta (müşteri, bakiye/risk, sipariş) tuttum.
- **Pazarlama:** henüz başlamadım. Video ve tasarımlar sıkışırsa neyin eksik kaldığını teslimde açıkça yazacağım.

**Sorularım** (yanıt gelene kadar parantezdeki varsayımla ilerliyorum)
1. Excel'deki 22 mükerrer carinin bakiyesi asıl kayda eklensin mi? (Eklemedim, raporda listeledim.)
2. Stok irsaliyede mi faturada mı düşsün? (İrsaliyede düşüyor; fatura her zaman irsaliyeden kesildiği için o anda da düşmüş oluyor.)
3. Eksi yazılmış borç bakiyeleri (ör. "-82.000,00 B") müşteri avansı mı? (Alacak olarak aktardım.)
4. Satışçının iskonto yetkisine üst sınır olacak mı? (Sınır koymadım.)

Kod yazımında yapay zekâ aracı olarak Claude Code kullanıyorum; ayrıntılı beyanı teslimde ileteceğim.

Saygılarımla,
Ahmet Takcı
