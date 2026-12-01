# Demirtaş Yapı Market — Ön Muhasebe, Stok ve Saha Satış Sistemi

72 saatlik aday değerlendirme projesi (orijinal brif e-posta ekinde PDF olarak
gelmiştir, bu repoya dahil değildir; saatlik plan için bkz. `docs/roadmap.html`).
Bu doküman, projenin teknik kurulumunu, mimari kararlarını ve o anki ilerleme
durumunu anlatır.

## Teknoloji seçimi ve neden

| Katman | Seçim | Gerekçe |
|---|---|---|
| Web uygulaması | Next.js 16 (App Router) + TypeScript | Brifin kabul ettiği ikinci seçenek; tek repo içinde hem arayüz hem API rotaları, tip güvenliği |
| Veritabanı | PostgreSQL | Decimal/NUMERIC tipi parasal hesaplarda kayıp olmadan saklanabiliyor; Prisma ile iyi entegre |
| ORM | Prisma 7 (driver adapter: `@prisma/adapter-pg`) | Tip güvenli sorgular, migration geçmişi, şema tek dosyada okunabilir |
| Oturum | Elle yazılmış JWT (`jose`) + httpOnly çerez | Hazır bir auth framework'ü yerine, RBAC + audit log + risk onay akışı gibi işe özel kuralları tamamen açıklanabilir, az kod ile yönetmek için (sunumda her satır açıklanacak) |
| Parola | `bcryptjs`, cost=12 | OWASP önerisiyle uyumlu, bağımlılığı az |
| Para/miktar hesapları | `decimal.js` (bellekte) + Postgres `NUMERIC` (kalıcıda) | JS'in `number` tipi (IEEE-754) kuruş hassasiyetinde yuvarlama hatası yapabilir; bu kabul edilemez |
| Test | Vitest | Hızlı, Next.js/TS ile sürtüşmesiz |

## Kurulum (yerel geliştirme)

```bash
cp .env.example .env
docker compose up -d        # yerel Postgres'i ayağa kaldırır
npm install
npm run db:migrate          # şemayı veritabanına uygular (ilk çalıştırmada seed de sorar)
npm run db:seed             # 4 rol için deneme kullanıcısı + depoları oluşturur
npm run import:legacy       # data/demirtas_eski_kayitlar.xlsx'i aktarır, docs/aktarim-raporu.md'yi yazar
npm run dev                 # http://localhost:3000
```

Deneme kullanıcıları (seed sonrası, parola hepsi için aynı — bkz.
`prisma/seed.ts`):

| Rol | E-posta | Parola |
|---|---|---|
| Patron | patron@demirtas.local | Demo1234! |
| Muhasebe | muhasebe@demirtas.local | Demo1234! |
| Depo | depo@demirtas.local | Demo1234! |
| Satışçı (Emre Doğan) | satisci@demirtas.local | Demo1234! |
| Satışçı (Mehmet Kaya) | mehmet.kaya@demirtas.local | Demo1234! |
| Satışçı (Ahmet Yılmaz) | ahmet.yilmaz@demirtas.local | Demo1234! |
| Satışçı (Serkan Öztürk) | serkan.ozturk@demirtas.local | Demo1234! |

Satışçı adları eski Excel'in "Satışçı" sütunundan alınmıştır (brif: "sahada 4
satışçımız çalışıyor"); aktarım her müşteriyi kendi satışçısına bağlar.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Üretim derlemesi (tip kontrolü dahil) |
| `npm run lint` | ESLint |
| `npm run typecheck` | Sadece TypeScript tip kontrolü |
| `npm test` | Vitest ile otomatik testleri çalıştırır |
| `npm run db:migrate` | Prisma migration uygular |
| `npm run db:seed` | Deneme kullanıcıları/depoları oluşturur (tekrar çalıştırmak güvenli — upsert) |
| `npm run import:legacy [dosya.xlsx]` | Eski Excel'i aktarır ve `docs/aktarim-raporu.md` raporunu yazar (tekrar çalıştırmak güvenli) |
| `npm run db:studio` | Prisma Studio (veritabanını görsel inceleme) |

## Mimari kararlar

### Veri şeması (`prisma/schema.prisma`)
Tüm iş alanı (kullanıcı/rol, cari, ürün/birim, depo/stok hareketi, sipariş →
irsaliye → fatura → tahsilat, çek, kur, veri aktarım raporu) tek şemada
modellenmiş durumda. Her modelin üstünde, hangi brif maddesini karşıladığı ve
*neden* o şekilde tasarlandığı açıklanmıştır. Öne çıkan kararlar:

- **Bakiyeler hiçbir yerde "cache" bir sütun olarak tutulmaz** (cari bakiye,
  stok miktarı). Bunun yerine her zaman hareket tablolarının (`PartyTransaction`,
  `StockMovement`) toplamından hesaplanır. Böylece "sistemdeki stokla depodaki
  stok tutmuyor" türü bir tutarsızlık, bir satırın elle güncellenip
  hareketlerle senkron kalmaması yoluyla asla oluşamaz.
- **Fatura satırları KDV oranını ve tutarları "donmuş" (snapshot) olarak
  saklar.** Ürünün KDV oranı ileride değişse bile geçmiş bir fatura etkilenmez.
