// ESKİ VERİ AKTARIMI — PLANLAMA (Modül 06, KRİTİK).
//
// Excel satırlarını okur, her satır için "ne yazılacak" ve "rapora ne
// düşülecek" kararını verir. VERİTABANINA DOKUNMAZ: mevcut kayıtlar
// (`ExistingState`) parametre olarak gelir. Böylece tüm kurallar plan.test.ts
// ile veritabanı kurmadan doğrulanır; yazma işi apply.ts'tedir.
//
// CARİLER için kararlar (README "Aktarım kuralları" bölümünde de var):
//  1. Aynı VKN/TCKN'li satırlar aynı firmadır. Asıl kayıt: 120.01/320.01
//     serisinden kodu olan; yoksa kodu olan; yoksa ilk satır. Diğerleri
//     AKTARILMAZ (FAILED) ve bakiyeleri raporda yazılır. Toplamak çift sayım,
//     atmak alacak kaybı riski taşıdığı için bu karar muhasebeye bırakılır.
//  2. VKN'siz bir satır, aktarılan bir carinin unvanıyla eşleşiyorsa
//     (hukuki ekler hariç) ve kodsuz/eski kayıtsa olası mükerrer sayılır (FAILED).
//  3. Aynı cari kodu iki FARKLI firmaya verilmişse ilki kodu korur, ikinciye
//     serideki ilk boş kod verilir. Kodsuz satıra da aynı şekilde kod verilir
//     (önce veritabanında aynı VKN/unvanla kayıt var mı diye bakılır).
//  4. Tipi ile kod serisi (120 = alıcı, 320 = satıcı) çelişirse cari
//     "hem müşteri hem tedarikçi" (BOTH) aktarılır ve uyarı verilir.
//  5. Açılış bakiyesi 31.12.2025 tarihli tek bir cari harekettir. B/A boşsa
//     tipe göre (müşteri → borç, tedarikçi → alacak) tamamlanır; eksi
//     bakiyenin yönü ters çevrilir. EUR carinin bakiyesi EUR olarak kalır.
//
// ÜRÜNLER için kararlar:
//  6. Aynı stok kodu iki farklı ürüne verilmişse, kod öneki kendi
//     kategorisininkiyle uyan ürün kodu korur; diğerine kategorinin önekiyle
//     sıradaki boş kod verilir.
//  7. Stok, fiyat ve kritik seviye Excel'de "Birim" sütunundaki birimle
//     yazılmıştır; stok sistemde temel birime (kg, m², adet...) çevrilerek tutulur.
//  8. Fiyatlar KDV hariç saklanır; "KDV dahil" yazılmışsa hariçe çevrilir.
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import {
  companyKey,
  fold,
  kgFromName,
  parseBalanceSide,
  parseBarcode,
  parseCategory,
  parseCity,
  parseConversion,
  parseCurrency,
  parseDate,
  parseEmail,
  parseNoteFlags,
  parseNumber,
  parsePartyType,
  parsePhone,
  parseSalesperson,
  parseStockQuantity,
  parseTaxId,
  parseUnit,
  parseVat,
  SALESPEOPLE,
  text,
  titleCaseTr,
  typeFromCode,
  type Cell,
  type Issue,
  type IssueLevel,
  type UnitCode,
} from "./parsers";

export type SourceRow = { rowNumber: number; cells: Record<string, Cell> };

export type RowStatus = "IMPORTED" | "CORRECTED" | "WARNING" | "FAILED" | "SKIPPED_DUPLICATE";

export type ExistingState = {
  /** Önceki çalıştırmalarda başarıyla aktarılmış satırların parmak izleri. */
  importedHashes: Set<string>;
  partyCodes: Set<string>;
  partyCodeByTaxId: Map<string, string>;
  partyCodeByCompanyKey: Map<string, string>;
  productCodes: Set<string>;
  productCodeByNameKey: Map<string, string>;
};

export function emptyExistingState(): ExistingState {
  return {
    importedHashes: new Set(),
    partyCodes: new Set(),
    partyCodeByTaxId: new Map(),
    partyCodeByCompanyKey: new Map(),
    productCodes: new Set(),
    productCodeByNameKey: new Map(),
  };
}

