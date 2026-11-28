// ESKİ VERİ AKTARIMI — HÜCRE AYRIŞTIRICILARI (Modül 06).
//
// Excel'deki her sütun farklı biçimlerde girilmiş: "150.000,00", "₺49.745,87",
// "115101.47", "25 bin", "limitsiz"; tarihlerde "05.10.2025", "17/10/25",
// "2025-12-14", "31.02.2025" (geçersiz) gibi. Bu dosya her hücreyi tek bir
// doğru biçime çevirir ve yaptığı ANLAMLI müdahaleyi bir "bulgu" olarak döner.
//
// Raporlama ilkesi:
//  - Biçim farklılıkları (₺/TL eki, 1.234,56 ↔ 1234.56, büyük/küçük harf,
//    fazla boşluk) DÜZELTME SAYILMAZ; bunlar sadece okunur. Aksi halde her
//    satır "düzeltildi" görünür ve rapor anlamını kaybeder.
//  - Değeri veya anlamı değiştiren her müdahale ("25 bin" → 25000, %18 → %20,
//    KDV dahil fiyatın hariçe çevrilmesi) CORRECTED olarak raporlanır.
//  - Otomatik karar verilemeyen ama aktarımı durdurmayan durumlar WARNING,
//    satırın hiç aktarılamaması FAILED'dır.
//
// Tüm fonksiyonlar saftır (veritabanına dokunmaz), parsers.test.ts ile test edilir.
import Decimal from "decimal.js";

export type Cell = string | number | boolean | Date | null | undefined;

export type IssueLevel = "FAILED" | "WARNING" | "CORRECTED";
export type Issue = { level: IssueLevel; message: string };

// ---------------------------------------------------------------------------
// Metin yardımcıları
// ---------------------------------------------------------------------------

/** Hücreyi kırpılmış metne çevirir; boş/tire ise null. İç boşlukları teke indirir. */
export function text(cell: Cell): string | null {
  if (cell === null || cell === undefined) return null;
  if (cell instanceof Date) return cell.toISOString();
  const value = String(cell).replace(/\s+/g, " ").trim();
  if (value === "" || value === "-" || value === "—") return null;
  return value;
}

/**
 * Karşılaştırma anahtarı: Türkçe büyük/küçük harf, şapka/çengel ve noktasız ı
 * farklarını yok sayar. "İNŞAAT DEMIRI", "i̇nşaat demiri" ve "İnşaat Demiri"
 * aynı anahtarı üretir.
 */
export function fold(value: string): string {
  return value
    .toLocaleLowerCase("tr")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/\s+/g, " ")
    .trim();
}

/** "sivas merkez" -> "Sivas Merkez" (Türkçe kurallarıyla: "ilçe" -> "İlçe"). */
export function titleCaseTr(value: string): string {
  return value
    .toLocaleLowerCase("tr")
    .split(" ")
    .map((word) => (word ? word[0].toLocaleUpperCase("tr") + word.slice(1) : word))
    .join(" ");
}

// Firma adı karşılaştırması için hukuki ekler ve "eski kayıt" ibaresi atılır:
// "Başaran Taahhüt Ltd. Şti." ile "BASARAN TAAHHÜT LTD STI" aynı firmadır.
const LEGAL_WORDS = new Set([
  "ltd", "sti", "limited", "sirketi", "as", "a.s", "san", "tic", "ve", "sanayi", "ticaret",
]);

export function companyKey(name: string): string {
  return fold(name)
    .replace(/\(eski kayit\)/g, " ")
    // "A.Ş." noktalardan bölünüp "a" ve "s" kelimelerine ayrılmadan önce atılır.
    .replace(/\ba\.\s?s\.?(?=\s|$)/g, " ")
    .replace(/[.,]/g, " ")
    .split(" ")
    .filter((word) => word && !LEGAL_WORDS.has(word))
    .join(" ");
}

// ---------------------------------------------------------------------------
// Sayılar
// ---------------------------------------------------------------------------

export type NumberResult =
  | {
      ok: true;
      value: Decimal | null; // null = hücre boş
      issues: Issue[];
      vatIncluded: boolean; // "KDV dahil" ibaresi vardı
      note: string | null; // "4.500 (ödeme sözü var)" -> "ödeme sözü var"
    }
  | { ok: false; reason: string };

