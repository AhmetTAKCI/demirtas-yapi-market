// SİPARİŞ → İRSALİYE → FATURA hesap kuralları (Modül 04, KRİTİK).
// Saf fonksiyonlar; order-calc.test.ts ile doğrulanır. Veritabanı işlemleri
// src/server/sales/ altındaki servislerdedir.
import Decimal from "decimal.js";
import { BusinessRuleError } from "@/lib/errors";
import {
  calculateInvoiceLine,
  calculateInvoiceTotals,
  type InvoiceLineResult,
  type InvoiceTotals,
} from "./invoice-calc";

// ---------------------------------------------------------------------------
// Kısmi sevkiyat
// ---------------------------------------------------------------------------

export type OrderItemState = {
  id: string;
  label: string; // hata mesajı için ürün adı
  quantity: Decimal.Value; // sipariş miktarı (satış birimi)
  shippedQuantity: Decimal.Value; // şimdiye kadar sevk edilen
};

export type DispatchRequestLine = { orderItemId: string; quantity: Decimal.Value };

export type DispatchPlan = {
  lines: Array<{ orderItemId: string; quantity: Decimal }>;
  shippedAfter: Map<string, Decimal>; // satır -> sevk sonrası toplam sevk edilen
  orderStatusAfter: "PARTIALLY_SHIPPED" | "FULLY_SHIPPED";
};

/**
 * Bir irsaliyenin satırlarını doğrular ve siparişin sevk sonrası durumunu
 * hesaplar. Brif örneği: 100 torbalık siparişin 60'ı bugün (kısmi), 40'ı
 * sonra (tamamı). Kuralar:
 *  - Hiçbir satırda kalan miktardan fazla sevk edilemez (fazla sevkiyat yok).
 *  - Miktarı 0 olan satırlar bu irsaliyeye girmez; en az bir satır olmalı.
 *  - Tüm satırlar tamamen sevk edilince sipariş FULLY_SHIPPED olur.
 */
export function planDispatch(items: OrderItemState[], request: DispatchRequestLine[]): DispatchPlan {
  const byId = new Map(items.map((i) => [i.id, i]));
  const shippedAfter = new Map(items.map((i) => [i.id, new Decimal(i.shippedQuantity)]));
  const lines: DispatchPlan["lines"] = [];
  const seen = new Set<string>();

  for (const r of request) {
    const item = byId.get(r.orderItemId);
    if (!item) throw new BusinessRuleError("İrsaliyede siparişe ait olmayan bir satır var.", 400);
    if (seen.has(r.orderItemId)) throw new BusinessRuleError(`${item.label}: aynı satır iki kez girilmiş.`, 400);
    seen.add(r.orderItemId);

    const quantity = new Decimal(r.quantity);
    if (quantity.isNegative()) throw new BusinessRuleError(`${item.label}: miktar negatif olamaz.`, 400);
    if (quantity.isZero()) continue;

    const remaining = new Decimal(item.quantity).minus(item.shippedQuantity);
    if (quantity.gt(remaining)) {
      throw new BusinessRuleError(
        `${item.label}: kalan ${remaining.toString()} iken ${quantity.toString()} sevk edilemez.`,
      );
    }
    lines.push({ orderItemId: item.id, quantity });
    shippedAfter.set(item.id, new Decimal(item.shippedQuantity).plus(quantity));
  }

  if (lines.length === 0) {
    throw new BusinessRuleError("Sevk edilecek en az bir satırda miktar girin.", 400);
  }

  const fully = items.every((i) => shippedAfter.get(i.id)!.gte(i.quantity));
  return { lines, shippedAfter, orderStatusAfter: fully ? "FULLY_SHIPPED" : "PARTIALLY_SHIPPED" };
}

// ---------------------------------------------------------------------------
// Fatura satırları
// ---------------------------------------------------------------------------

export type PricedLine = {
  orderItemId: string;
  productId: string;
  quantity: Decimal.Value;
  unitPrice: Decimal.Value;
  lineDiscountPercent: Decimal.Value;
  vatRate: number;
};

export type InvoiceDraft = {
  lines: Array<PricedLine & { result: InvoiceLineResult }>;
  totals: InvoiceTotals;
};

/**
 * İrsaliyedeki (veya siparişteki) satırlardan fatura tutarlarını hesaplar.
 * Fiyat, satır iskontosu ve KDV oranı SİPARİŞ satırından gelir (sipariş
 * anındaki anlaşma); miktar irsaliyeden. Genel iskonto siparişinkidir ve
 * kısmi sevkiyatın her faturasına aynı oranda uygulanır.
 *
 * Not: Her fatura kendi satırlarını kuruşa yuvarlar (yasal belge budur).
 * Bu yüzden bir siparişin 60+40 olarak iki faturası ile tek faturası
 * arasında, satır başına en fazla 1 kuruşluk yuvarlama farkı olabilir.
 */
export function draftInvoice(lines: PricedLine[], generalDiscountPercent: Decimal.Value): InvoiceDraft {
  if (lines.length === 0) throw new BusinessRuleError("Faturada en az bir satır olmalı.", 400);
  const priced = lines.map((line) => ({
    ...line,
    result: calculateInvoiceLine(
      {
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineDiscountPercent: line.lineDiscountPercent,
        vatRate: line.vatRate,
      },
      generalDiscountPercent,
    ),
  }));
  return { lines: priced, totals: calculateInvoiceTotals(priced.map((l) => l.result)) };
}

// ---------------------------------------------------------------------------
// Tarih ve numara
// ---------------------------------------------------------------------------

/** Takvim günü + n gün (UTC gece yarısı korunur). */
export function addDays(day: Date, days: number): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + days));
}

/**
 * GİB e-Fatura/e-İrsaliye numara biçimi: 3 karakter seri + 4 hane yıl +
 * 9 hane sıra = 16 karakter (örn. DYM2026000000001). Modül 05'te UBL-TR
 * XML'e bu numara aynen yazılır.
 */
export function gibDocumentNumber(series: string, year: number, sequence: number): string {
  if (!/^[A-Z0-9]{3}$/.test(series)) throw new Error("Seri 3 büyük harf/rakam olmalı.");
  if (sequence < 1 || sequence > 999_999_999) throw new Error("Sıra numarası aralık dışında.");
  return `${series}${year}${String(sequence).padStart(9, "0")}`;
}

/** Sipariş numarası (iç belge, yasal biçim şartı yok): SP2026-000123 */
export function orderNumber(year: number, sequence: number): string {
  return `SP${year}-${String(sequence).padStart(6, "0")}`;
}

// ---------------------------------------------------------------------------
// Risk: henüz faturalanmamış sipariş tutarı
// ---------------------------------------------------------------------------

/**
 * Bir sipariş satırının risk limitine giren, HENÜZ FATURALANMAMIŞ tutarı (KDV
 * dahil, satır ve genel iskonto düşülmüş). Sevk edilmiş olması fark etmez:
 * cari ancak faturada borçlanır. Böylece bir tutar her an ya burada ya da cari
 * bakiyesindedir; ikisinin arasında kaybolmaz.
 */
export function uninvoicedAmount(line: {
  quantity: Decimal.Value;
  invoicedQuantity: Decimal.Value;
  unitPrice: Decimal.Value;
  lineDiscountPercent: Decimal.Value;
  vatRate: number;
  generalDiscountPercent: Decimal.Value;
}): Decimal {
  const remaining = new Decimal(line.quantity).minus(line.invoicedQuantity);
  if (remaining.lte(0)) return new Decimal(0);
  return calculateInvoiceLine({ ...line, quantity: remaining }, line.generalDiscountPercent).lineTotal;
}
