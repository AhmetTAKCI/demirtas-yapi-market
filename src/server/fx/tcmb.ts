// TCMB GÜNLÜK KUR SERVİSİ (Modül 02 — dövizli cari).
//
// Brif: "EUR çalışan tedarikçi için kur, TCMB'nin günlük kur servisinden
// otomatik alınmalı."
//  - Bugünün kuru:   https://www.tcmb.gov.tr/kurlar/today.xml
//  - Geçmiş bir gün: https://www.tcmb.gov.tr/kurlar/YYYYAA/GGAAYYYY.xml
//    (hafta sonu/tatilde dosya yoktur, 404 döner -> önceki iş gününe bakılır)
//
// Değerlemede DÖVİZ ALIŞ kuru (ForexBuying) kullanılır: VUK uygulamasında
// dövizli alacak ve borçlar TCMB döviz alış kuruyla değerlenir. Satış kuru da
// saklanır (ileride gerekirse).
//
// Kurlar ExchangeRate tablosunda saklanır; aynı gün için TCMB'ye ikinci kez
// gidilmez. TCMB'ye ulaşılamazsa hata fırlatılmaz, son bilinen kur "eski"
// işaretiyle döner — ekran çalışmaya devam eder, kullanıcı uyarılır.
import type { PrismaClient } from "../../generated/prisma/client";

const BASE_URL = "https://www.tcmb.gov.tr/kurlar";
const FETCH_TIMEOUT_MS = 5000;
const MAX_LOOKBACK_DAYS = 7; // en uzun resmi tatil zinciri için yeterli

export type TcmbRate = { date: Date; buying: string; selling: string };

/** XML'den kur tarihini ve EUR alış/satış kurunu okur. Saf fonksiyon (test edilir). */
export function parseTcmbXml(xml: string, currency = "EUR"): TcmbRate | null {
  const dateMatch = xml.match(/Tarih="(\d{2})\.(\d{2})\.(\d{4})"/);
  const block = xml.match(new RegExp(`<Currency[^>]*CurrencyCode="${currency}"[^>]*>([\\s\\S]*?)</Currency>`));
  if (!dateMatch || !block) return null;
  const buying = block[1].match(/<ForexBuying>([\d.]+)<\/ForexBuying>/)?.[1];
  const selling = block[1].match(/<ForexSelling>([\d.]+)<\/ForexSelling>/)?.[1];
  if (!buying || !selling) return null;
  const [, dd, mm, yyyy] = dateMatch;
  return { date: new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd))), buying, selling };
}

function archiveUrl(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = date.getUTCFullYear();
  return `${BASE_URL}/${yyyy}${mm}/${dd}${mm}${yyyy}.xml`;
}

async function fetchXml(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null; // ağ hatası / zaman aşımı
  }
}

/** Türkiye takvim günü (UTC gece yarısı olarak). Sunucu UTC'de çalışsa da doğru günü verir. */
export function istanbulToday(now = new Date()): Date {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" })
    .format(now)
    .split("-")
    .map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

async function store(db: PrismaClient, rate: TcmbRate) {
  await db.exchangeRate.upsert({
    where: { currency_date: { currency: "EUR", date: rate.date } },
    update: { buyRate: rate.buying, sellRate: rate.selling },
    create: { currency: "EUR", date: rate.date, buyRate: rate.buying, sellRate: rate.selling },
  });
}

/** TCMB'den kuru çekip saklar. Bugün için today.xml, geçmiş için arşiv (geriye doğru). */
export async function fetchAndStoreEurRate(db: PrismaClient, day: Date): Promise<TcmbRate | null> {
  const isToday = day.getTime() >= istanbulToday().getTime();
  if (isToday) {
    const xml = await fetchXml(`${BASE_URL}/today.xml`);
    const rate = xml ? parseTcmbXml(xml) : null;
    if (rate) await store(db, rate);
    return rate;
  }
  for (let back = 0; back < MAX_LOOKBACK_DAYS; back++) {
    const candidate = new Date(day.getTime() - back * 86_400_000);
    const xml = await fetchXml(archiveUrl(candidate));
    const rate = xml ? parseTcmbXml(xml) : null;
    if (rate) {
      await store(db, rate);
      return rate;
    }
  }
  return null;
}

export type EurRate = {
  rate: string; // döviz alış
  date: Date; // kurun TCMB yayın tarihi
  stale: boolean; // TCMB'ye ulaşılamadı, eski kur kullanılıyor
};

// Aynı sunucu sürecinde aynı gün için TCMB'ye tekrar tekrar gidilmesini önler
// (ör. hafta sonu today.xml cuma kurunu döndürür; her sayfa açılışında
// yeniden denemek gereksiz).
const lastAttempt = new Map<string, number>();
const RETRY_AFTER_MS = 60 * 60 * 1000;

/**
 * `day` günü için geçerli EUR kuru: o gün veya ondan önceki en yakın yayın.
 * Önce veritabanına bakar; yoksa (veya bugün için henüz çekilmediyse) TCMB'den çeker.
 */
export async function getEurRate(db: PrismaClient, day: Date): Promise<EurRate | null> {
  const lookup = () =>
    db.exchangeRate.findFirst({
      where: { currency: "EUR", date: { lte: day } },
      orderBy: { date: "desc" },
    });

  let found = await lookup();
  const isToday = day.getTime() >= istanbulToday().getTime();
  // Geçmiş gün için: o güne 7 günden yakın bir kayıt varsa yeterli (arada tatil olabilir).
  const fresh =
    found &&
    (isToday
      ? found.date.getTime() === day.getTime()
      : day.getTime() - found.date.getTime() < MAX_LOOKBACK_DAYS * 86_400_000);

  const key = day.toISOString().slice(0, 10);
  const recentlyTried = Date.now() - (lastAttempt.get(key) ?? 0) < RETRY_AFTER_MS;

  if (!fresh && !recentlyTried) {
    lastAttempt.set(key, Date.now());
    await fetchAndStoreEurRate(db, day);
    found = await lookup();
  }
  if (!found) return null;

  // Bugün için: today.xml hafta sonu/tatilde son iş gününün kurunu verir; bu
  // "eski" sayılmaz. Eski sayılan, son 4 günde hiç kur bulunamamasıdır.
  const ageDays = (day.getTime() - found.date.getTime()) / 86_400_000;
  return { rate: found.buyRate.toString(), date: found.date, stale: ageDays > 4 };
}