/**
 * Türkçe/İngilizce karışık yazılmış sayıyı okur.
 *
 * Ayırıcı kuralı (belirsizliği tek kuralla çözer):
 *  - Hem nokta hem virgül varsa Türkçe biçimdir: "1.234,56" -> 1234.56
 *  - Sadece virgül varsa virgül ondalıktır: "172,30" -> 172.30
 *  - Sadece nokta varsa: nokta sonrası tam 3'lü gruplarsa binlik ayırıcıdır
 *    ("50.000" -> 50000, "1.250" -> 1250), değilse ondalıktır ("84.19").
 */
export function parseNumber(cell: Cell): NumberResult {
  const issues: Issue[] = [];
  if (cell === null || cell === undefined) {
    return { ok: true, value: null, issues, vatIncluded: false, note: null };
  }
  if (typeof cell === "number") {
    return { ok: true, value: new Decimal(cell), issues, vatIncluded: false, note: null };
  }

  let raw = String(cell).trim();
  if (raw === "" || raw === "-" || raw === "—") {
    return { ok: true, value: null, issues, vatIncluded: false, note: null };
  }

  if (/yakla[sş][iı]k|civar[iı]|tahmini|~/i.test(raw)) {
    return { ok: false, reason: `Kesin olmayan tutar ("${raw}"); muhasebe teyidi gerekir` };
  }

  // "4.500 (ödeme sözü var)" -> sayı + not. "(kdv hariç)" bilgi değildir,
  // fiyatlar zaten KDV hariç saklanıyor; sessizce atılır.
  let note: string | null = null;
  const parenthesis = raw.match(/\(([^)]*)\)/);
  if (parenthesis) {
    raw = raw.replace(parenthesis[0], " ").trim();
    if (fold(parenthesis[1]) !== "kdv haric") {
      note = parenthesis[1].trim();
      issues.push({ level: "CORRECTED", message: `Tutarın yanındaki not ayrıldı: "${note}"` });
    }
  }

  const vatIncluded = /kdv\s*dahil/i.test(raw);
  raw = raw.replace(/kdv\s*dahil/i, "").replace(/\+\s*kdv/i, "");

  raw = raw.replace(/₺|TL|TRY/gi, "").replace(/\s+/g, "");

  let multiplier = 1;
  const thousandWord = raw.match(/^(-?[\d.,]+)bin$/i);
  if (thousandWord) {
    raw = thousandWord[1];
    multiplier = 1000;
    issues.push({ level: "CORRECTED", message: `"${String(cell).trim()}" sayıya çevrildi` });
  }

  if (!/^-?[\d.,]+$/.test(raw)) {
    return { ok: false, reason: `Sayı okunamadı: "${String(cell).trim()}"` };
  }

  // Aynı ayırıcı birden fazla kez ve son grup 2 haneli: "12,500,00", "1.250.50".
  // Kuralsız yazımdır ama son 2 hane neredeyse kesin kuruştur; değeri okuyup
  // yorumu açıkça yazarak insan kontrolüne bırakıyoruz (WARNING).
  const repeated = raw.match(/^(-?\d{1,3}(?:([.,])\d{3})+)\2(\d{2})$/);
  if (repeated) {
    const integerPart = repeated[1].replace(/[.,]/g, "");
    const value = new Decimal(`${integerPart}.${repeated[3]}`).mul(multiplier);
    issues.push({
      level: "WARNING",
      message: `Belirsiz tutar yazımı "${String(cell).trim()}" ${value.toNumber().toLocaleString("tr-TR", { minimumFractionDigits: 2 })} olarak okundu (son iki hane kuruş kabul edildi); teyit edin`,
    });
    return { ok: true, value, issues, vatIncluded, note };
  }

  let normalized: string;
  if (raw.includes(".") && raw.includes(",")) {
    normalized = raw.replace(/\./g, "").replace(",", ".");
  } else if (raw.includes(",")) {
    normalized = raw.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(raw)) {
    normalized = raw.replace(/\./g, "");
  } else {
    normalized = raw;
  }

  try {
    const value = new Decimal(normalized).mul(multiplier);
    return { ok: true, value, issues, vatIncluded, note };
  } catch {
    return { ok: false, reason: `Sayı okunamadı: "${String(cell).trim()}"` };
  }
}

// ---------------------------------------------------------------------------
// Tarihler
// ---------------------------------------------------------------------------

function validDate(year: number, month: number, day: number): Date | null {
  // Gün/ay sınırını JS'in "31 Şubat -> 3 Mart" taşmasına bırakmıyoruz.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date;
}

