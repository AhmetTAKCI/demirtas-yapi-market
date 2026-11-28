// YAŞLANDIRMA RAPORU (Modül 02) — açık alacakları 0-30/31-60/61-90/90+ gün
// dilimlerine ayırır. Brif bu dilimleri birebir bu şekilde istiyor.
//
// Varsayım (README'de de belirtilir): "kaç gün gecikti" hesaplanırken
// referans tarih olarak faturanın/kaydın `dueDate` (vade tarihi) alanı
// kullanılır. Vadesi henüz gelmemiş (negatif gecikme) kayıtlar "0-30"
// dilimine (henüz yaşlanmamış, güncel) dahil edilir; brif bu durumu
// açıkça tarif etmediği için en az yanıltıcı varsayım budur.
import Decimal from "decimal.js";

export type AgingBucketKey = "0-30" | "31-60" | "61-90" | "90+";

export const AGING_BUCKET_KEYS: AgingBucketKey[] = ["0-30", "31-60", "61-90", "90+"];

export type OpenReceivable = {
  /** Yaşlandırmanın temel aldığı tarih (vade tarihi ya da fatura tarihi). */
  dueDate: Date;
  /** Tahsil edilmemiş kalan bakiye (pozitif). */
  openAmount: Decimal.Value;
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function daysOverdue(dueDate: Date, asOf: Date): number {
  const diff = Math.floor((asOf.getTime() - dueDate.getTime()) / MS_PER_DAY);
  return Math.max(diff, 0);
}

export function classifyAgingBucket(daysLate: number): AgingBucketKey {
  if (daysLate <= 30) return "0-30";
  if (daysLate <= 60) return "31-60";
  if (daysLate <= 90) return "61-90";
  return "90+";
}

export type AgingReport = Record<AgingBucketKey, Decimal>;

export function buildAgingReport(
  receivables: OpenReceivable[],
  asOf: Date = new Date(),
): AgingReport {
  const report: AgingReport = {
    "0-30": new Decimal(0),
    "31-60": new Decimal(0),
    "61-90": new Decimal(0),
    "90+": new Decimal(0),
  };

  for (const receivable of receivables) {
    if (new Decimal(receivable.openAmount).isNegative()) {
      throw new Error("Açık bakiye negatif olamaz.");
    }
    const bucket = classifyAgingBucket(daysOverdue(receivable.dueDate, asOf));
    report[bucket] = report[bucket].plus(receivable.openAmount);
  }

  return report;
}
