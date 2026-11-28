// PATRON PANELİ hesapları (Modül 07) — saf fonksiyonlar, dashboard-calc.test.ts ile doğrulanır.
import Decimal from "decimal.js";
import { addDays } from "./order-calc";

// ---------------------------------------------------------------------------
// 30 günlük nakit akışı tahmini
// ---------------------------------------------------------------------------

export type ExpectedInflow = {
  dueDate: Date; // takvim günü (UTC gece yarısı)
  amount: Decimal.Value;
  source: "CHECK" | "RECEIVABLE"; // portföydeki çek | açık alacak (fatura vadesi)
};

export type CashForecast = {
  days: Array<{ date: Date; check: Decimal; receivable: Decimal }>;
  weeks: Array<{ start: Date; end: Date; check: Decimal; receivable: Decimal }>;
  totalCheck: Decimal;
  totalReceivable: Decimal;
  // Vadesi BUGÜNDEN ÖNCE geçmiş ama hâlâ tahsil edilmemiş tutarlar. Tahmine
  // KATILMAZ: ne zaman (ve gelip gelmeyeceği) belli değil; "önümüzdeki 30 gün
  // kasaya girecek" diye göstermek patronu yanıltır. Ayrı satırda gösterilir.
  overdueCheck: Decimal;
  overdueReceivable: Decimal;
};

/**
 * Brif: "Önümüzdeki 30 günün nakit akışı tahmini: çek vadeleri ve açık
 * faturalardan hesaplanmalı." Kapsam: bugünden 30 gün SONRASINA KADAR, iki
 * uç dahil: [bugün, bugün+30]. (İlk sürüm [bugün, bugün+29] alıyordu; bugün
 * 30 gün vadeyle kesilen fatura tam dışarıda kalıyordu — patronun "önümüzdeki
 * ay" beklentisine aykırı.)
 *
 * Çifte sayım yoktur: müşteri çek verdiğinde cari zaten alacaklanır, yani o
 * tutar artık "açık alacak" değildir; para çekin vadesinde CHECK olarak gelir.
 */
export function cashForecast(items: ExpectedInflow[], today: Date, horizonDays = 30): CashForecast {
  const zero = () => new Decimal(0);
  const days = Array.from({ length: horizonDays + 1 }, (_, i) => ({ date: addDays(today, i), check: zero(), receivable: zero() }));
  const end = addDays(today, horizonDays + 1); // hariç (bugün+30 dahil)
  let overdueCheck = zero();
  let overdueReceivable = zero();

  for (const item of items) {
    const amount = new Decimal(item.amount);
    if (amount.lte(0)) continue;
    if (item.dueDate < today) {
      if (item.source === "CHECK") overdueCheck = overdueCheck.plus(amount);
      else overdueReceivable = overdueReceivable.plus(amount);
      continue;
    }
    if (item.dueDate >= end) continue;
    const index = Math.round((item.dueDate.getTime() - today.getTime()) / 86_400_000);
    const day = days[index];
    if (item.source === "CHECK") day.check = day.check.plus(amount);
    else day.receivable = day.receivable.plus(amount);
  }

  // Haftalık özet (grafik için): 7'şer günlük dilimler, son dilim kısa olabilir.
  const weeks: CashForecast["weeks"] = [];
  for (let i = 0; i < days.length; i += 7) {
    const slice = days.slice(i, i + 7);
    weeks.push({
      start: slice[0].date,
      end: slice[slice.length - 1].date,
      check: slice.reduce((s, d) => s.plus(d.check), zero()),
      receivable: slice.reduce((s, d) => s.plus(d.receivable), zero()),
    });
  }

  return {
    days,
    weeks,
    totalCheck: days.reduce((s, d) => s.plus(d.check), zero()),
    totalReceivable: days.reduce((s, d) => s.plus(d.receivable), zero()),
    overdueCheck,
    overdueReceivable,
  };
}

// ---------------------------------------------------------------------------
// Ürün bazında kârlılık
// ---------------------------------------------------------------------------

export type SoldLine = {
  productId: string;
  code: string;
  name: string;
  salesUnit: string;
  quantity: Decimal.Value; // satış birimi cinsinden (faturadaki miktar)
  netAmount: Decimal.Value; // KDV hariç, tüm iskontolar düşülmüş satır tutarı
  unitCost: Decimal.Value; // satış birimi başına maliyet (ürün kartındaki alış maliyeti)
};

export type ProductProfit = {
  productId: string;
  code: string;
  name: string;
  salesUnit: string;
  quantity: Decimal;
  revenue: Decimal; // KDV hariç net satış
  cost: Decimal;
  profit: Decimal;
  marginPercent: number | null; // kâr / ciro; ciro 0 ise null
};

/**
 * Brüt kâr = net satış (KDV hariç, iskontolar düşülmüş) − satılan miktar × birim maliyet.
 * KDV kâr değildir (devlete ödenir), bu yüzden ciroya katılmaz.
 *
 * Varsayım: birim maliyet ürün kartındaki GÜNCEL alış maliyetidir. Ortalama
 * maliyet / FIFO maliyet takibi alış faturaları gerektirir (kapsam dışı, README).
 */
export function productProfitability(lines: SoldLine[]): ProductProfit[] {
  const byProduct = new Map<string, ProductProfit>();
  for (const line of lines) {
    const quantity = new Decimal(line.quantity);
    const revenue = new Decimal(line.netAmount);
    const cost = quantity.mul(line.unitCost);
    const row = byProduct.get(line.productId) ?? {
      productId: line.productId,
      code: line.code,
      name: line.name,
      salesUnit: line.salesUnit,
      quantity: new Decimal(0),
      revenue: new Decimal(0),
      cost: new Decimal(0),
      profit: new Decimal(0),
      marginPercent: null,
    };
    row.quantity = row.quantity.plus(quantity);
    row.revenue = row.revenue.plus(revenue);
    row.cost = row.cost.plus(cost);
    byProduct.set(line.productId, row);
  }
  return [...byProduct.values()]
    .map((row) => {
      const cost = row.cost.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const profit = row.revenue.minus(cost);
      return {
        ...row,
        cost,
        profit,
        marginPercent: row.revenue.gt(0) ? profit.div(row.revenue).mul(100).toDecimalPlaces(1).toNumber() : null,
      };
    })
    .sort((a, b) => b.profit.comparedTo(a.profit));
}