export type PartyData = {
  code: string;
  name: string;
  type: "CUSTOMER" | "SUPPLIER" | "BOTH";
  currency: "TRY" | "EUR";
  taxId: string | null;
  taxOffice: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  district: string | null;
  note: string | null;
  riskLimit: string | null; // null = limit tanımsız
  isOrderBlocked: boolean;
  isActive: boolean;
  salespersonEmail: string | null;
  opening: { direction: "DEBIT" | "CREDIT"; amount: string; dueDate: Date } | null;
};

export type ProductData = {
  code: string;
  name: string;
  category: string | null;
  barcode: string | null;
  vatRate: 1 | 10 | 20;
  baseUnit: UnitCode;
  salesUnit: UnitCode;
  unitsPerSalesUnit: string;
  purchaseUnit: UnitCode | null;
  unitsPerPurchaseUnit: string | null;
  criticalStockLevel: string; // temel birim
  listPrice: string; // satış birimi başına, KDV hariç
  costPrice: string;
  openingStock: { MERKEZ: string; OSB: string }; // temel birim
};

export type PlannedRow<T> = {
  sheet: "Cariler" | "Ürünler";
  rowNumber: number;
  label: string;
  hash: string;
  status: RowStatus;
  reasons: string[];
  data: T | null; // FAILED ve SKIPPED satırlarda null
};

const LEVEL_ORDER: IssueLevel[] = ["FAILED", "WARNING", "CORRECTED"];

function statusOf(issues: Issue[]): RowStatus {
  for (const level of LEVEL_ORDER) {
    if (issues.some((i) => i.level === level)) return level;
  }
  return "IMPORTED";
}

// Aktarım KURALLARI değiştiğinde bu sayı artırılır. Parmak izine dahil olduğu
// için önceki sürümle aktarılmış satırlar "değişmemiş" sayılmaz, yeni
// kurallarla yeniden değerlendirilip upsert edilir.
export const RULES_VERSION = 2;

function rowHash(sheet: string, cells: Record<string, Cell>): string {
  const normalized = Object.keys(cells)
    .sort()
    .map((key) => {
      const value = cells[key];
      return [key, value instanceof Date ? value.toISOString() : (value ?? null)];
    });
  return createHash("sha256")
    .update(`v${RULES_VERSION}|${sheet}`)
    .update(JSON.stringify(normalized))
    .digest("hex");
}

