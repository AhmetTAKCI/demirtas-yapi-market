// CARİ HESAP SERVİSİ (Modül 02) — veritabanı okuma/yazma. Hesap kuralları
// src/server/calc/ledger.ts ve aging.ts'tedir; bu dosya veriyi toplayıp onlara verir.
//
// Ölçek notu: ~300 cari ve birkaç bin hareket için hareketleri belleğe alıp
// hesaplamak hem basit hem hızlıdır. On binlerce harekete çıkıldığında bakiye
// ve yaşlandırma SQL tarafına (GROUP BY / pencere fonksiyonları) taşınmalı.
import "server-only";
import Decimal from "decimal.js";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import type { PartyType, Prisma } from "@/generated/prisma/client";
import { buildAgingReport, AGING_BUCKET_KEYS, type AgingReport } from "@/server/calc/aging";
import { uninvoicedAmount } from "@/server/calc/order-calc";
import {
  balanceOf,
  buildStatement,
  fxDifferenceMeaning,
  fxRevaluation,
  openReceivables,
  overdueAmount,
  riskStatus,
  type LedgerEntry,
  type RiskStatus,
} from "@/server/calc/ledger";
import { fold } from "@/server/import/parsers";
import { getEurRate, istanbulToday } from "@/server/fx/tcmb";

// ---------------------------------------------------------------------------
// Ortak yükleyiciler
// ---------------------------------------------------------------------------

function toLedgerEntry(t: {
  id: string;
  direction: "DEBIT" | "CREDIT";
  amount: Prisma.Decimal;
  transactionDate: Date;
  dueDate: Date | null;
  kind: string;
}): LedgerEntry {
  return { ...t, amount: t.amount.toString() };
}

export async function loadLedgers(partyIds?: string[]): Promise<Map<string, LedgerEntry[]>> {
  const transactions = await db.partyTransaction.findMany({
    where: partyIds ? { partyId: { in: partyIds } } : undefined,
    select: { id: true, partyId: true, direction: true, amount: true, transactionDate: true, dueDate: true, kind: true },
  });
  const ledgers = new Map<string, LedgerEntry[]>();
  for (const t of transactions) {
    const list = ledgers.get(t.partyId) ?? [];
    list.push(toLedgerEntry(t));
    ledgers.set(t.partyId, list);
  }
  return ledgers;
}

/**
 * Henüz faturalanmamış açık siparişlerin KDV dahil toplamı (risk hesabına girer).
 * Kalan miktar = sipariş − FATURALANAN (sevk edilen değil: cari ancak faturada borçlanır,
 * irsaliye ile fatura arasındaki mal hesaptan düşerse risk limiti delinir).
 */
export async function openOrdersTotals(
  partyIds?: string[],
  // Sipariş kaydı sırasında risk kontrolü aynı veritabanı işleminin (tx) içinde
  // yapılmalı; bu yüzden istemci dışarıdan verilebilir.
  client: Pick<Prisma.TransactionClient, "orderItem"> = db,
): Promise<Map<string, Decimal>> {
  const items = await client.orderItem.findMany({
    where: {
      order: {
        // FULLY_SHIPPED da dahil: sevk edilmiş ama faturası kesilmemiş mal hâlâ risktir.
        OR: [
          { status: { in: ["PENDING_RISK_APPROVAL", "APPROVED", "PARTIALLY_SHIPPED"] } },
          { status: "FULLY_SHIPPED", dispatchNotes: { some: { invoice: null } } },
        ],
        ...(partyIds ? { partyId: { in: partyIds } } : {}),
      },
    },
    select: {
      quantity: true,
      unitPrice: true,
      lineDiscountPercent: true,
      vatRate: true,
      invoiceLines: { select: { quantity: true } },
      order: { select: { partyId: true, generalDiscountPercent: true } },
    },
  });
  const totals = new Map<string, Decimal>();
  for (const item of items) {
    const amount = uninvoicedAmount({
      quantity: item.quantity.toString(),
      invoicedQuantity: item.invoiceLines.reduce((s, l) => s.plus(l.quantity.toString()), new Decimal(0)),
      unitPrice: item.unitPrice.toString(),
      lineDiscountPercent: item.lineDiscountPercent.toString(),
      vatRate: item.vatRate,
      generalDiscountPercent: item.order.generalDiscountPercent.toString(),
    });
    const partyId = item.order.partyId;
    totals.set(partyId, (totals.get(partyId) ?? new Decimal(0)).plus(amount));
  }
  return totals;
}

// ---------------------------------------------------------------------------
// Cari listesi
// ---------------------------------------------------------------------------