export type DateResult = { value: Date | null; issue: Issue | null };

/**
 * Desteklenen biçimler: Excel tarih hücresi, 05.10.2025, 5.3.2025, 17/10/25,
 * 31/10/2025, 25-10-2025, 2025-12-14. Türkiye'de gün önce yazıldığı için
 * "05/10/25" 5 Ekim kabul edilir. 31.02.2025 gibi var olmayan tarihler ve
 * "geçen yıl" gibi ifadeler boş bırakılıp uyarı verilir.
 */
export function parseDate(cell: Cell): DateResult {
  if (cell === null || cell === undefined || cell === "") return { value: null, issue: null };
  if (cell instanceof Date) {
    return { value: validDate(cell.getUTCFullYear(), cell.getUTCMonth() + 1, cell.getUTCDate()), issue: null };
  }

  const raw = String(cell).trim();
  let match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let date: Date | null = null;
  if (match) {
    date = validDate(Number(match[1]), Number(match[2]), Number(match[3]));
  } else if ((match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/))) {
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    const first = Number(match[1]);
    const second = Number(match[2]);
    date = validDate(year, second, first);
    // "10/13/2025": 13. ay olmadığı için gün/ay sırası ancak ABD biçimiyle
    // anlamlı. Sadece bu durumda (belirsizlik yokken) ay/gün okunur.
    if (!date && second > 12 && first <= 12) {
      const us = validDate(year, first, second);
      if (us) {
        return {
          value: us,
          issue: {
            level: "CORRECTED",
            message: `Tarih "${raw}" ay/gün (ABD) biçiminde yazılmış; ${us.toLocaleDateString("tr-TR", { timeZone: "UTC" })} olarak okundu`,
          },
        };
      }
    }
  }

  if (!date) {
    return {
      value: null,
      issue: { level: "WARNING", message: `Geçersiz tarih "${raw}" boş bırakıldı` },
    };
  }
  return { value: date, issue: null };
}

// ---------------------------------------------------------------------------
// Vergi numarası (VKN 10 hane / TCKN 11 hane) — resmi kontrol hanesi algoritmaları
// ---------------------------------------------------------------------------

export function isValidVkn(value: string): boolean {
  if (!/^\d{10}$/.test(value)) return false;
  const digits = value.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const tmp = (digits[i] + (9 - i)) % 10;
    let part = tmp === 0 ? 0 : (tmp * 2 ** (9 - i)) % 9;
    if (tmp !== 0 && part === 0) part = 9;
    sum += part;
  }
  return (10 - (sum % 10)) % 10 === digits[9];
}

export function isValidTckn(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const d = value.split("").map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const eleventh = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return tenth === d[9] && eleventh === d[10];
}

export function parseTaxId(cell: Cell): { value: string | null; issue: Issue | null } {
  const raw = text(cell);
  if (!raw) return { value: null, issue: null };
  const digits = raw.replace(/\D/g, "");

  if (digits.length === 10) {
    return isValidVkn(digits)
      ? { value: digits, issue: null }
      : { value: digits, issue: { level: "WARNING", message: `VKN ${digits} kontrol hanesi tutmuyor` } };
  }
  if (digits.length === 11) {
    return isValidTckn(digits)
      ? { value: digits, issue: null }
      : { value: digits, issue: { level: "WARNING", message: `TCKN ${digits} kontrol hanesi tutmuyor` } };
  }
  if (digits.length === 9) {
    // Excel sayı olarak sakladığı için baştaki 0 düşmüş olabilir.
    const padded = `0${digits}`;
    if (isValidVkn(padded)) {
      return {
        value: padded,
        issue: { level: "CORRECTED", message: `VKN'nin düşen baştaki sıfırı eklendi (${digits} → ${padded})` },
      };
    }
  }
  return {
    value: digits || raw,
    issue: { level: "WARNING", message: `Vergi numarası geçersiz (${raw}): ${digits.length} hane` },
  };
}

// ---------------------------------------------------------------------------
// İletişim
// ---------------------------------------------------------------------------

/** Her biçimi "0532 981 00 38" biçimine getirir (+90, (0346), tireler...). */
export function parsePhone(cell: Cell): { value: string | null; issue: Issue | null } {
  const raw = text(cell);
  if (!raw) return { value: null, issue: null };
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("90") && digits.length === 12) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length === 11) digits = digits.slice(1);
  if (digits.length !== 10) {
    return { value: raw, issue: { level: "WARNING", message: `Telefon numarası anlaşılamadı: "${raw}"` } };
  }
  return {
    value: `0${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`,
    issue: null,
  };
}

