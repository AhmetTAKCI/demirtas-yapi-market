// PATRON PANELİ veri toplama (Modül 07). Brif: "Patron her akşam günün
// durumunu tek ekranda görmek istiyor: ne sattık, ne tahsil ettik, önümüzdeki
// ay kasaya ne girecek." Hesap kuralları src/server/calc/dashboard-calc.ts'tedir.
import "server-only";
import Decimal from "decimal.js";
import { db } from "@/lib/db";
import { addDays } from "@/server/calc/order-calc";
import { cashForecast, productProfitability, type ExpectedInflow } from "@/server/calc/dashboard-calc";
import { openReceivables } from "@/server/calc/ledger";
import { getAgingReport, loadLedgers } from "@/server/cari/cari-service";
import { getStockOverview } from "@/server/stock/stock-service";

// Türkiye 2016'dan beri yaz saati uygulamıyor: sabit UTC+3. Bir İstanbul
// takvim gününün gerçek zaman aralığı = [gün 00:00 TSİ, ertesi gün 00:00 TSİ).
const TR_OFFSET_MS = 3 * 60 * 60 * 1000;
function istanbulDayRange(day: Date) {
  const start = new Date(day.getTime() - TR_OFFSET_MS);
  return { gte: start, lt: new Date(start.getTime() + 86_400_000) };
}

const sum = (values: Array<{ toString(): string }>) =>
  values.reduce<Decimal>((s, v) => s.plus(v.toString()), new Decimal(0));

// ---------------------------------------------------------------------------
// Bugün
// ---------------------------------------------------------------------------

export async function getTodaySummary(today: Date) {
  const [invoices, payments, ordersToday, pendingApprovals, pendingChecks] = await Promise.all([
    db.invoice.findMany({ where: { invoiceDate: today }, select: { grandTotal: true, totalVat: true } }),
    db.payment.findMany({ where: { paidAt: today }, select: { method: true, amount: true } }),
    db.order.count({ where: { createdAt: istanbulDayRange(today), status: { not: "CANCELLED" } } }),
    db.order.count({ where: { status: "PENDING_RISK_APPROVAL" } }),
    db.check.count({ where: { status: "PENDING", dueDate: { lt: addDays(today, 7) } } }),
  ]);

  const byMethod: Record<string, Decimal> = {};
  for (const p of payments) byMethod[p.method] = (byMethod[p.method] ?? new Decimal(0)).plus(p.amount.toString());

  const salesGross = sum(invoices.map((i) => i.grandTotal));
  const salesVat = sum(invoices.map((i) => i.totalVat));
  return {
    invoiceCount: invoices.length,
    salesGross, // KDV dahil
    salesNet: salesGross.minus(salesVat), // KDV hariç
    collections: sum(payments.map((p) => p.amount)),
    collectionsByMethod: byMethod,
    ordersToday,
    pendingApprovals,
    checksDueThisWeek: pendingChecks,
  };
}

/** Son N günün günlük satış (KDV dahil) ve tahsilat toplamları — trend grafiği için. */
export async function getDailyTrend(today: Date, days = 14) {
  const from = addDays(today, -(days - 1));
  const [invoices, payments] = await Promise.all([
    db.invoice.findMany({ where: { invoiceDate: { gte: from, lte: today } }, select: { invoiceDate: true, grandTotal: true } }),
    db.payment.findMany({ where: { paidAt: { gte: from, lte: today } }, select: { paidAt: true, amount: true } }),
  ]);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    const t = date.getTime();
    return {
      date,
      sales: sum(invoices.filter((x) => x.invoiceDate.getTime() === t).map((x) => x.grandTotal)),
      collections: sum(payments.filter((x) => x.paidAt.getTime() === t).map((x) => x.amount)),
    };
  });
}

// ---------------------------------------------------------------------------
// Nakit akışı tahmini
// ---------------------------------------------------------------------------

export async function getCashForecast(today: Date) {
  const [customers, checks] = await Promise.all([
    db.party.findMany({ where: { type: { in: ["CUSTOMER", "BOTH"] }, currency: "TRY" }, select: { id: true } }),
    db.check.findMany({ where: { status: "PENDING" }, select: { dueDate: true, payment: { select: { amount: true } } } }),
  ]);
  const ledgers = await loadLedgers(customers.map((c) => c.id));

  const items: ExpectedInflow[] = [];
  // Açık alacaklar: tahsilatlar FIFO ile düşüldükten sonra kalan, vadesi olan kalemler.
  for (const entries of ledgers.values()) {
    for (const open of openReceivables(entries)) {
      items.push({ dueDate: open.dueDate, amount: open.openAmount, source: "RECEIVABLE" });
    }
  }
  // Portföydeki çekler: para, çekin vadesinde gelir.
  for (const c of checks) items.push({ dueDate: c.dueDate, amount: c.payment.amount.toString(), source: "CHECK" });

  return cashForecast(items, today);
}

// ---------------------------------------------------------------------------
// Ürün kârlılığı
// ---------------------------------------------------------------------------

export async function getProductProfitability(from: Date, to: Date) {
  const lines = await db.invoiceLine.findMany({
    where: { invoice: { invoiceDate: { gte: from, lte: to } } },
    select: {
      quantity: true,
      lineNetAmount: true,
      product: { select: { id: true, code: true, name: true, salesUnit: true, costPrice: true } },
    },
  });
  return productProfitability(
    lines.map((l) => ({
      productId: l.product.id,
      code: l.product.code,
      name: l.product.name,
      salesUnit: l.product.salesUnit,
      quantity: l.quantity.toString(),
      netAmount: l.lineNetAmount.toString(),
      unitCost: l.product.costPrice.toString(),
    })),
  );
}

// ---------------------------------------------------------------------------
// Diğer uyarılar
// ---------------------------------------------------------------------------

export async function getOverdueSummary(today: Date) {
  const aging = await getAgingReport(today);
  const top = [...aging.rows].sort((a, b) => b.overdue.comparedTo(a.overdue)).filter((r) => r.overdue.gt(0)).slice(0, 8);
  return { totals: aging.totals, overdueTotal: aging.overdueTotal, customerCount: aging.rows.filter((r) => r.overdue.gt(0)).length, top };
}

export async function getCriticalStockCount() {
  const overview = await getStockOverview();
  return overview.filter((r) => r.isCritical).length;
}