export type PartyListFilters = {
  q?: string;
  type?: "CUSTOMER" | "SUPPLIER";
  status?: "overdue" | "over-limit" | "blocked" | "inactive";
  salespersonId?: string;
  sort?: "code" | "name" | "balance-desc" | "overdue-desc";
  page?: number;
};

export type PartyListRow = {
  id: string;
  code: string;
  name: string;
  type: PartyType;
  currency: string;
  city: string | null;
  taxId: string | null;
  salespersonId: string | null;
  salesperson: string | null;
  balance: Decimal;
  overdue: Decimal;
  risk: RiskStatus;
  isOrderBlocked: boolean;
  isActive: boolean;
};

export const PAGE_SIZE = 50;

export async function listParties(filters: PartyListFilters) {
  const today = istanbulToday();
  const [parties, ledgers, openOrders] = await Promise.all([
    db.party.findMany({ include: { salesperson: { select: { fullName: true } } } }),
    loadLedgers(),
    openOrdersTotals(),
  ]);

  let rows: PartyListRow[] = parties.map((p) => {
    const entries = ledgers.get(p.id) ?? [];
    const balance = balanceOf(entries);
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      type: p.type,
      currency: p.currency,
      city: p.city,
      taxId: p.taxId,
      salespersonId: p.salespersonId,
      salesperson: p.salesperson?.fullName ?? null,
      balance,
      overdue: overdueAmount(openReceivables(entries), today),
      risk: riskStatus({
        balance,
        limit: p.riskLimit?.toString() ?? null,
        openOrdersTotal: openOrders.get(p.id) ?? 0,
      }),
      isOrderBlocked: p.isOrderBlocked,
      isActive: p.isActive,
    };
  });

  // Arama: Türkçe harf/büyük-küçük farkını yok sayar ("sivas" = "SİVAS").
  if (filters.q) {
    const needle = fold(filters.q);
    rows = rows.filter((r) => [r.code, r.name, r.taxId ?? ""].some((v) => fold(v).includes(needle)));
  }
  if (filters.type) rows = rows.filter((r) => r.type === filters.type || r.type === "BOTH");
  if (filters.salespersonId) rows = rows.filter((r) => r.salespersonId === filters.salespersonId);
  if (filters.status === "overdue") rows = rows.filter((r) => r.overdue.gt(0));
  if (filters.status === "over-limit") rows = rows.filter((r) => r.risk.exceeded);
  if (filters.status === "blocked") rows = rows.filter((r) => r.isOrderBlocked);
  if (filters.status === "inactive") rows = rows.filter((r) => !r.isActive);

  const sorters: Record<string, (a: PartyListRow, b: PartyListRow) => number> = {
    code: (a, b) => a.code.localeCompare(b.code),
    name: (a, b) => a.name.localeCompare(b.name, "tr"),
    "balance-desc": (a, b) => b.balance.comparedTo(a.balance),
    "overdue-desc": (a, b) => b.overdue.comparedTo(a.overdue) || b.balance.comparedTo(a.balance),
  };
  rows.sort(sorters[filters.sort ?? "code"]);

  // Toplamlar yalnızca TL carilerden (EUR bakiyeyi TL ile toplamak anlamsız).
  const tl = rows.filter((r) => r.currency === "TRY");
  const totals = {
    receivable: tl.reduce((s, r) => (r.balance.gt(0) ? s.plus(r.balance) : s), new Decimal(0)),
    payable: tl.reduce((s, r) => (r.balance.lt(0) ? s.plus(r.balance.abs()) : s), new Decimal(0)),
    overdue: tl.reduce((s, r) => s.plus(r.overdue), new Decimal(0)),
  };

  const page = Math.max(1, filters.page ?? 1);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  return {
    rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: rows.length,
    page: Math.min(page, pageCount),
    pageCount,
    totals,
  };
}

// ---------------------------------------------------------------------------
// Yaşlandırma raporu
// ---------------------------------------------------------------------------

export type AgingRow = {
  id: string;
  code: string;
  name: string;
  salesperson: string | null;
  buckets: AgingReport;
  total: Decimal;
  overdue: Decimal;
};

/**
 * Brif: "açık alacaklar 0–30, 31–60, 61–90 ve 90+ gün dilimlerinde".
 * Yalnızca müşteri (ve hem-müşteri-hem-tedarikçi) TL carilerin AÇIK
 * ALACAKLARI girer; tahsilatlar FIFO ile en eski borcu kapatır (ledger.ts).
 */
