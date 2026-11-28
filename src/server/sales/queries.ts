// Satış ekranlarının okuma sorguları. Satışçının yalnızca kendi siparişlerini
// görmesi kuralı burada, sorgunun kendisinde uygulanır.
import "server-only";
import Decimal from "decimal.js";
import { db } from "@/lib/db";
import type { SessionPayload } from "@/lib/auth/session";
import type { OrderStatus, Prisma } from "@/generated/prisma/client";
import { draftInvoice } from "@/server/calc/order-calc";
import { balanceOf, riskStatus } from "@/server/calc/ledger";
import { openOrdersTotals } from "@/server/cari/cari-service";
import { getBalance } from "@/server/stock/stock-service";
import { assertCanSeeOrder } from "./shared";

type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

export function orderTotal(order: Pick<OrderWithItems, "items" | "generalDiscountPercent">) {
  return draftInvoice(
    order.items.map((i) => ({
      orderItemId: i.id,
      productId: i.productId,
      quantity: i.quantity.toString(),
      unitPrice: i.unitPrice.toString(),
      lineDiscountPercent: i.lineDiscountPercent.toString(),
      vatRate: i.vatRate,
    })),
    order.generalDiscountPercent.toString(),
  ).totals;
}

export async function listOrders(session: SessionPayload, status?: OrderStatus) {
  const orders = await db.order.findMany({
    where: {
      ...(session.role === "SATISCI" ? { salespersonId: session.userId } : {}),
      ...(status ? { status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      items: true,
      party: { select: { code: true, name: true } },
      salesperson: { select: { fullName: true } },
      dispatchNotes: { select: { invoice: { select: { id: true } } } },
    },
  });
  return orders.map((o) => {
    const ordered = o.items.reduce((s, i) => s.plus(i.quantity.toString()), new Decimal(0));
    const shipped = o.items.reduce((s, i) => s.plus(i.shippedQuantity.toString()), new Decimal(0));
    return {
      ...o,
      total: orderTotal(o).grandTotal,
      shippedPercent: ordered.gt(0) ? shipped.div(ordered).mul(100).toDecimalPlaces(0).toNumber() : 0,
      // Listede "Faturala" düğmesinin görünüp görünmeyeceğini belirler.
      uninvoicedDispatches: o.dispatchNotes.filter((d) => !d.invoice).length,
    };
  });
}

export async function getOrderDetail(orderId: string, session: SessionPayload) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      party: true,
      salesperson: { select: { fullName: true } },
      createdBy: { select: { fullName: true } },
      items: { include: { product: true }, orderBy: { id: "asc" } },
      riskApproval: { include: { decidedBy: { select: { fullName: true } } } },
      dispatchNotes: {
        orderBy: { dispatchedAt: "asc" },
        include: {
          warehouse: { select: { name: true } },
          createdBy: { select: { fullName: true } },
          items: { include: { product: { select: { name: true, salesUnit: true } } } },
          invoice: { select: { id: true, number: true, grandTotal: true } },
        },
      },
    },
  });
  if (!order) return null;
  assertCanSeeOrder(order, session);

  // Sevk formu için: bekleyen her ürünün depolardaki stoğu (satış birimine çevrilmiş).
  const warehouses = await db.warehouse.findMany({ where: { isActive: true }, orderBy: { code: "asc" } });
  const stockByItem: Record<string, Record<string, string>> = {};
  for (const item of order.items) {
    if (item.shippedQuantity.gte(item.quantity)) continue;
    stockByItem[item.id] = {};
    for (const w of warehouses) {
      const base = await getBalance(db, item.productId, w.id);
      stockByItem[item.id][w.id] = base.div(item.product.unitsPerSalesUnit.toString()).toDecimalPlaces(3).toString();
    }
  }

  return { order, totals: orderTotal(order), warehouses, stockByItem };
}

/**
 * Sevkiyat formunun ihtiyaç duyduğu veri: bekleyen satırlar ve depo stokları.
 * Hem sipariş detay ekranı hem de listedeki "Sevk et" penceresi bunu kullanır.
 */
export async function getDispatchInfo(orderId: string, session: SessionPayload) {
  const detail = await getOrderDetail(orderId, session);
  if (!detail) return null;
  const { order, warehouses, stockByItem } = detail;
  return {
    orderNumber: order.number,
    partyName: order.party.name,
    status: order.status,
    pendingItems: order.items
      .filter((i) => i.shippedQuantity.lt(i.quantity))
      .map((i) => ({
        id: i.id,
        name: i.product.name,
        salesUnit: i.product.salesUnit,
        remaining: new Decimal(i.quantity.toString()).minus(i.shippedQuantity.toString()).toString(),
      })),
    warehouses: warehouses.map((w) => ({ id: w.id, name: w.name })),
    stockByItem,
  };
}