export function parseEmail(cell: Cell): { value: string | null; issue: Issue | null } {
  const raw = text(cell);
  if (!raw) return { value: null, issue: null };
  const email = raw.toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { value: null, issue: { level: "WARNING", message: `Geçersiz e-posta "${raw}" aktarılmadı` } };
  }
  return { value: email, issue: null };
}

// ---------------------------------------------------------------------------
// Cari'ye özgü alanlar
// ---------------------------------------------------------------------------

export type PartyKind = "CUSTOMER" | "SUPPLIER";

export function parsePartyType(cell: Cell): PartyKind | null {
  const raw = text(cell);
  if (!raw) return null;
  const key = fold(raw);
  if (key === "m" || key.startsWith("muster")) return "CUSTOMER";
  if (key === "t" || key.startsWith("tedarik")) return "SUPPLIER";
  return null;
}

/** Tek Düzen Hesap Planı: 120 Alıcılar (müşteri), 320 Satıcılar (tedarikçi). */
export function typeFromCode(code: string | null): PartyKind | null {
  if (!code) return null;
  if (code.startsWith("120.")) return "CUSTOMER";
  if (code.startsWith("320.")) return "SUPPLIER";
  return null;
}

/** "B/A" sütunu. Açıklama sayfası: B = bize borçlu, A = bizim borçlu olduğumuz taraf. */
export function parseBalanceSide(cell: Cell): "DEBIT" | "CREDIT" | null {
  const raw = text(cell);
  if (!raw) return null;
  const key = fold(raw);
  if (key === "b" || key.startsWith("borc")) return "DEBIT";
  if (key === "a" || key.startsWith("alacak")) return "CREDIT";
  return null;
}

export function parseCurrency(cell: Cell): { value: "TRY" | "EUR"; issue: Issue | null } {
  const raw = text(cell);
  if (!raw) return { value: "TRY", issue: null };
  const key = fold(raw);
  if (["tl", "₺", "try"].includes(key)) return { value: "TRY", issue: null };
  if (["€", "eur", "euro"].includes(key)) return { value: "EUR", issue: null };
  return { value: "TRY", issue: { level: "WARNING", message: `Bilinmeyen döviz "${raw}", TL kabul edildi` } };
}

const PROVINCES = [
  "Adana", "Adıyaman", "Afyonkarahisar", "Ağrı", "Aksaray", "Amasya", "Ankara", "Antalya", "Ardahan",
  "Artvin", "Aydın", "Balıkesir", "Bartın", "Batman", "Bayburt", "Bilecik", "Bingöl", "Bitlis", "Bolu",
  "Burdur", "Bursa", "Çanakkale", "Çankırı", "Çorum", "Denizli", "Diyarbakır", "Düzce", "Edirne",
  "Elazığ", "Erzincan", "Erzurum", "Eskişehir", "Gaziantep", "Giresun", "Gümüşhane", "Hakkari", "Hatay",
  "Iğdır", "Isparta", "İstanbul", "İzmir", "Kahramanmaraş", "Karabük", "Karaman", "Kars", "Kastamonu",
  "Kayseri", "Kilis", "Kırıkkale", "Kırklareli", "Kırşehir", "Kocaeli", "Konya", "Kütahya", "Malatya",
  "Manisa", "Mardin", "Mersin", "Muğla", "Muş", "Nevşehir", "Niğde", "Ordu", "Osmaniye", "Rize",
  "Sakarya", "Samsun", "Şanlıurfa", "Siirt", "Sinop", "Sivas", "Şırnak", "Tekirdağ", "Tokat", "Trabzon",
  "Tunceli", "Uşak", "Van", "Yalova", "Yozgat", "Zonguldak",
];
const PROVINCE_BY_KEY = new Map(PROVINCES.map((p) => [fold(p), p]));

/** "SIVAS", "sivas", "Sıvas" (yazım hatası) -> "Sivas". Listede yoksa olduğu gibi + uyarı. */
export function parseCity(cell: Cell): { value: string | null; issue: Issue | null } {
  const raw = text(cell);
  if (!raw) return { value: null, issue: null };
  const match = PROVINCE_BY_KEY.get(fold(raw));
  if (match) return { value: match, issue: null };
  return { value: titleCaseTr(raw), issue: { level: "WARNING", message: `İl adı tanınmadı: "${raw}"` } };
}

