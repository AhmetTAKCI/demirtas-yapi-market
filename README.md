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
npm run dev                 # http://localhost:3000
```

Deneme kullanıcıları (seed sonrası, parola hepsi için aynı — bkz.
`prisma/seed.ts`):

| Rol | E-posta | Parola |
|---|---|---|
| Patron | patron@demirtas.local | Demo1234! |
| Muhasebe | muhasebe@demirtas.local | Demo1234! |
| Depo | depo@demirtas.local | Demo1234! |
| Satışçı | satisci@demirtas.local | Demo1234! |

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
- **Veri aktarımı (`ImportBatch`/`ImportRow`) idempotenttir:** her kaynak
  satırın bir `sourceRowHash` parmak izi vardır; aynı dosya tekrar aktarılırsa
  daha önce işlenmiş satırlar atlanır (çoğalma olmaz).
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
- `src/lib/audit.ts`: Her kritik yazma işleminden sonra çağrılan tek nokta;
  kim/ne/ne zaman/öncesi-sonrası bilgisini `AuditLog` tablosuna yazar.

### Hesap motoru (Modül 04'ün çekirdeği, `src/server/calc/`)
- `invoice-calc.ts`: Satır iskontosu → genel iskonto → KDV sırasını,
  `decimal.js` ile yuvarlama hatasız uygular. Karışık KDV oranlı faturalarda
  toplam KDV, **her satırın kendi oranıyla** hesaplanır; asla "ağırlıklı
  ortalama oran" gibi yanlış bir kısayola başvurulmaz (bkz. testler).
- `unit-convert.ts`: torba/ton ↔ kg dönüşümü. Katsayılar koda gömülü değildir,
  her ürünün kendi verisinde (`Product.unitsPerSalesUnit`) tutulur.
- `aging.ts`: 0-30/31-60/61-90/90+ yaşlandırma dilimleri.

Bu üç dosya **saf (pure) fonksiyonlardır** (veritabanına dokunmaz), bu da
`npm test` ile veritabanı kurmadan hızlıca doğrulanabilmelerini sağlar.

## Bilinen bağımlılık uyarısı

`npm audit`, geliştirme zamanı bağımlılığı olan `prisma` CLI'ın (`@prisma/config`
üzerinden) kullandığı `effect` paketinde bir ReDoS zafiyeti (GHSA-7589-6fvf-x4pw)
işaretliyor. Bu paket yalnızca `prisma migrate`/`generate` komutlarını
çalıştırırken devreye girer; üretimde çalışan uygulama koduna (API rotaları,
Next.js runtime) dahil edilmez. Yazım anında bunu düzelten yeni bir kararlı
Prisma sürümü yoktu; bu yüzden riski kabul edip not düşmeyi, deneysel/aday
sürümlere geçmeye tercih ettik.

### Stok (Modül 03, `src/server/stock/stock-service.ts`)
- Stok miktarı hiçbir yerde sütun olarak tutulmaz; `bakiye = depoya girenler − depodan çıkanlar`
  formülüyle hareketlerden hesaplanır. Aynı formüle tarih filtresi eklenerek
  `/stok?tarih=YYYY-AA-GG` geçmiş bir günün durumunu gösterir.
- Transfer tek işlemde iki harekettir (çıkış + giriş); yarım kalan transfer oluşamaz.
- Sayımda kullanıcı farkı değil, **saydığı miktarı** girer; sistem farkı kendisi yazar.
- Çıkış ve transferler `SERIALIZABLE` yalıtımda çalışır: aynı anda iki çıkış
  aynı stoğu harcayamaz, çakışan istek 409 ile "tekrar deneyin" alır.
- Miktarlar istemciden metin olarak alınır ("12,5" dahil) ve doğrudan Decimal'e çevrilir.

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
| 01 — Altyapı, kullanıcılar, güvenlik | Çekirdek tamam (auth, RBAC, audit log, CSRF, giriş ekranı, seed) |
| 02 — Cari hesaplar | Şema + yaşlandırma hesap motoru tamam; ekranlar ve API rotaları sırada |
| 03 — Stok ve depolar | Tamam: depo bazında bakiye, geçmiş tarihli stok görünümü, mal girişi, depolar arası transfer, sayım düzeltmesi, kritik stok uyarısı, ürün kartı, hareket geçmişi. Negatif stok engelli (Serializable işlem). |
| 04 — Sipariş→İrsaliye→Fatura→Tahsilat (KRİTİK) | Şema + KDV/iskonto hesap motoru ve testleri tamam; akışın kendisi (API/ekran) sırada |
| 05 — e-Fatura (UBL-TR) | Planlandı |
| 06 — Eski veri aktarımı (KRİTİK) | Şema (idempotent `ImportBatch`/`ImportRow`) hazır; Excel okuma/eşleme kodu sırada |
| 07 — Patron paneli | Planlandı |
| 08 — Saha satış mobil (Expo) | Planlandı |
| 09 — Yapay zekâ asistanı | Planlandı |
| 10 — Yayın, testler, dokümantasyon | Bu doküman + `npm test` altyapısı sürüyor |
| Bölüm B — Pazarlama | Planlandı |

Güncel saat bazlı plan ve ilerleme işaretleme için `docs/roadmap.html`
dosyasını bir tarayıcıda açın.

## Yapay zekâ kullanımı

Bu projede kod yazımı Claude Code (Anthropic) ile birlikte yürütülmüştür.
Hangi aracın hangi iş için kullanıldığına dair ayrıntılı beyan, teslimdeki
ayrı "Yapay zekâ beyanı" dokümanında yer alacaktır.