export async function getAgingReport(asOf: Date = istanbulToday()) {
  const parties = await db.party.findMany({
    where: { type: { in: ["CUSTOMER", "BOTH"] }, currency: "TRY" },
    include: { salesperson: { select: { fullName: true } } },
  });
  const ledgers = await loadLedgers(parties.map((p) => p.id));

  const rows: AgingRow[] = [];
  for (const p of parties) {
    const open = openReceivables(ledgers.get(p.id) ?? []);
    if (open.length === 0) continue;
    const buckets = buildAgingReport(open, asOf);
    rows.push({
      id: p.id,
      code: p.code,
      name: p.name,
      salesperson: p.salesperson?.fullName ?? null,
      buckets,
      total: AGING_BUCKET_KEYS.reduce((s, k) => s.plus(buckets[k]), new Decimal(0)),
      overdue: overdueAmount(open, asOf),
    });
  }
  rows.sort((a, b) => b.buckets["90+"].comparedTo(a.buckets["90+"]) || b.total.comparedTo(a.total));

  const totals = Object.fromEntries(
    AGING_BUCKET_KEYS.map((k) => [k, rows.reduce((s, r) => s.plus(r.buckets[k]), new Decimal(0))]),
  ) as AgingReport;
  return {
    asOf,
    rows,
    totals,
    grandTotal: rows.reduce((s, r) => s.plus(r.total), new Decimal(0)),
    overdueTotal: rows.reduce((s, r) => s.plus(r.overdue), new Decimal(0)),
  };
}

// ---------------------------------------------------------------------------
// Cari detayı ve ekstre
// ---------------------------------------------------------------------------

const KIND_LABELS: Record<string, string> = {
  OPENING_BALANCE: "Açılış bakiyesi (eski sistemden devir)",
  INVOICE: "Satış faturası",
  PAYMENT: "Tahsilat",
  CHECK_BOUNCED: "Karşılıksız çek (tahsilat iptali)",
  ADJUSTMENT: "Düzeltme",
};
export const kindLabel = (kind: string) => KIND_LABELS[kind] ?? kind;

export async function getPartyStatement(partyId: string, from: Date | null, to: Date | null) {
  const party = await db.party.findUnique({ where: { id: partyId } });
  if (!party) throw new BusinessRuleError("Cari bulunamadı.", 404);
  const ledgers = await loadLedgers([partyId]);
  return { party, statement: buildStatement(ledgers.get(partyId) ?? [], from, to) };
}

export async function getPartyDetail(partyId: string) {
  const party = await db.party.findUnique({
    where: { id: partyId },
    include: { salesperson: { select: { id: true, fullName: true } } },
  });
  if (!party) return null;

  const today = istanbulToday();
  const [ledgers, openOrders] = await Promise.all([loadLedgers([partyId]), openOrdersTotals([partyId])]);
  const entries = ledgers.get(partyId) ?? [];
  const balance = balanceOf(entries);
  const open = openReceivables(entries);

  // Dövizli cari: her hareketi KENDİ tarihindeki TCMB kuruyla, bakiyeyi bugünkü
  // kurla değerleyip kur farkını çıkarıyoruz (brif: "kur farkını elle hesaplıyoruz").
  let fx: null | {
    current: Awaited<ReturnType<typeof getEurRate>>;
    revaluation: ReturnType<typeof fxRevaluation>;
    meaning: ReturnType<typeof fxDifferenceMeaning>;
    missingRates: number;
  } = null;
  if (party.currency === "EUR") {
    const current = await getEurRate(db, today);
    const rated: Array<LedgerEntry & { rate: string }> = [];
    let missingRates = 0;
    for (const e of entries) {
      const day = new Date(Date.UTC(e.transactionDate.getUTCFullYear(), e.transactionDate.getUTCMonth(), e.transactionDate.getUTCDate()));
      const r = await getEurRate(db, day);
      if (r) rated.push({ ...e, rate: r.rate });
      else missingRates++;
    }
    if (current) {
      const revaluation = fxRevaluation(rated, current.rate);
      fx = { current, revaluation, meaning: fxDifferenceMeaning(revaluation), missingRates };
    }
  }

  return {
    party,
    balance,
    statement: buildStatement(entries, null, null),
    risk: riskStatus({
      balance,
      limit: party.riskLimit?.toString() ?? null,
      openOrdersTotal: openOrders.get(partyId) ?? 0,
    }),
    openOrdersTotal: openOrders.get(partyId) ?? new Decimal(0),
    aging: open.length > 0 ? buildAgingReport(open, today) : null,
    overdue: overdueAmount(open, today),
    fx,
  };
}

// ---------------------------------------------------------------------------
// Kod üretimi
// ---------------------------------------------------------------------------

/** Tek Düzen Hesap Planı serisinde sıradaki boş kod: müşteri 120.01.xxx, tedarikçi 320.01.xxx. */
export async function nextPartyCode(type: PartyType): Promise<string> {
  const prefix = type === "SUPPLIER" ? "320.01." : "120.01.";
  const codes = await db.party.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
  const max = codes.reduce((m, { code }) => Math.max(m, Number(code.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}