- **Veri aktarımı tekrar çalıştırılabilir:** kayıtlar doğal anahtarla
  (cari/stok kodu) upsert edilir, açılış bakiyesi ve açılış stoğu kayıt başına
  tektir; ayrıca değişmemiş satırlar parmak iziyle tanınıp atlanır
  (bkz. "Veri aktarımı" bölümü).
- **Sipariş → irsaliye ilişkisi bire-çok'tur** (kısmi sevkiyat): bir siparişin
  birden fazla irsaliyesi, her irsaliyenin tek bir faturası olabilir.

### Kimlik doğrulama ve yetkilendirme (Modül 01)
- `src/lib/auth/jwt.ts`: Çereze bağımlı olmayan, saf JWT imzalama/doğrulama —
  hem Node runtime'da (route handler) hem Edge runtime'da (`src/proxy.ts`)
  kullanılabilir.
- `src/lib/auth/session.ts`: httpOnly + `sameSite=lax` çerez okuma/yazma.
- `src/lib/auth/rbac.ts`: `requireRole([...])` — HER API rotası kendi
  başında bunu çağırır. `src/proxy.ts` sadece sayfa seviyesinde yönlendirme
  yapar (kullanıcı deneyimi); gerçek yetki sınırı API tarafındadır.
- `src/lib/security/csrf.ts`: Durum değiştiren isteklerde Origin/Referer
  başlığını doğrular (sameSite çerez korumasına ek katman).
