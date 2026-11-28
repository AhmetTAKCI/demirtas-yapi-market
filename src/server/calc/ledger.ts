// CARİ HESAP HESAPLARI (Modül 02) — saf fonksiyonlar, ledger.test.ts ile doğrulanır.
//
// İşaret kuralı (tüm dosyada aynı): bakiye POZİTİF ise cari bize BORÇLUDUR
// (alacağımız var), NEGATİF ise biz cariye borçluyuz. DEBIT bakiyeyi artırır,
// CREDIT azaltır. Tutarlar carinin kendi para birimindedir (EUR cari için EUR).
import Decimal from "decimal.js";
import type { OpenReceivable } from "./aging";

export type LedgerEntry = {
  id: string;
  direction: "DEBIT" | "CREDIT";
  amount: Decimal.Value; // her zaman pozitif
  transactionDate: Date;
  dueDate: Date | null;
  kind: string;
};

const signed = (e: Pick<LedgerEntry, "direction" | "amount">) =>
  new Decimal(e.amount).mul(e.direction === "DEBIT" ? 1 : -1);

// Aynı gün içindeki kayıtlar için kararlı sıralama: önce tarih, sonra id.
function chronological<T extends Pick<LedgerEntry, "transactionDate" | "id">>(entries: T[]): T[] {
  return [...entries].sort(
    (a, b) => a.transactionDate.getTime() - b.transactionDate.getTime() || a.id.localeCompare(b.id),
  );
}

export function balanceOf(entries: Pick<LedgerEntry, "direction" | "amount">[]): Decimal {
  return entries.reduce((sum, e) => sum.plus(signed(e)), new Decimal(0));
}

// ---------------------------------------------------------------------------
// Cari ekstre
// ---------------------------------------------------------------------------

export type StatementLine = LedgerEntry & { debit: Decimal; credit: Decimal; runningBalance: Decimal };

export type Statement = {
  openingBalance: Decimal; // dönem başından önceki hareketlerin toplamı ("devreden")
  lines: StatementLine[];
  totalDebit: Decimal;
  totalCredit: Decimal;
  closingBalance: Decimal;
};

/**
 * Ekstre: [from, to] aralığındaki hareketler, her satırda yürüyen bakiye ile.
 * Aralıktan önceki hareketler tek bir "devreden bakiye"ye toplanır; böylece
 * dönem sonu bakiyesi her zaman carinin gerçek bakiyesine eşit olur.
 */
export function buildStatement(entries: LedgerEntry[], from: Date | null, to: Date | null): Statement {
  let running = new Decimal(0);
  let openingBalance = new Decimal(0);
  const lines: StatementLine[] = [];
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);

  for (const entry of chronological(entries)) {
    if (to && entry.transactionDate > to) continue;
    running = running.plus(signed(entry));
    if (from && entry.transactionDate < from) {
      openingBalance = running;
      continue;
    }
    const amount = new Decimal(entry.amount);
    const debit = entry.direction === "DEBIT" ? amount : new Decimal(0);
    const credit = entry.direction === "CREDIT" ? amount : new Decimal(0);
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    lines.push({ ...entry, debit, credit, runningBalance: running });
  }

  return { openingBalance, lines, totalDebit, totalCredit, closingBalance: running };
}

// ---------------------------------------------------------------------------
// Yaşlandırma için açık kalemler (FIFO)
// ---------------------------------------------------------------------------

/**
 * Hangi borç kalemleri hâlâ ödenmemiş? Ticari teamüle uygun olarak her
 * tahsilat (CREDIT) EN ESKİ VADELİ açık borcu kapatır (FIFO). Geriye kalan
 * borç kalemleri, kendi vade tarihleriyle yaşlandırma dilimlerine girer.
 *
 * Örnek: 1 Ocak'ta 1000, 1 Şubat'ta 500 borç, 1 Mart'ta 1200 tahsilat →
 * Ocak borcu tamamen, Şubat borcunun 200'ü kapanır; açık kalan: Şubat'tan 300.
 * Tahsilatlar borçlardan fazlaysa açık alacak yoktur (cari alacaklıdır).
 */
export function openReceivables(entries: LedgerEntry[]): Array<OpenReceivable & { openAmount: Decimal }> {
  const debits = chronological(entries.filter((e) => e.direction === "DEBIT"))
    .map((e) => ({ dueDate: e.dueDate ?? e.transactionDate, remaining: new Decimal(e.amount) }))
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  let credits = entries
    .filter((e) => e.direction === "CREDIT")
    .reduce((sum, e) => sum.plus(e.amount), new Decimal(0));

  for (const debit of debits) {
    if (credits.lte(0)) break;
    const applied = Decimal.min(credits, debit.remaining);
    debit.remaining = debit.remaining.minus(applied);
    credits = credits.minus(applied);
  }

  return debits
    .filter((d) => d.remaining.gt(0))
    .map((d) => ({ dueDate: d.dueDate, openAmount: d.remaining }));
}