// Brif: "sahada 4 satışçımız çalışıyor". Excel'de aynı kişi 4-5 farklı biçimde
// yazılmış ("E. Doğan", "emre doğan", "Emre"); her yazımı tek kişiye bağlıyoruz.
// Anahtar fold() edilmiş haldir.
export const SALESPEOPLE = {
  "Emre Doğan": "satisci@demirtas.local",
  "Mehmet Kaya": "mehmet.kaya@demirtas.local",
  "Ahmet Yılmaz": "ahmet.yilmaz@demirtas.local",
  "Serkan Öztürk": "serkan.ozturk@demirtas.local",
} as const;
export type SalespersonName = keyof typeof SALESPEOPLE;

const SALESPERSON_ALIASES: Record<string, SalespersonName> = {
  "e. dogan": "Emre Doğan", "emre dogan": "Emre Doğan", emre: "Emre Doğan",
  mehmet: "Mehmet Kaya", "mehmet k.": "Mehmet Kaya", "mehmet kaya": "Mehmet Kaya",
  ahmet: "Ahmet Yılmaz", "ahmet y.": "Ahmet Yılmaz", "ahmet yilmaz": "Ahmet Yılmaz",
  serkan: "Serkan Öztürk", "serkan o.": "Serkan Öztürk", "serkan ozturk": "Serkan Öztürk",
};

export function parseSalesperson(cell: Cell): { value: SalespersonName | null; issue: Issue | null } {
  const raw = text(cell);
  if (!raw) return { value: null, issue: null };
  const key = fold(raw);
  if (key.includes("ayrildi")) {
    return {
      value: null,
      issue: { level: "WARNING", message: `Satışçı "${raw}" işten ayrılmış; müşteri satışçısız aktarıldı, atama yapılmalı` },
    };
  }
  const match = SALESPERSON_ALIASES[key];
  if (!match) {
    return { value: null, issue: { level: "WARNING", message: `Satışçı tanınmadı: "${raw}"` } };
  }
  return { value: match, issue: null };
}

export type NoteFlags = {
  orderBlocked: boolean; // konkordato -> sipariş blokesi
  closed: boolean; // kapalı hesap -> pasif
  cashOnly: boolean; // peşin çalış -> risk limiti 0
  duplicateHint: boolean; // "mükerrer?"
  legacyHint: boolean; // "eski sistemden"
};

export function parseNoteFlags(note: string | null): NoteFlags {
  const key = note ? fold(note) : "";
  return {
    orderBlocked: key.includes("konkordato") || key.includes("mal verme"),
    closed: key.includes("kapandi") || key.includes("kapali hesap") || key.includes("kullanma"),
    cashOnly: key.includes("pesin"),
    duplicateHint: key.includes("mukerrer"),
    legacyHint: key.includes("eski sistem"),
  };
}

// ---------------------------------------------------------------------------
// Ürüne özgü alanlar
// ---------------------------------------------------------------------------

export type UnitCode =
  | "KG" | "TORBA" | "TON" | "ADET" | "METRE" | "M2" | "KOVA" | "KUTU" | "PAKET" | "RULO" | "BOY" | "MAKARA";

const UNIT_ALIASES: Record<string, UnitCode> = {
  torba: "TORBA", trb: "TORBA",
  kg: "KG", kilo: "KG", kilogram: "KG",
  ton: "TON",
  adet: "ADET", adt: "ADET", "ad.": "ADET", ad: "ADET",
  kova: "KOVA",
  kutu: "KUTU", kt: "KUTU",
  paket: "PAKET", pk: "PAKET",
  rulo: "RULO",
  m2: "M2", "m²": "M2", metrekare: "M2",
  m: "METRE", mt: "METRE", metre: "METRE",
  boy: "BOY",
  makara: "MAKARA",
};

export function parseUnit(cell: Cell): UnitCode | null {
  const raw = text(cell);
  if (!raw) return null;
  return UNIT_ALIASES[fold(raw)] ?? UNIT_ALIASES[raw.toLowerCase()] ?? null;
}