function money(value: Decimal): string {
  return value.toNumber().toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "120.01.068" -> { prefix: "120.01.", number: 68, width: 3 } */
function splitCode(code: string): { prefix: string; number: number; width: number } | null {
  const match = code.match(/^(.*?)(\d+)$/);
  return match ? { prefix: match[1], number: Number(match[2]), width: match[2].length } : null;
}

/** Verilen önek için, hem dosyada hem veritabanında kullanılmamış ilk kod. */
function nextFreeCode(prefix: string, width: number, used: Set<string>): string {
  let max = 0;
  for (const code of used) {
    const parts = code.startsWith(prefix) ? splitCode(code) : null;
    if (parts && parts.prefix === prefix) max = Math.max(max, parts.number);
  }
  let candidate = max + 1;
  while (used.has(prefix + String(candidate).padStart(width, "0"))) candidate++;
  return prefix + String(candidate).padStart(width, "0");
}

// ===========================================================================
// CARİLER
// ===========================================================================

type PartyCandidate = {
  row: SourceRow;
  code: string | null;
  name: string | null;
  taxId: string | null;
  key: string; // companyKey
  issues: Issue[];
};

export const OPENING_BALANCE_DATE = new Date(Date.UTC(2025, 11, 31)); // Açıklama sayfası: 31.12.2025

export function planParties(rows: SourceRow[], existing: ExistingState): PlannedRow<PartyData>[] {
  const candidates: PartyCandidate[] = rows.map((row) => {
    const taxId = parseTaxId(row.cells["VKN / TCKN"]);
    const name = text(row.cells["Ünvan"]);
    return {
      row,
      code: text(row.cells["Cari Kodu"]),
      name,
      taxId: taxId.value,
      key: name ? companyKey(name) : "",
      issues: taxId.issue ? [taxId.issue] : [],
    };
  });

  // --- Kural 1: aynı VKN = aynı firma --------------------------------------
  const rank = (c: PartyCandidate) =>
    c.code && /^(120|320)\.01\./.test(c.code) ? 0 : c.code ? 1 : 2;
  const byTaxId = new Map<string, PartyCandidate[]>();
  for (const c of candidates) {
    if (c.taxId) byTaxId.set(c.taxId, [...(byTaxId.get(c.taxId) ?? []), c]);
  }
  const primaryOf = new Map<PartyCandidate, PartyCandidate>();
  for (const group of byTaxId.values()) {
    if (group.length < 2) continue;
    const primary = [...group].sort((a, b) => rank(a) - rank(b) || a.row.rowNumber - b.row.rowNumber)[0];
    for (const c of group) if (c !== primary) primaryOf.set(c, primary);
  }

  const duplicateMessage = (c: PartyCandidate, primary: PartyCandidate, why: string) => {
    const balance = parseNumber(c.row.cells["Açılış Bakiyesi"]);
    const side = parseBalanceSide(c.row.cells["B/A"]);
    const balanceText =
      balance.ok && balance.value && !balance.value.isZero()
        ? ` Bu satırın bakiyesi (${money(balance.value)}${side ? (side === "DEBIT" ? " borç" : " alacak") : ""}) aktarılmadı;`
          + " asıl kayda eklenip eklenmeyeceğine muhasebe karar vermeli."
        : "";
    return `Mükerrer kayıt: ${why} satır ${primary.row.rowNumber} (${primary.code ?? "kodsuz"} ${primary.name}) ile aynı firma.${balanceText}`;
  };

  // --- Kural 2: VKN'siz satırda unvan eşleşmesi ------------------------------
  const keyOwners = new Map<string, PartyCandidate>();
  for (const c of candidates) {
    if (c.key && !primaryOf.has(c) && c.taxId && !keyOwners.has(c.key)) keyOwners.set(c.key, c);
  }
  for (const c of candidates) {
    if (c.taxId || !c.key || primaryOf.has(c)) continue;
    const owner = keyOwners.get(c.key);
    if (!owner || owner === c) continue;
    const flags = parseNoteFlags(text(c.row.cells["Not"]));
    const looksLegacy = !c.code || c.code.startsWith("120.09.") || flags.duplicateHint || flags.legacyHint;
    if (looksLegacy) {
      primaryOf.set(c, owner);
    } else {
      c.issues.push({
        level: "WARNING",
        message: `Satır ${owner.row.rowNumber} (${owner.code}) ile aynı unvanda; VKN olmadığı için ayrı cari olarak aktarıldı, kontrol edin`,
      });
    }
  }

  // --- Kural 3: kod çakışması ve kodsuz satırlar -----------------------------
  const usedCodes = new Set<string>(existing.partyCodes);
  for (const c of candidates) if (c.code && !primaryOf.has(c)) usedCodes.add(c.code);
  const codeHolder = new Map<string, PartyCandidate>();

  const results: PlannedRow<PartyData>[] = [];
  for (const c of candidates) {
    const label = `${c.code ?? "(kodsuz)"} — ${c.name ?? "(unvan yok)"}`;
    const hash = rowHash("Cariler", c.row.cells);
    const base = { sheet: "Cariler" as const, rowNumber: c.row.rowNumber, label, hash };

    if (!c.name) {
      results.push({ ...base, status: "FAILED", reasons: ["Unvan boş; cari tanımlanamaz"], data: null });
      continue;
    }
    const primary = primaryOf.get(c);
    if (primary) {
      const why = c.taxId ? `VKN/TCKN ${c.taxId},` : "unvan benzerliği,";
      results.push({ ...base, status: "FAILED", reasons: [duplicateMessage(c, primary, why)], data: null });
      continue;
    }

    const issues = [...c.issues];
    const cells = c.row.cells;

    // Tip
    const declaredType = parsePartyType(cells["Tipi"]);
    const codeType = typeFromCode(c.code);
    let type: PartyData["type"];
    if (declaredType && codeType && declaredType !== codeType) {
      type = "BOTH";
      issues.push({
        level: "WARNING",
        message: `Tipi "${text(cells["Tipi"])}" ama kod ${c.code} ${codeType === "CUSTOMER" ? "alıcı (120)" : "satıcı (320)"} serisinde; hem müşteri hem tedarikçi olarak aktarıldı`,
      });
    } else if (declaredType ?? codeType) {
      type = (declaredType ?? codeType)!;
      if (!declaredType) {
        issues.push({ level: "CORRECTED", message: `Tipi boştu; kod serisine göre ${type === "CUSTOMER" ? "müşteri" : "tedarikçi"} kabul edildi` });
      }
    } else {
      results.push({ ...base, status: "FAILED", reasons: [`Cari tipi anlaşılamadı: "${text(cells["Tipi"]) ?? ""}"`], data: null });
      continue;
    }

    // Kod
    let code = c.code;
    const holder = code ? codeHolder.get(code) : undefined;
    if (!code || holder) {
      const reused =
        (c.taxId && existing.partyCodeByTaxId.get(c.taxId)) || existing.partyCodeByCompanyKey.get(c.key) || null;
      const prefix = type === "SUPPLIER" ? "320.01." : "120.01.";
      const newCode = reused ?? nextFreeCode(prefix, 3, usedCodes);
      usedCodes.add(newCode);
      issues.push({
        level: "CORRECTED",
        message: holder
          ? `Cari kodu ${code} satır ${holder.row.rowNumber} (${holder.name}) tarafından kullanılıyor; bu cariye ${newCode} verildi`
          : reused
            ? `Cari kodu boştu; sistemde aynı firmanın kodu (${newCode}) kullanıldı`
            : `Cari kodu boştu; ${newCode} kodu verildi`,
      });
      code = newCode;
    }
    codeHolder.set(code, c);
    if (code.startsWith("120.09.")) {
      issues.push({ level: "WARNING", message: "Eski sistem kodu (120.09); güncel 120.01 serisine taşınması değerlendirilmeli" });
    }

    // Döviz
    const currency = parseCurrency(cells["Döviz"]);
    if (currency.issue) issues.push(currency.issue);

    // Not ve iş kuralları
    const note = text(cells["Not"]);
    const flags = parseNoteFlags(note);
    if (flags.orderBlocked) {
      issues.push({ level: "CORRECTED", message: `Not "${note}" nedeniyle sipariş blokesi konuldu` });
    }
    if (flags.closed) {
      issues.push({ level: "CORRECTED", message: `Not "${note}" nedeniyle cari pasif aktarıldı (bakiyesi korunur)` });
    }

    // Risk limiti
    let riskLimit: string | null = null;
    const riskRaw = text(cells["Risk Limiti"]);
    if (riskRaw && fold(riskRaw) !== "limitsiz") {
      const risk = parseNumber(cells["Risk Limiti"]);
      if (risk.ok && risk.value) {
        riskLimit = risk.value.toString();
        issues.push(...risk.issues);
      } else if (!risk.ok) {
        issues.push({ level: "WARNING", message: `Risk limiti okunamadı ("${riskRaw}"); limitsiz bırakıldı` });
      }
    }
    if (flags.cashOnly) {
      riskLimit = "0";
      issues.push({ level: "CORRECTED", message: `Not "${note}" nedeniyle risk limiti 0 yapıldı (vadeli her sipariş onaya düşer)` });
    }

    // Açılış bakiyesi
    let opening: PartyData["opening"] = null;
    const balance = parseNumber(cells["Açılış Bakiyesi"]);
    let partyNote = note;
    if (!balance.ok) {
      issues.push({ level: "WARNING", message: `${balance.reason}; açılış bakiyesi aktarılmadı` });
    } else if (balance.value && !balance.value.isZero()) {
      issues.push(...balance.issues);
      if (balance.note) partyNote = [partyNote, balance.note].filter(Boolean).join(" / ");

      let direction = parseBalanceSide(cells["B/A"]);
      if (!direction) {
        direction = type === "SUPPLIER" ? "CREDIT" : "DEBIT";
        issues.push({
          level: "CORRECTED",
          message: `B/A boştu; ${type === "SUPPLIER" ? "tedarikçi olduğu için alacak" : "müşteri olduğu için borç"} kabul edildi`,
        });
      }
      let amount = balance.value;
      if (amount.isNegative()) {
        direction = direction === "DEBIT" ? "CREDIT" : "DEBIT";
        amount = amount.abs();
        issues.push({
          level: "WARNING",
          message: `Bakiye eksi yazılmış (${text(cells["Açılış Bakiyesi"])} ${text(cells["B/A"]) ?? ""}); ${money(amount)} ${direction === "DEBIT" ? "borç" : "alacak"} olarak aktarıldı, teyit edin`,
        });
      }

      // Yaşlandırma için vade: son işlem tarihi (yoksa bakiye tarihi).
      const lastActivity = parseDate(cells["Son İşlem Tarihi"]);
      if (lastActivity.issue) issues.push(lastActivity.issue);
      const dueDate =
        lastActivity.value && lastActivity.value <= OPENING_BALANCE_DATE ? lastActivity.value : OPENING_BALANCE_DATE;
      opening = { direction, amount: amount.toString(), dueDate };
    } else {
      const lastActivity = parseDate(cells["Son İşlem Tarihi"]);
      if (lastActivity.issue) issues.push(lastActivity.issue);
    }

    // İletişim ve adres
    const phone = parsePhone(cells["Telefon"]);
    const email = parseEmail(cells["E-posta"]);
    const city = parseCity(cells["İl"]);
    for (const r of [phone, email, city]) if (r.issue) issues.push(r.issue);
    const district = text(cells["İlçe"]);

    // Satışçı (yalnızca müşteriler için anlamlı)
    let salespersonEmail: string | null = null;
    if (type !== "SUPPLIER") {
      const sp = parseSalesperson(cells["Satışçı"]);
      if (sp.issue) issues.push(sp.issue);
      salespersonEmail = sp.value ? SALESPEOPLE[sp.value] : null;
    }

    const status = statusOf(issues);
    const data: PartyData = {
      code,
      name: c.name,
      type,
      currency: currency.value,
      taxId: c.taxId,
      taxOffice: text(cells["Vergi Dairesi"]),
      phone: phone.value,
      email: email.value,
      city: city.value,
      district: district ? titleCaseTr(district) : null,
      note: partyNote,
      riskLimit,
      isOrderBlocked: flags.orderBlocked,
      isActive: !flags.closed,
      salespersonEmail,
      opening,
    };

    if (existing.importedHashes.has(hash)) {
      results.push({ ...base, label: `${code} — ${c.name}`, status: "SKIPPED_DUPLICATE", reasons: ["Önceki aktarımda aynen aktarılmıştı; dokunulmadı"], data: null });
      continue;
    }
    results.push({ ...base, label: `${code} — ${c.name}`, status, reasons: issues.map((i) => i.message), data });
  }
  return results;
}

// ===========================================================================
// ÜRÜNLER
// ===========================================================================

export function planProducts(rows: SourceRow[], existing: ExistingState): PlannedRow<ProductData>[] {
  const parsed = rows.map((row) => ({
    row,
    code: text(row.cells["Stok Kodu"]),
    name: text(row.cells["Ürün Adı"]),
    category: parseCategory(row.cells["Kategori"]),
  }));

  // Kategori -> en sık kullanılan kod öneki ("Boya" -> "BOY-"). Dosyanın kendisinden öğrenilir.
  const prefixVotes = new Map<string, Map<string, number>>();
  for (const p of parsed) {
    const parts = p.code ? splitCode(p.code) : null;
    if (!parts || !p.category) continue;
    const votes = prefixVotes.get(p.category) ?? new Map<string, number>();
    votes.set(parts.prefix, (votes.get(parts.prefix) ?? 0) + 1);
    prefixVotes.set(p.category, votes);
  }
  const categoryPrefix = (category: string | null) => {
    const votes = category ? prefixVotes.get(category) : undefined;
    return votes ? [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0] : "URN-";
  };

  // --- Kural 6: kod çakışmasında kodu kim korur? -----------------------------
  const byCode = new Map<string, typeof parsed>();
  for (const p of parsed) if (p.code) byCode.set(p.code, [...(byCode.get(p.code) ?? []), p]);
  const keepsCode = new Set<(typeof parsed)[number]>();
  for (const [code, group] of byCode) {
    const prefix = splitCode(code)?.prefix;
    const keeper = group.find((p) => categoryPrefix(p.category) === prefix) ?? group[0];
    keepsCode.add(keeper);
  }

  const usedCodes = new Set<string>(existing.productCodes);
  for (const p of parsed) if (p.code) usedCodes.add(p.code);
  const barcodeOwner = new Map<string, number>();

  const results: PlannedRow<ProductData>[] = [];
  for (const p of parsed) {
    const cells = p.row.cells;
    const hash = rowHash("Ürünler", cells);
    const base = { sheet: "Ürünler" as const, rowNumber: p.row.rowNumber, hash };
    const issues: Issue[] = [];

    if (!p.name) {
      results.push({ ...base, label: `${p.code ?? "(kodsuz)"} — (ad yok)`, status: "FAILED", reasons: ["Ürün adı boş"], data: null });
      continue;
    }

    // Kod
    let code = p.code;
    if (!code || !keepsCode.has(p)) {
      const reused = existing.productCodeByNameKey.get(fold(p.name)) ?? null;
      const prefix = categoryPrefix(p.category);
      const newCode = reused ?? nextFreeCode(prefix, 4, usedCodes);
      usedCodes.add(newCode);
      const holder = code ? byCode.get(code)?.find((x) => keepsCode.has(x)) : undefined;
      issues.push({
        level: "CORRECTED",
        message: holder
          ? `Stok kodu ${code} satır ${holder.row.rowNumber} (${holder.name}) ile çakışıyor; bu ürüne ${newCode} verildi`
          : reused
            ? `Stok kodu boştu; sistemde aynı adlı ürünün kodu (${newCode}) kullanıldı`
            : `Stok kodu boştu; ${newCode} verildi`,
      });
      code = newCode;
    }
    const label = `${code} — ${p.name}`;

    // Birim ve çevrim (Kural 7)
    const unit = parseUnit(cells["Birim"]);
    if (!unit) {
      results.push({ ...base, label, status: "FAILED", reasons: [`Birim tanınmadı: "${text(cells["Birim"]) ?? ""}"`], data: null });
      continue;
    }
    let baseUnit: UnitCode = unit;
    // Satış birimi her zaman Excel'deki "Birim"dir; çevrim sadece temel birimi
    // veya alış birimini belirler.
    const salesUnit: UnitCode = unit;
    let unitsPerSalesUnit = new Decimal(1);
    let purchaseUnit: UnitCode | null = null;
    let unitsPerPurchaseUnit: Decimal | null = null;

    const conversion = parseConversion(cells["Birim Çevrim"]);
    const conversionText = text(cells["Birim Çevrim"]);
    if (conversion && conversion.from === unit) {
      baseUnit = conversion.to; // "1 torba = 50 kg", Birim torba -> stok kg
      unitsPerSalesUnit = conversion.factor;
    } else if (conversion && conversion.to === unit) {
      purchaseUnit = conversion.from; // "1 ton = 1000 kg", Birim kg -> alış birimi ton
      unitsPerPurchaseUnit = conversion.factor;
    } else if (conversion) {
      issues.push({ level: "WARNING", message: `Çevrim "${conversionText}" birim "${text(cells["Birim"])}" ile uyuşmuyor; yok sayıldı` });
    } else if (unit === "TORBA") {
      const kg = kgFromName(p.name);
      if (kg) {
        baseUnit = "KG";
        unitsPerSalesUnit = kg;
        issues.push({ level: "CORRECTED", message: `Torba ağırlığı ürün adından alındı (1 torba = ${kg.toString()} kg)` });
      } else {
        issues.push({ level: "WARNING", message: "Torba ağırlığı bilinmiyor; kg dönüşümü tanımlanamadı" });
      }
    } else if (conversionText) {
      issues.push({ level: "WARNING", message: `Çevrim okunamadı: "${conversionText}"` });
    }
    // Excel'deki stok/kritik seviye "Birim" cinsinden; temel birime çarpan:
    const toBase = (q: Decimal) => (salesUnit !== baseUnit ? q.mul(unitsPerSalesUnit) : q);

    // KDV
    const vat = parseVat(cells["KDV"]);
    if (vat.issue) issues.push(vat.issue);
    if (!vat.value) {
      results.push({ ...base, label, status: "FAILED", reasons: issues.map((i) => i.message), data: null });
      continue;
    }

    // Fiyatlar (Kural 8)
    const price = (column: string, label: string): Decimal => {
      const r = parseNumber(cells[column]);
      if (!r.ok || !r.value) {
        issues.push({
          level: "WARNING",
          message: r.ok ? `${label} boş; 0 aktarıldı` : `${label} okunamadı ("${text(cells[column])}"); 0 aktarıldı`,
        });
        return new Decimal(0);
      }
      issues.push(...r.issues);
      if (r.vatIncluded) {
        const net = r.value.div(1 + vat.value! / 100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
        issues.push({ level: "CORRECTED", message: `${label} KDV dahil yazılmış; KDV hariçe çevrildi (${money(r.value)} → ${net.toString()})` });
        return net;
      }
      return r.value;
    };
    const costPrice = price("Alış Fiyatı", "Alış fiyatı");
    const listPrice = price("Satış Fiyatı", "Satış fiyatı");
    if (costPrice.gt(0) && listPrice.gt(0) && listPrice.lt(costPrice)) {
      issues.push({ level: "WARNING", message: `Satış fiyatı (${money(listPrice)}) alış fiyatının (${money(costPrice)}) altında` });
    }

    // Açılış stokları
    const merkez = parseStockQuantity(cells["Merkez Depo"], "Merkez depo");
    const osb = parseStockQuantity(cells["OSB Depo"], "OSB depo");
    for (const r of [merkez, osb]) if (r.issue) issues.push(r.issue);
    for (const [name, r] of [["Merkez", merkez], ["OSB", osb]] as const) {
      if (unit === "ADET" && !r.value.isInteger()) {
        issues.push({ level: "WARNING", message: `${name} stoğu adet biriminde kesirli (${r.value.toString()})` });
      }
    }

    const critical = parseNumber(cells["Kritik Stok"]);
    const criticalLevel = critical.ok && critical.value ? critical.value : new Decimal(0);

    // Barkod
    const barcode = parseBarcode(cells["Barkod"]);
    if (barcode.issue) issues.push(barcode.issue);
    if (barcode.value) {
      const owner = barcodeOwner.get(barcode.value);
      if (owner) {
        issues.push({ level: "WARNING", message: `Barkod ${barcode.value} satır ${owner} ile aynı` });
      } else {
        barcodeOwner.set(barcode.value, p.row.rowNumber);
      }
    }

    const data: ProductData = {
      code,
      name: p.name,
      category: p.category,
      barcode: barcode.value,
      vatRate: vat.value,
      baseUnit,
      salesUnit,
      unitsPerSalesUnit: unitsPerSalesUnit.toString(),
      purchaseUnit,
      unitsPerPurchaseUnit: unitsPerPurchaseUnit?.toString() ?? null,
      criticalStockLevel: toBase(criticalLevel).toString(),
      listPrice: listPrice.toString(),
      costPrice: costPrice.toString(),
      openingStock: { MERKEZ: toBase(merkez.value).toString(), OSB: toBase(osb.value).toString() },
    };

    if (existing.importedHashes.has(hash)) {
      results.push({ ...base, label, status: "SKIPPED_DUPLICATE", reasons: ["Önceki aktarımda aynen aktarılmıştı; dokunulmadı"], data: null });
      continue;
    }
    results.push({ ...base, label, status: statusOf(issues), reasons: issues.map((i) => i.message), data });
  }
  return results;
}