- **Oturum her istekte veritabanıyla doğrulanır:** pasifleştirme, rol değişikliği
  ve parola sıfırlama açık oturumda anında geçerli olur (token'daki role güvenilmez).
- **Her veri sayfası** kendi içinde `requirePage()` çağırır; proxy yalnız ilk kilittir.
- 15 dakikada 10 hatalı girişten sonra o e-posta kilitlenir (429). Giriş sonrası
  yönlendirme yalnız site içi yola yapılır. Güvenlik başlıkları `next.config.ts`'te.
- Ekranlar (yalnız patron): **Kullanıcılar** ve **İşlem Kaydı** (öncesi/sonrası farklarıyla).
- `src/lib/audit.ts`: Her kritik yazma işleminden sonra çağrılan tek nokta;
  kim/ne/ne zaman/öncesi-sonrası bilgisini `AuditLog` tablosuna yazar.

### Hesap motoru (Modül 04'ün çekirdeği, `src/server/calc/`)
- `invoice-calc.ts`: Satır iskontosu → genel iskonto → KDV sırasını
  `decimal.js` ile uygular. **Faturada yazan her tutar kuruşa yuvarlanır ve
  bir sonraki adım o yuvarlanmış tutardan devam eder**; böylece belge kendi
  içinde her zaman tutarlıdır (brüt − iskontolar = matrah, matrah + KDV =
  toplam). İlk sürümde ara adımlar yuvarlanmadan taşınıyordu ve uçtan uca
  test, matrah + KDV'nin toplamdan 1 kuruş farklı çıktığı bir faturayı
  yakaladı; 2.000 rastgele faturalık bir test bu eşitliği artık sürekli
  doğruluyor. Karışık KDV oranlı faturalarda toplam KDV **her satırın kendi
  oranıyla** hesaplanır; "ortalama oran" kısayolu kullanılmaz.
- `unit-convert.ts`: torba/ton ↔ kg dönüşümü. Katsayılar koda gömülü değildir,
  her ürünün kendi verisinde (`Product.unitsPerSalesUnit`) tutulur.
- `aging.ts`: 0-30/31-60/61-90/90+ yaşlandırma dilimleri.

Bu üç dosya **saf (pure) fonksiyonlardır** (veritabanına dokunmaz), bu da
`npm test` ile veritabanı kurmadan hızlıca doğrulanabilmelerini sağlar.

### Stok (Modül 03, `src/server/stock/stock-service.ts`)
- Stok miktarı hiçbir yerde sütun olarak tutulmaz; `bakiye = depoya girenler − depodan çıkanlar`
  formülüyle hareketlerden hesaplanır. Aynı formüle tarih filtresi eklenerek
  `/stok?tarih=YYYY-AA-GG` geçmiş bir günün durumunu gösterir.
- Transfer tek işlemde iki harekettir (çıkış + giriş); yarım kalan transfer oluşamaz.
- Sayımda kullanıcı farkı değil, **saydığı miktarı** girer; sistem farkı kendisi yazar.
- Çıkış ve transferler `SERIALIZABLE` yalıtımda çalışır: aynı anda iki çıkış
  aynı stoğu harcayamaz, çakışan istek 409 ile "tekrar deneyin" alır.
- Miktarlar istemciden metin olarak alınır ("12,5" dahil) ve doğrudan Decimal'e çevrilir.

### Cari hesaplar (Modül 02)

Ekranlar: `/cari` (liste), `/cari/{id}` (kart, ekstre, düzenleme), `/cari/yeni`,
`/cari/yaslandirma`. Hesap kuralları `src/server/calc/ledger.ts` içinde saf
fonksiyonlardır ve testlidir; veri toplama `src/server/cari/cari-service.ts`'tedir.

- **İşaret kuralı:** bakiye + ise cari bize borçlu, − ise biz borçluyuz.
  Ekranda ve ekstrede teamüle uygun olarak mutlak değer + **(B)**/**(A)** yazılır.
- **"Vadesi geçen alacaklar tek tıkla"** (brifin başarı ölçütü): cari listesinin
  sağ üstündeki kırmızı düğme, vadesi geçen tutara göre sıralı listeyi açar.
- **Yaşlandırma:** tahsilatlar en eski vadeli borcu kapatır (FIFO); kalan açık
  kalemler kendi vade tarihlerine göre 0–30 / 31–60 / 61–90 / 90+ dilimlerine girer.
  Açılış bakiyelerinin vadesi Excel'deki "Son İşlem Tarihi"dir; bu yüzden
  aktarılan alacakların neredeyse tamamı bugün 90+ dilimindedir (veri bu).
- **Risk limiti:** riske giren tutar = carinin borcu + henüz FATURALANMAMIŞ
  siparişler (sevk edilmiş olsa bile; genel iskonto düşülmüş). Denetimde bulunan
  hata: önceden sevk edilen miktar düşülüyordu ve irsaliye ile fatura arasında
  limit delinebiliyordu. `orderNeedsRiskApproval()` Modül 04'te sipariş kaydında çağrılır;
  limiti aşan sipariş patron onayına düşer. Limit boşsa kontrol yoktur, 0 ise
  ("Peşin çalış") vadeli her sipariş onaya düşer. **Risk limiti ve sipariş
  blokesini yalnız patron değiştirebilir** (sunucuda zorlanır; muhasebe 403 alır).
- **Dövizli cari ve kur farkı:** TCMB kuru `src/server/fx/tcmb.ts` ile otomatik
  çekilir. Önce veritabanına bakılır; yoksa TCMB'den alınıp saklanır. Ayrıca
  günlük zamanlanmış görev (`/api/cron/exchange-rates`, `CRON_SECRET` ile
  korumalı) ve ekranda elle "Kuru TCMB'den güncelle" düğmesi vardır. Hafta sonu
  ve tatilde TCMB dosya yayınlamaz (404); önceki iş gününe dönülür. Değerlemede
  **döviz alış kuru** kullanılır (VUK uygulaması). Kur farkı = bakiyenin bugünkü
  kurla TL karşılığı − her hareketin kendi tarihindeki kurla TL karşılığı;
  gelir mi gider mi olduğu ekranda yazılır. Örnek (gerçek veri): Kılıç Yapı
  Market'e 5.453,65 € borcumuz var. 31.12.2025 kuruyla (50,2859) TL karşılığı
  274.241,70 ₺, bugünkü kurla (55,5058) 302.709,21 ₺; aradaki 28.467,51 ₺ kur
  farkı aleyhimize (gider).
- **PDF ekstre:** `pdfkit` ile sunucuda üretilir, DejaVu Sans fontu gömülüdür
  (standart PDF fontları ş/ğ/ı/İ içermez). Devreden bakiye, yürüyen bakiye, her
  sayfada tekrarlanan başlık, sayfa numarası ve mutabakat notu içerir.
- **Yeni veri katı doğrulanır:** aktarımın aksine elle girilen VKN/TCKN kontrol
  hanesi tutmazsa kaydedilmez (e-Fatura geçerli vergi numarası ister). Aynı
  VKN ikinci kez açılamaz, hareketi olan carinin para birimi ve cari kodu
  değiştirilemez. UTF-8 dışı kodlamayla gelen bozuk metin (�) reddedilir.
- **Tarih kuralı:** iş tarihleri (işlem, vade, kur günü) takvim günüdür ve UTC
  gece yarısı olarak saklanır; "bugün" İstanbul saatine göre hesaplanır
  (`istanbulToday`). Böylece sunucu UTC'de çalışsa da gün kaymaz.

### Sipariş → İrsaliye → Fatura → Tahsilat (Modül 04)

Ekranlar: `/siparisler` (liste, yeni, detay), `/faturalar` (liste, detay),
`/cekler` (çek portföyü); cari kartında "Tahsilat gir". Kurallar
`src/server/calc/order-calc.ts` (saf, testli), yazma işlemleri
`src/server/sales/` altında.

| Adım | Kim | Ne olur |
|---|---|---|
| Sipariş | satışçı (kendi adına), muhasebe, patron | Fiyat, satır/genel iskonto, KDV oranı siparişe yazılır. Bloke (konkordato) müşteriye sipariş açılamaz. **Risk limiti aşılırsa sipariş "patron onayı bekliyor" durumuna düşer.** |
| Risk onayı | yalnız patron | Onay/ret, not ve talep anındaki limit/risk rakamlarıyla saklanır. Onaylanmamış sipariş sevk edilemez. |
| İrsaliye | depo, patron | **Kısmi sevkiyat**: her irsaliye siparişin bir kısmı olabilir (100 torbanın 60'ı bugün, 40'ı sonra); kalandan fazlası sevk edilemez. **Stok bu adımda düşer** (torba → kg çevrilerek). Depoda yoksa reddedilir. |
| Fatura | muhasebe, patron | Her irsaliyeden bir fatura. Fiyat/iskonto/KDV siparişten, miktar irsaliyeden gelir. **Cari, KDV dahil toplam kadar borçlanır**; vade = fatura tarihi + siparişteki vade günü. |
| Sevk et ve faturala | patron | İkisi tek veritabanı işleminde; biri başarısız olursa hiçbiri yazılmaz. |
| Tahsilat | muhasebe, patron | Nakit, havale/EFT, kredi kartı, çek. Cari alacaklanır. Çekte banka/numara/vade zorunlu. |
| Çek akıbeti | muhasebe, patron | "Tahsil edildi" veya "karşılıksız". Karşılıksız çek tutarı cariye **yeniden borç** yazılır, orijinal tahsilat silinmez. |

**Neden stok faturada değil irsaliyede düşüyor?** Brif "fatura kesildiğinde stok
düşmeli" diyor. Mal depodan fiziksel olarak irsaliyeyle çıkar; stok faturada
düşseydi sevk edilmiş ama henüz faturalanmamış mal yüzünden sayım sistemle
tutmazdı (brifin başarı ölçütü). Fatura her zaman bir irsaliyeden kesildiği
için fatura kesildiğinde stok zaten düşmüş olur; iki şart birlikte sağlanır.

**Eşzamanlılık.** Sipariş (risk kontrolü) ve sevkiyat (stok kontrolü)
`SERIALIZABLE` işlemlerde çalışır. Test edildi: tek tek limite sığan iki
sipariş aynı anda gönderildiğinde biri onaylanır, diğeri 409 alır ve tekrar
denendiğinde onaya düşer; depodaki 315 torbanın tamamını isteyen iki sevkiyat
aynı anda gönderildiğinde yalnız biri geçer, stok eksiye düşmez.

**Tekrarlanan istek.** Sipariş formu ve mobil uygulama her sipariş için bir
`idempotencyKey` gönderir; aynı anahtar ikinci kez gelirse yeni sipariş
oluşmaz, mevcut döner (çift tıklama, ağ kopması).

**Belge numaraları.** Fatura `DYM2026000000001`, irsaliye `DYI2026000000001`
(GİB e-Fatura/e-İrsaliye biçimi: 3 karakter seri + yıl + 9 hane). Numara,
satırı kilitleyen bir sayaçla aynı işlem içinde alınır: eşzamanlı iki fatura
aynı numarayı alamaz, işlem geri alınırsa numara da geri alınır (boşluk olmaz).

**Doğrulama.** 36 kontrollük uçtan uca senaryo (gerçek veritabanı, API
üzerinden): limit içi sipariş, idempotency, limit aşımı → patron reddi,
konkordato blokesi, başka satışçının siparişine erişim, fazla sevkiyat,
60 + 40 torba kısmi sevkiyat ve stok düşüşü (3.000 + 2.000 kg), karışık KDV'li
faturanın satır satır elle hesaplanan değerlerle karşılaştırılması
(%20 ve %1 KDV), aynı irsaliyenin ikinci kez faturalanamaması, nakit + çek
tahsilatı, karşılıksız çek. Test verisi sonra silindi.

### Patron paneli (Modül 07, `/panel`, yalnız patron)

Brif: "Patron her akşam günün durumunu tek ekranda görmek istiyor: ne sattık,
ne tahsil ettik, önümüzdeki ay kasaya ne girecek." Hesaplar
`src/server/calc/dashboard-calc.ts` (saf, testli), veri toplama
`src/server/dashboard/dashboard-service.ts`.

- **Bugün:** kesilen faturaların toplamı (KDV dahil ve hariç), ödeme şekline
  göre tahsilat, yeni sipariş sayısı, onay bekleyen siparişler. "Bugün"
  İstanbul takvim günüdür (sunucu UTC'de çalışsa da gece 00–03 arası kaymaz).
- **Son 14 günün satışı:** günlük çubuk grafik; üzerine gelince o günün satış ve tahsilatı.
- **30 günlük nakit girişi tahmini:** portföydeki çeklerin vadeleri + açık
  alacakların (fatura) vadeleri, bugünden 30 gün sonrasına kadar (iki uç dahil),
  haftalık grafik ve tablo. **Vadesi geçmiş alacaklar tahmine katılmaz**, ayrı
  bir satırda gösterilir: ne zaman gelecekleri belli değildir. Çifte sayım
  yoktur: çek alındığında cari alacaklanır, para çekin vadesinde "çek" olarak sayılır.
  İlk sürüm penceresi bugün+29'da bitiyordu; panel gerçek veriyle açıldığında
  bugün 30 gün vadeyle kesilen faturanın dışarıda kaldığı görüldü ve düzeltildi.
- **Vadesi geçen alacaklar** (en büyük 8 müşteri, tümüne tek tık) ve yaşlandırma dilimleri.
- **Ürün bazında kârlılık** (bu ay / son 30 gün / bu yıl): kâr = KDV hariç
  net satış − satılan miktar × ürün kartındaki alış maliyeti; maliyetin altında
  satılan ürünler kırmızı ve ayrıca listelenir. *Varsayım:* maliyet ürün
  kartındaki güncel alış fiyatıdır; ortalama/FIFO maliyet alış faturası
  gerektirir (kapsam dışı).
- Grafikler sunucuda çizilen SVG'dir (kütüphane yok); renk çifti (mavi/turuncu)
  renk körlüğü için doğrulandı. Turuncu beyaz zeminde 3:1 kontrastın biraz
  altında kaldığı için grafiğin tablosu da gösteriliyor.

### e-Fatura (Modül 05, `src/server/efatura/`)

Fatura sayfasındaki "e-Fatura XML indir" düğmesi UBL-TR 1.2 XML üretir
(muhasebe, patron). ETTN faturayla birlikte bir kez üretilir, her indirmede aynıdır.

- Tutarlar faturada saklı satırlarla karşılaştırılır; uyuşmazsa XML üretilmez.
- Satır ve genel iskonto her satırda ayrı `AllowanceCharge`'dır; karışık KDV'de
  genel iskontonun hangi matrahtan düştüğü belirsiz kalmaz. Üst toplam düzeni
  (brüt / iskonto / matrah) GİB'in TicariFaturaOrnegi.xml örneğiyle aynıdır.
- Geçerli VKN/TCKN'si veya ili olmayan müşteri için XML üretilmez, sebebi söylenir.
- **Doğrulama:** üretilen dosyalar GİB'in UBL-TR 1.2.1 paketindeki resmî XSD ile
  doğrulandı (VKN'li, TCKN'li ve uygulamadan indirilen). GİB **schematron**
  kuralları çalıştırılmadı.
- **Varsayımlar:** senaryo TEMELFATURA; alıcının e-Fatura mükellefi olup olmadığı
  sorgulanmaz (değilse e-Arşiv gerekir). Mali mühür/imza entegratörde atılır,
  imza alanları yer tutucudur. Satıcı firma hayali olduğu için varsayılan VKN
  GİB'in örnek numarasıdır (`COMPANY_*` değişkenleriyle değişir).

### Veri aktarımı (Modül 06, `src/server/import/`)

Kaynak: `data/demirtas_eski_kayitlar.xlsx` (312 cari, 498 ürün). İki yoldan
çalıştırılır, ikisi de aynı kodu kullanır: web arayüzünde **Veri Aktarımı**
ekranı (patron, muhasebe) ve `npm run import:legacy`. Son raporun kopyası:
[`docs/aktarim-raporu.md`](docs/aktarim-raporu.md).

| Dosya | Görevi |
|---|---|
| `parsers.ts` | Her hücreyi tek biçime çevirir ("₺49.745,87", "25 bin", "17/10/25", "trb", "%18"...) |
| `plan.ts` | Satır bazında karar verir: ne yazılacak, durumu ve gerekçesi ne. **Veritabanına dokunmaz**, testle doğrulanır |
| `apply.ts` | Planı **tek bir veritabanı işleminde** yazar; hata olursa hiçbir şey yazılmaz |
| `report.ts` | Raporu Markdown ve CSV (Türkçe Excel uyumlu) olarak üretir |

**Sonuç (ilk aktarım):** 810 satırın 629'u sorunsuz, 73'ü düzeltilerek, 86'sı
uyarıyla aktarıldı; 22 satır aktarılamadı. Aynı dosyanın ikinci aktarımında 788
satır "değişmemiş, atlandı" olarak raporlandı ve hiçbir tablodaki kayıt sayısı
değişmedi.

**Raporlama ilkesi.** Biçim farkları (₺/TL eki, `1.234,56` ↔ `1234.56`,
büyük/küçük harf) düzeltme sayılmaz, sadece okunur. Değeri veya anlamı
değiştiren her müdahale gerekçesiyle raporlanır. Satır durumları en ağırdan
hafife: **Aktarılamadı → Kontrol gerekli → Düzeltildi → Aktarıldı → Atlandı**.

**Aktarım kuralları (sunumda savunulacak kararlar):**
1. **Aynı VKN = aynı firma.** Asıl kayıt 120.01/320.01 kodlu satırdır;
   "eski kayıt" / kodsuz / 120.09 kopyalar **aktarılmaz** ve bakiyeleri raporda
   yazılır. Toplamak çift sayım, atmak alacak kaybı riski taşıdığı için karar
   muhasebeye bırakıldı.
2. VKN'siz bir satır, aktarılan bir carinin unvanıyla (hukuki ekler hariç)
   eşleşiyor ve kodsuz/eski kayıtsa olası mükerrer sayılır (aktarılmaz).
3. Aynı cari kodu iki **farklı** firmaya verilmişse ilki kodu korur, ikinciye
   serideki ilk boş kod verilir. Kodsuz satırlara da aynı şekilde kod verilir;
   tekrar aktarımda aynı VKN/unvanla mevcut kod yeniden kullanılır.
4. Tipi ile kod serisi (120 alıcı / 320 satıcı) çelişirse cari "hem müşteri hem
   tedarikçi" aktarılır ve uyarı verilir.
5. Açılış bakiyesi, **31.12.2025** tarihli (Açıklama sayfası) tek bir cari
   harekettir; vadesi "Son İşlem Tarihi"dir (yaşlandırma bundan hesaplanır).
   B/A boşsa tipe göre tamamlanır; eksi bakiyenin yönü çevrilir ve uyarı verilir.
   EUR carilerin bakiyesi EUR olarak kalır. "yaklaşık 15 bin", "?" gibi kesin
   olmayan bakiyeler aktarılmaz.
6. Notlar iş kuralına çevrilir: "Konkordato… mal verme!" → sipariş blokesi;
   "KAPANDI" / "kapalı hesap" → pasif cari (bakiye korunur); "Peşin çalış" →
   risk limiti 0. "limitsiz" risk limiti boş (kontrol yok) kalır.
7. Satışçı adının farklı yazımları ("E. Doğan", "emre doğan", "Emre") tek kişiye
   bağlanır; işten ayrılan satışçının müşterileri atamasız bırakılıp raporlanır.
8. Aynı stok kodu iki farklı ürüne verilmişse, kod öneki kendi kategorisiyle
   uyan ürün kodu korur; diğerine kategorinin önekiyle yeni kod verilir.
9. Stok, fiyat ve kritik seviye Excel'deki "Birim" cinsindendir; stok temel
   birime çevrilir (230 torba × 50 kg = 11.500 kg). Çevrimi boş torbalı ürünlerde
   ağırlık ürün adından alınır ("Kara Sıva Alçısı 35 kg").
10. KDV %18/%8 → %20/%10 (Temmuz 2023 oran değişikliği). "KDV dahil" fiyatlar
    hariçe çevrilir. Eksi/"sayılacak" stok 0 alınır ve sayım istenir.
11. "10/13/2025" gibi ancak ay/gün olarak anlamlı tarihler ABD biçimiyle okunur;
    "31.02.2025", "geçen yıl" boş bırakılır. "12,500,00" gibi kuralsız tutarlar
    okunur ama "kontrol gerekli" olarak işaretlenir.
12. Excel'deki "Tedarikçi" (ürünün tedarikçisi) sütunu serbest metin olduğu ve
    cari listesiyle güvenilir şekilde eşleşmediği için aktarılmadı.

**Kural değişince:** `plan.ts` içindeki `RULES_VERSION` artırılır. Parmak izine
dahil olduğu için önceki sürümle aktarılmış satırlar yeni kurallarla yeniden
değerlendirilir. Önceki bir aktarımda oluşmuş kayıtlar silinmez (veri kaybı
riski); yalnızca güncellenir.

### Saha satış uygulaması (Modül 08, `mobile/`, Expo / React Native)

Akış: satışçı müşteriyi seçer → bakiye, risk limiti ve blokeyi görür → sipariş girer.

- **Çevrimdışı:** müşteri, ürün ve bakiyeler `GET /api/mobile/bootstrap` ile iner ve telefonda
  saklanır; ekranda verinin ne zamana ait olduğu yazar. İlk giriş internet ister.
- **Sipariş kaybolmaz:** sipariş gönderilmeden önce telefona yazılır (`mobile/src/queue.ts`).
  Bağlantı gelince, uygulama öne gelince ve bekleyen varken dakikada bir kendiliğinden gönderilir.
  Bekleyen sipariş silinemez; çıkış yapılsa da kalır.
- **Çift sipariş oluşmaz:** benzersiz anahtar sipariş ekranı açılırken bir kez üretilir, her
  denemede aynısı gider; sunucuda `Order.idempotencyKey` benzersizdir.
- **Risk:** telefondaki uyarı son indirilen riske henüz gönderilmemiş siparişleri ekler. Bağlayıcı
  karar sunucudadır: limit aşımı patron onayına düşer, blokeli müşteri gerekçesiyle reddedilir.
- **Fiyat:** siparişle birlikte gider; eşitleme gecikse de müşteriye söylenen fiyat değişmez.
- **Güvenlik:** yalnız SATISCI girebilir. Token Android Keystore'da durur (`expo-secure-store`),
  30 gün geçerlidir; her istekte kullanıcının aktifliği ve oturum sürümü denetlendiği için
  pasifleştirme ya da parola sıfırlama hemen geçerli olur. Çevrimdışı müşteri verisi telefonda
  şifrelenmeden saklanır; bu bilinçli bir sınırdır.
- **Hesap:** `mobile/src/invoice-calc.ts` sunucudaki dosyanın birebir kopyasıdır (Expo proje
  dışından dosya almadığı için); eşitliği bir test denetler.

```bash
cd mobile && npm install
npx expo start                                          # Expo Go ile deneme
npx tsc --noEmit                                        # tip denetimi
npx eas-cli build -p android --profile preview          # APK (Expo hesabı gerekir)
```

Sunucu adresi giriş ekranından girilir; APK'ya gömmek için `mobile/eas.json` → `preview.env` altına
`EXPO_PUBLIC_API_URL` yazılır (EAS bulutu yerel ortam değişkenini görmez). APK yalnız HTTPS adrese bağlanır.

**Doğrulananlar:** 16 birim testi; gerçek kuyruk kodu ile gerçek sunucuya karşı 18 kontrol (yanıt
kaybı, eşzamanlı gönderim, pasif kullanıcı, yetki, CSRF). **Yapılmayan:** telefonda/emülatörde deneme.

**APK:** https://expo.dev/artifacts/eas/V-6lkQTt1m56SOfCJ8R6I6Tj6LP0zV9N7ttLW-gq7Yc.apk (canlı sunucuya bağlı)

### Yapay zekâ asistanı (Modül 09, `/asistan`, yalnız patron)

Akış: soru → model, tanımlı 12 okuma aracından birini seçer → sunucu kesin veriyi hesaplar → model Türkçe yanıtlar.

- **Her koşulda salt okunur:** araçlar PostgreSQL `READ ONLY` işleminde çalışır
  (`runReadOnly`, `src/lib/db.ts`). Yazma girişimini veritabanı reddeder; model SQL yazamaz.
  Asistan isteği hiçbir kayıt oluşturmaz.
- **Rakamı model hesaplamaz:** toplam, oran ve dönem karşılaştırması sunucuda Decimal ile yapılır;
  yanıtın altında dayandığı tablo gösterilir.
- **"Geçen haftaya göre":** bu haftanın geçen günleri, önceki haftanın aynı günleriyle kıyaslanır;
  önceki haftanın tamamı da verilir. Satış, faturalanmış ve KDV hariç tutardır.
- **"Bu ay en çok borcu olan":** bugünkü bakiye olarak yorumlanır.
- **Anahtar:** `AI_ASSISTANT_API_KEY` (ücretsiz Gemini veya Groq; türü anahtardan anlaşılır).
  `AI_ASSISTANT_MODEL` ve `AI_ASSISTANT_BASE_URL` ile değiştirilebilir.
- **Gizlilik sınırı:** sorulan konudaki müşteri adları ve tutarlar LLM sağlayıcısına gider. Gerçek
  kullanımda veriyi eğitimde kullanmayan ücretli bir plan gerekir.

### Canlı yayın (Modül 10)

Adres: https://demirtas-yapi-market-tau.vercel.app

Vercel (HTTPS, Frankfurt) + Neon PostgreSQL, ikisi de ücretsiz plan. Ayar: `vercel.json`
(derlemede `prisma migrate deploy`, hafta içi günlük TCMB kuru görevi).

### Tanıtım sitesi (Bölüm B, `site/`)

Ayrı Vercel projesi, derlemesiz HTML. Form `/api/demo` üzerinden ana uygulamadaki
`/api/demo-requests` ucuna yönlenir ve `DemoRequest` tablosuna yazılır (ücretsiz planda ikinci
veritabanı açmamak için; ERP verisiyle ilişkisi yoktur). GA4 ve Meta Pixel kimlikleri `site/config.js`
içindedir, ziyaretçi onayından sonra yüklenir. Dönüşüm (`generate_lead` / `Lead`) yalnız sunucu yeni
talebi kaydedince gönderilir.

## Bilinen bağımlılık uyarıları

- `npm audit`, geliştirme zamanı bağımlılığı olan `prisma` CLI'ın (`@prisma/config`
  üzerinden) kullandığı `effect` paketinde bir ReDoS zafiyeti (GHSA-7589-6fvf-x4pw)
  işaretliyor. Bu paket yalnızca `prisma migrate`/`generate` komutlarını
  çalıştırırken devreye girer; üretimde çalışan uygulama koduna dahil edilmez.
  Yazım anında bunu düzelten kararlı bir Prisma sürümü yoktu.
- `exceljs`'in bağımlılığı `uuid` (<11.1.1) için orta seviye bir uyarı var. Bu
  kod yolu yalnızca yetkili kullanıcının (patron/muhasebe) 5 MB sınırlı Excel
  yüklemesinde çalışır. Excel okuyucu olarak npm'deki `xlsx` (SheetJS) paketi
  bilinen ve npm'de düzeltilmemiş açıkları nedeniyle tercih edilmedi.

## Müşteriye sorulacak sorular (cevap gelene kadar varsayım uygulanıyor)

1. **Mükerrer carilerin bakiyeleri** (22 satır, raporda tek tek listeli):
   "eski kayıt" satırının bakiyesi asıl kayda eklenmeli mi, yoksa eski ve
   geçersiz mi? *Varsayım: aktarılmadı, muhasebe kararına bırakıldı.*
2. **Eksi yazılmış borç bakiyeleri** (ör. "-82.000,00 B"): müşterinin bizden
   alacaklı olduğu (avans) anlamına mı geliyor? *Varsayım: evet, alacak olarak aktarıldı.*
3. **Satış fiyatı alıştan düşük 9 ürün**: kampanya mı, yazım hatası mı?
   *Varsayım: olduğu gibi aktarıldı, uyarı verildi.*
4. **"Peşin çalış" carileri**: her vadeli sipariş patron onayına mı düşsün?
   *Varsayım: evet (risk limiti 0).*
5. **İşten ayrılan satışçı Hakan Bey'in müşterileri** kime devredilecek?
6. **Stok irsaliyede mi faturada mı düşsün?** *Varsayım: irsaliyede (fiziksel
   çıkış); fatura her zaman irsaliyeden kesildiği için faturada da düşmüş olur.*
7. **Satışçının fiyat ve iskonto yetkisi** sınırlı olmalı mı (ör. en fazla %10
   iskonto, liste fiyatının altına inememe)? *Varsayım: sınır yok; her iskonto
   siparişte kayıtlı ve risk limiti kontrolü yine çalışıyor.*

## Bilinen eksikler (bilinçli kapsam dışı)

- **GA4 ve Meta Pixel:** kod hazır, gerçek hesap kimlikleri girilmedi (`site/config.js`); veri toplanmıyor.
- **Alış tarafı:** tedarikçiden alış faturası ve tedarikçiye ödeme ekranları
  yok; mal girişi stok ekranından yapılır. Brif yalnızca satış akışını istiyor.
- **Fatura iptali / iade faturası** yok. Hatalı fatura için iade faturası akışı gerekir.
- **Döviz cinsinden satış ve tahsilat** yok (EUR yalnız tedarikçi bakiyesi ve
  kur farkı için var; brifteki EUR'lu taraf bir tedarikçi).

## Bilinen varsayımlar (brif netleştirmediği için)

- **Yaşlandırma raporu**: vadesi henüz gelmemiş (gecikme < 0) kayıtlar
  "0-30" dilimine dahil edilir (bkz. `src/server/calc/aging.ts` yorumu).
- **Deneme kullanıcı parolaları** tüm roller için ortaktır ve sadece
  değerlendirme ortamı içindir; gerçek bir müşteri kurulumunda ilk girişte
  parola değişimi zorunlu tutulurdu.
- Diğer açık sorular `docs/roadmap.html` içindeki "İlk 2 saatte sorulacak
  sorular" bölümünde listelenmiştir; cevap gelene kadar en az yanıltıcı
  varsayımla ilerlenmektedir.

## İlerleme durumu

| Modül | Durum |
|---|---|
| 01 — Altyapı, kullanıcılar, güvenlik | Tamam: 4 rol, kullanıcı yönetimi, işlem kaydı ekranı, anında geçerli oturum kontrolü, giriş kilidi, CSRF, güvenlik başlıkları |
| 02 — Cari hesaplar | Tamam: cari listesi (arama, süzgeç, "vadesi geçenler tek tık"), cari kartı ekleme/düzenleme, hareketler ve PDF ekstre, yaşlandırma raporu, risk limiti hesabı, TCMB'den otomatik EUR kuru ve kur farkı. Risk aşımında sipariş onay akışının kendisi Modül 04'te. |
| 03 — Stok ve depolar | Tamam: depo bazında bakiye, geçmiş tarihli stok görünümü, mal girişi, depolar arası transfer, sayım düzeltmesi, kritik stok uyarısı, ürün kartı, hareket geçmişi. Negatif stok engelli (Serializable işlem). |
| 04 — Sipariş→İrsaliye→Fatura→Tahsilat (KRİTİK) | Tamam: sipariş (canlı tutar, risk uyarısı, idempotency), patron risk onayı, kısmi sevkiyat ve stok düşüşü, irsaliyeden fatura ve cari borçlandırma, KDV dökümü, 4 tahsilat şekli, çek portföyü ve karşılıksız çek. 36 kontrollük uçtan uca senaryo ve eşzamanlılık testi geçti. |
| 05 — e-Fatura (UBL-TR) | Tamam: UBL-TR 1.2 XML, GİB resmî XSD'sinden geçerli. Schematron çalıştırılmadı, imza/gönderim kapsam dışı. |
| 06 — Eski veri aktarımı (KRİTİK) | Tamam: web ekranı + komut satırı, gerekçeli rapor (ekran, CSV, Markdown), tekrar çalıştırılabilir (ikinci çalıştırmada kayıt sayısı değişmediği doğrulandı), 110+ test |
| 07 — Patron paneli | Tamam: bugünkü satış/tahsilat/sipariş, onay bekleyenler, 14 günlük satış grafiği, 30 günlük nakit girişi tahmini (çek + açık fatura vadeleri), vadesi geçen alacaklar, yaşlandırma, ürün bazında kârlılık. |
| 08 — Saha satış mobil (Expo) | Kod tamam: çevrimdışı sipariş, tek sefer gönderim, bakiye/risk. APK derlendi; cihaz denemesi bekliyor. |
| 09 — Yapay zekâ asistanı | Kod tamam: 12 okuma aracı, veritabanı seviyesinde salt okunur, kaynak tablolu yanıt. Canlıda gerçek Gemini anahtarıyla denendi. |
| 10 — Yayın, testler, dokümantasyon | Canlıda (HTTPS, Vercel + Neon): 788/810 satır aktarıldı, ikinci çalıştırmada 0 yeni kayıt; dört rolün sayfa erişimi canlıda doğrulandı. 211 birim testi. |
| Bölüm B — Pazarlama | Tamam: `pazarlama/` (rakip analizi, Google Ads, Meta/LinkedIn, takvim, tasarımlar, carousel, video, broşür, e-posta, hedefler) ve tanıtım sitesi https://yapidefter.vercel.app (`site/`). |

Güncel saat bazlı plan ve ilerleme işaretleme için `docs/roadmap.html`
dosyasını bir tarayıcıda açın.

## Yapay zekâ kullanımı

Bu projede kod yazımı Claude Code (Anthropic) ile birlikte yürütülmüştür.
Ayrıntılı beyan: [docs/yapay-zeka-beyani.md](docs/yapay-zeka-beyani.md).