/** "1 torba = 50 kg", "1 kutu = 1,44 m²" -> { from, factor, to }. */
export function parseConversion(
  cell: Cell,
): { from: UnitCode; factor: Decimal; to: UnitCode } | null {
  const raw = text(cell);
  if (!raw) return null;
  const match = raw.match(/^1\s*(\S+)\s*=\s*([\d.,]+)\s*(\S+)$/);
  if (!match) return null;
  const from = parseUnit(match[1]);
  const to = parseUnit(match[3]);
  const factor = parseNumber(match[2]);
  if (!from || !to || !factor.ok || !factor.value || factor.value.lte(0)) return null;
  return { from, factor: factor.value, to };
}

/** Ürün adındaki "50 kg" ifadesi: çevrim sütunu boş olan torbalı ürünler için. */
export function kgFromName(name: string): Decimal | null {
  const match = name.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
  return match ? new Decimal(match[1].replace(",", ".")) : null;
}

/**
 * KDV: "%20", "20", 20, "0,20" (oran olarak yazılmış). Brif geçerli oranları
 * %1, %10, %20 olarak veriyor; Temmuz 2023'te %8 -> %10 ve %18 -> %20
 * yükseldiği için eski oranlar yenisine taşınır ve raporlanır.
 */
export function parseVat(cell: Cell): { value: 1 | 10 | 20 | null; issue: Issue | null } {
  const raw = text(cell);
  if (raw === null) return { value: null, issue: { level: "FAILED", message: "KDV oranı boş" } };
  const parsed = parseNumber(raw.replace("%", ""));
  if (!parsed.ok || !parsed.value) {
    return { value: null, issue: { level: "FAILED", message: `KDV oranı okunamadı: "${raw}"` } };
  }
  let rate = parsed.value;
  if (rate.lt(1) && rate.gt(0)) rate = rate.mul(100); // 0,20 -> 20

  const n = rate.toNumber();
  if (n === 1 || n === 10 || n === 20) return { value: n, issue: null };
  if (n === 18 || n === 8) {
    const updated = n === 18 ? 20 : 10;
    return {
      value: updated,
      issue: { level: "CORRECTED", message: `KDV %${n} güncel orana çevrildi: %${updated} (2023 oran değişikliği)` },
    };
  }
  return { value: null, issue: { level: "FAILED", message: `Geçersiz KDV oranı: "${raw}"` } };
}

/** Depo stok hücresi: sayı, "yok"/"bitti" (=0), "sayılacak" (bilinmiyor). */
export function parseStockQuantity(cell: Cell, warehouse: string): { value: Decimal; issue: Issue | null } {
  if (typeof cell === "string") {
    const key = fold(cell);
    if (key === "yok" || key === "bitti") {
      return { value: new Decimal(0), issue: { level: "CORRECTED", message: `${warehouse} stoğu "${cell}" → 0` } };
    }
    if (key.includes("sayilacak")) {
      return {
        value: new Decimal(0),
        issue: { level: "WARNING", message: `${warehouse} stoğu bilinmiyor ("${cell}"); 0 alındı, sayım yapılmalı` },
      };
    }
  }
  const parsed = parseNumber(cell);
  if (!parsed.ok) {
    return { value: new Decimal(0), issue: { level: "WARNING", message: `${warehouse} stoğu okunamadı; 0 alındı` } };
  }
  const value = parsed.value ?? new Decimal(0);
  if (value.isNegative()) {
    return {
      value: new Decimal(0),
      issue: { level: "WARNING", message: `${warehouse} stoğu eksi (${value.toString()}); 0 alındı, sayım yapılmalı` },
    };
  }
  return { value, issue: null };
}

export function parseBarcode(cell: Cell): { value: string | null; issue: Issue | null } {
  const raw = text(cell);
  if (!raw) return { value: null, issue: null };
  if (/e\+/i.test(raw)) {
    return {
      value: null,
      issue: { level: "WARNING", message: `Barkod Excel'de bilimsel gösterime dönüşüp bozulmuş ("${raw}"); aktarılmadı` },
    };
  }
  return { value: raw.replace(/\s/g, ""), issue: null };
}

const CATEGORIES = [
  "Çimento", "Harç ve Yapıştırıcı", "İnşaat Demiri", "Duvar Malzemesi", "Boya", "Yalıtım",
  "Seramik", "Tesisat", "Elektrik", "Hırdavat", "Agrega", "Kereste ve Hurda",
];
const CATEGORY_BY_KEY = new Map(CATEGORIES.map((c) => [fold(c), c]));

export function parseCategory(cell: Cell): string | null {
  const raw = text(cell);
  if (!raw) return null;
  return CATEGORY_BY_KEY.get(fold(raw)) ?? titleCaseTr(raw);
}