/** Vadesi `asOf` gününden önce geçmiş açık alacakların toplamı. */
export function overdueAmount(open: OpenReceivable[], asOf: Date): Decimal {
  return open
    .filter((o) => o.dueDate < asOf)
    .reduce((sum, o) => sum.plus(o.openAmount), new Decimal(0));
}

// ---------------------------------------------------------------------------
// Risk limiti
// ---------------------------------------------------------------------------

export type RiskStatus = {
  limit: Decimal | null; // null = limit tanımsız
  exposure: Decimal; // bakiye (yalnız borç kısmı) + açık siparişler
  available: Decimal | null;
  usagePercent: number | null;
  exceeded: boolean;
};

/**
 * Riske giren tutar = carinin bize borcu + henüz faturalanmamış onaylı
 * siparişleri. Cari alacaklıysa (bakiye eksi) borcu 0 sayılır: avansı risk
 * hesabında "kullanılabilir limit artışı" olarak saymıyoruz (temkinli tercih).
 */
export function riskStatus(input: {
  balance: Decimal.Value;
  limit: Decimal.Value | null;
  openOrdersTotal?: Decimal.Value;
}): RiskStatus {
  const debt = Decimal.max(new Decimal(input.balance), 0);
  const exposure = debt.plus(input.openOrdersTotal ?? 0);
  if (input.limit === null) {
    return { limit: null, exposure, available: null, usagePercent: null, exceeded: false };
  }
  const limit = new Decimal(input.limit);
  const usagePercent = limit.gt(0)
    ? exposure.div(limit).mul(100).toDecimalPlaces(0).toNumber()
    : exposure.gt(0) ? Infinity : 0;
  return {
    limit,
    exposure,
    available: limit.minus(exposure),
    usagePercent,
    exceeded: exposure.gt(limit),
  };
}

/**
 * Modül 04'te sipariş kaydedilirken çağrılır: bu sipariş eklendiğinde limit
 * aşılıyor mu? Aşılıyorsa sipariş patron onayına düşer (brif).
 * Limit tanımsızsa (null) kontrol yapılmaz.
 */
export function orderNeedsRiskApproval(input: {
  balance: Decimal.Value;
  limit: Decimal.Value | null;
  openOrdersTotal: Decimal.Value;
  newOrderTotal: Decimal.Value;
}): boolean {
  if (input.limit === null) return false;
  const after = riskStatus({
    balance: input.balance,
    limit: input.limit,
    openOrdersTotal: new Decimal(input.openOrdersTotal).plus(input.newOrderTotal),
  });
  return after.exceeded;
}

// ---------------------------------------------------------------------------
// Dövizli cari: kur farkı (değerleme)
// ---------------------------------------------------------------------------

export type FxRevaluation = {
  balance: Decimal; // döviz cinsinden
  bookedTry: Decimal; // her hareketin KENDİ tarihindeki kurla TL karşılığı toplamı
  currentTry: Decimal; // bakiyenin bugünkü kurla TL karşılığı
  difference: Decimal; // currentTry − bookedTry
};

/**
 * Brif: "Tedarikçilerimizden biriyle Euro üzerinden çalışıyoruz; kur farkını
 * elle hesaplıyoruz." Kur farkı = bakiyenin bugünkü kurla TL değeri −
 * hareketlerin kaydedildikleri günkü kurlarla TL değeri.
 *
 * İşaret: difference > 0 ise TL karşılığı büyümüştür. Cari bize borçluysa
 * (bakiye +) bu lehimize kur farkı geliridir; biz borçluysak (bakiye −)
 * TL borcumuz azalmış demektir. Bu yorum ekranda yapılır (bkz. kurFarkiYorumu).
 */
export function fxRevaluation(
  entries: Array<Pick<LedgerEntry, "direction" | "amount"> & { rate: Decimal.Value }>,
  currentRate: Decimal.Value,
): FxRevaluation {
  const balance = balanceOf(entries);
  const bookedTry = entries.reduce((sum, e) => sum.plus(signed(e).mul(e.rate)), new Decimal(0));
  const currentTry = balance.mul(currentRate);
  return {
    balance,
    bookedTry: bookedTry.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    currentTry: currentTry.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    difference: currentTry.minus(bookedTry).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
  };
}

/** Kur farkının işletme açısından anlamı (gelir mi gider mi). */
export function fxDifferenceMeaning(fx: FxRevaluation): "GELIR" | "GIDER" | "YOK" {
  if (fx.difference.isZero()) return "YOK";
  // TL karşılığı artan bir ALACAK (bakiye +) gelirdir; TL karşılığı artan
  // bir BORÇ (bakiye −, difference −) giderdir. İkisi de difference > 0
  // olduğunda bizim lehimize: alacak büyüdü ya da borç (eksi) küçüldü.
  return fx.difference.gt(0) ? "GELIR" : "GIDER";
}
