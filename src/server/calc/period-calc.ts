// Dönem karşılaştırma tarihleri (Modül 09). Takvim günleri UTC gece yarısıdır.
import Decimal from "decimal.js";
import { addDays } from "./order-calc";

export type Period = { from: Date; to: Date };

/**
 * "Geçen haftaya göre" adil olsun diye içinde bulunulan dönem, önceki dönemin AYNI
 * gün sayısıyla karşılaştırılır (salı günü: pzt-sal ile geçen pzt-sal). Önceki
 * dönemin tamamı ayrıca verilir. Hafta pazartesi başlar.
 */
export function comparisonPeriods(today: Date, kind: "hafta" | "ay"): { current: Period; previousSame: Period; previousFull: Period } {
  if (kind === "hafta") {
    const from = addDays(today, -((today.getUTCDay() + 6) % 7));
    const prev = addDays(from, -7);
    return { current: { from, to: today }, previousSame: { from: prev, to: addDays(today, -7) }, previousFull: { from: prev, to: addDays(from, -1) } };
  }
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const from = new Date(Date.UTC(y, m, 1));
  const prev = new Date(Date.UTC(y, m - 1, 1));
  const prevEnd = addDays(from, -1);
  // 31 Mart'ta şubatın 31'i yoktur: önceki ayın son gününü aşma.
  const day = Math.min(today.getUTCDate(), prevEnd.getUTCDate());
  return { current: { from, to: today }, previousSame: { from: prev, to: new Date(Date.UTC(y, m - 1, day)) }, previousFull: { from: prev, to: prevEnd } };
}

/** Yüzde değişim; önceki dönem 0 ise oran tanımsızdır (null), "%100 arttı" denmez. */
export function changePercent(current: Decimal, previous: Decimal): string | null {
  if (previous.isZero()) return null;
  return current.minus(previous).div(previous.abs()).times(100).toFixed(1);
}