/**
 * Listedeki "Faturala" penceresi için: siparişin faturalanmamış irsaliyeleri ve
 * her birinden kesilecek faturanın tutarı. Tutar, fatura kesilirken kullanılan
 * hesapla (draftInvoice) aynı yoldan hesaplanır; pencerede görülen tutar ile
 * kesilen fatura birebir aynıdır.
 */
export async function getInvoiceInfo(orderId: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      party: { select: { name: true } },
      dispatchNotes: {
        where: { invoice: null },
        orderBy: { dispatchedAt: "asc" },
        include: {
          warehouse: { select: { name: true } },
          items: { include: { orderItem: true, product: { select: { name: true, salesUnit: true } } } },
        },
      },
    },
  });
  if (!order) return null;
  return {
    orderNumber: order.number,
    partyId: order.partyId,
    partyName: order.party.name,
    dispatches: order.dispatchNotes.map((d) => ({
      id: d.id,
      number: d.number,
      dispatchDate: d.dispatchDate.toISOString(),
      warehouse: d.warehouse.name,
      items: d.items.map((i) => ({ name: i.product.name, quantity: i.quantity.toString(), salesUnit: i.product.salesUnit })),
      total: draftInvoice(
        d.items.map((i) => ({
          orderItemId: i.orderItemId,
          productId: i.productId,
          quantity: i.quantity.toString(),
          unitPrice: i.orderItem.unitPrice.toString(),
          lineDiscountPercent: i.orderItem.lineDiscountPercent.toString(),
          vatRate: i.orderItem.vatRate,
        })),
        order.generalDiscountPercent.toString(),
      ).totals.grandTotal.toString(),
    })),
  };
}

/** Sipariş formu için müşteri listesi: bakiye, limit ve bloke bilgisiyle. */
export async function customerOptions(session: SessionPayload) {
  const [parties, transactions, openOrders] = await Promise.all([
    db.party.findMany({
      where: { isActive: true, type: { in: ["CUSTOMER", "BOTH"] }, currency: "TRY" },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true, riskLimit: true, isOrderBlocked: true, note: true, salespersonId: true },
    }),
    db.partyTransaction.findMany({ select: { partyId: true, direction: true, amount: true } }),
    openOrdersTotals(),
  ]);
  const byParty = new Map<string, typeof transactions>();
  for (const t of transactions) byParty.set(t.partyId, [...(byParty.get(t.partyId) ?? []), t]);

  const options = parties.map((p) => {
    const balance = balanceOf((byParty.get(p.id) ?? []).map((t) => ({ direction: t.direction, amount: t.amount.toString() })));
    const risk = riskStatus({ balance, limit: p.riskLimit?.toString() ?? null, openOrdersTotal: openOrders.get(p.id) ?? 0 });
    return {
      id: p.id,
      label: `${p.code} — ${p.name}`,
      mine: p.salespersonId === session.userId,
      balance: balance.toString(),
      limit: risk.limit?.toString() ?? null,
      exposure: risk.exposure.toString(),
      blocked: p.isOrderBlocked,
      note: p.note,
    };
  });
  // Satışçı kendi müşterilerini listenin başında görür.
  return options.sort((a, b) => Number(b.mine) - Number(a.mine));
}

export async function productOptions() {
  const products = await db.product.findMany({
    where: { isActive: true },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, salesUnit: true, listPrice: true, vatRate: true },
  });
  return products.map((p) => ({ ...p, listPrice: p.listPrice.toString() }));
}

export async function listInvoices() {
  return db.invoice.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      party: { select: { id: true, code: true, name: true } },
      payments: { select: { amount: true } },
    },
  });
}

export async function getInvoiceDetail(invoiceId: string) {
  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      party: true,
      createdBy: { select: { fullName: true } },
      lines: { include: { product: { select: { code: true, name: true, salesUnit: true } } }, orderBy: { id: "asc" } },
      dispatchNote: { select: { number: true, order: { select: { id: true, number: true } } } },
      payments: { include: { check: true }, orderBy: { paidAt: "asc" } },
    },
  });
  if (!invoice) return null;

  // KDV dökümü: aynı faturada farklı oranlar (brif) — her oran için matrah ve KDV.
  const byRate = new Map<number, { base: Decimal; vat: Decimal }>();
  for (const l of invoice.lines) {
    const row = byRate.get(l.vatRate) ?? { base: new Decimal(0), vat: new Decimal(0) };
    row.base = row.base.plus(l.lineNetAmount.toString());
    row.vat = row.vat.plus(l.lineVatAmount.toString());
    byRate.set(l.vatRate, row);
  }
  const vatBreakdown = [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, v]) => ({ rate, ...v }));
  return { invoice, vatBreakdown };
}

export async function listChecks() {
  return db.check.findMany({
    orderBy: [{ status: "asc" }, { dueDate: "asc" }],
    include: { payment: { include: { party: { select: { id: true, code: true, name: true } } } } },
  });
}
