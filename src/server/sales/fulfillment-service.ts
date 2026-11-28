// İRSALİYE (sevkiyat) ve FATURA servisi (Modül 04, KRİTİK).
//
// Kararlar (README "Sipariş akışı" bölümünde de var):
//  - STOK İRSALİYEDE DÜŞER. Mal depodan fiziksel olarak irsaliyeyle çıkar; stok
//    faturada düşseydi "sevk edilmiş ama faturalanmamış" mal yüzünden sayım
//    sistemle tutmazdı. Fatura HER ZAMAN bir irsaliyeden kesilir; dolayısıyla
//    fatura kesildiğinde stok düşmüş olur (brif şartı).
//  - FATURA KESİLİNCE cari borçlanır: faturanın KDV dahil toplamı kadar DEBIT
//    hareketi, fatura vadesiyle birlikte yazılır (yaşlandırma bu vadeyle çalışır).
//  - "Sevk et ve faturala" tek işlemde ikisini birden yapar; biri başarısız
//    olursa hiçbiri yazılmaz.
import "server-only";
import Decimal from "decimal.js";
import { z } from "zod";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { writeAuditLog } from "@/lib/audit";
import type { SessionPayload } from "@/lib/auth/session";
import { nonNegativeDecimal } from "@/lib/validation";
import { addDays, draftInvoice, gibDocumentNumber, planDispatch } from "@/server/calc/order-calc";
import { assertSufficientStock } from "@/server/calc/stock-balance";
import { getBalance } from "@/server/stock/stock-service";
import { istanbulToday } from "@/server/fx/tcmb";
import { nextSequence, SERIALIZABLE, type Tx } from "./shared";

// GİB seri önekleri (3 karakter). e-Fatura ve e-İrsaliye numaraları bu seriyle başlar.
const INVOICE_SERIES = "DYM";
const DISPATCH_SERIES = "DYI";

export const dispatchInputSchema = z.object({
  warehouseId: z.string().min(1, "Depo seçin."),
  lines: z.array(z.object({ orderItemId: z.string().min(1), quantity: nonNegativeDecimal })).min(1),
  invoiceNow: z.boolean().default(false),
});
export type DispatchInput = z.infer<typeof dispatchInputSchema>;

async function createDispatchInTx(tx: Tx, orderId: string, input: DispatchInput, session: SessionPayload) {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { party: true, items: { include: { product: true } } },
  });
  if (!order) throw new BusinessRuleError("Sipariş bulunamadı.", 404);
  if (order.status === "PENDING_RISK_APPROVAL") {
    throw new BusinessRuleError("Sipariş risk limiti onayı bekliyor; patron onaylamadan sevk edilemez.");
  }
  if (!["APPROVED", "PARTIALLY_SHIPPED"].includes(order.status)) {
    throw new BusinessRuleError("Bu durumdaki sipariş sevk edilemez.", 409);
  }
  // Sipariş onaylandıktan SONRA müşteriye bloke konmuş olabilir (ör. konkordato).
  if (order.party.isOrderBlocked) {
    throw new BusinessRuleError(`Müşteriye sevkiyat blokesi var${order.party.note ? `: ${order.party.note}` : ""}.`);
  }
  const warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
  if (!warehouse || !warehouse.isActive) throw new BusinessRuleError("Depo bulunamadı.", 404);

  const plan = planDispatch(
    order.items.map((i) => ({ id: i.id, label: i.product.name, quantity: i.quantity.toString(), shippedQuantity: i.shippedQuantity.toString() })),
    input.lines,
  );

  // Stok kontrolü: satış birimi (torba) -> temel birim (kg). Aynı üründen iki
  // satır olabileceği için önce ürün bazında toplanır.
  const itemById = new Map(order.items.map((i) => [i.id, i]));
  const baseByProduct = new Map<string, Decimal>();
  for (const line of plan.lines) {
    const item = itemById.get(line.orderItemId)!;
    const base = line.quantity.mul(item.product.unitsPerSalesUnit.toString());
    baseByProduct.set(item.productId, (baseByProduct.get(item.productId) ?? new Decimal(0)).plus(base));
  }
  for (const [productId, needed] of baseByProduct) {
    const available = await getBalance(tx, productId, warehouse.id);
    const product = order.items.find((i) => i.productId === productId)!.product;
    try {
      assertSufficientStock(available, needed);
    } catch {
      throw new BusinessRuleError(
        `${product.name}: ${warehouse.name} deposunda ${available.toString()} ${product.baseUnit.toLowerCase()} var, ${needed.toString()} gerekiyor.`,
      );
    }
  }

  const dispatchDate = istanbulToday();
  const year = dispatchDate.getUTCFullYear();
  const number = gibDocumentNumber(DISPATCH_SERIES, year, await nextSequence(tx, `DISPATCH-${year}`));

  const dispatch = await tx.dispatchNote.create({
    data: {
      number,
      orderId: order.id,
      warehouseId: warehouse.id,
      dispatchDate,
      createdById: session.userId,
      items: {
        create: plan.lines.map((l) => ({
          orderItemId: l.orderItemId,
          productId: itemById.get(l.orderItemId)!.productId,
          quantity: l.quantity.toString(),
        })),
      },
    },
  });

  for (const [productId, quantity] of baseByProduct) {
    await tx.stockMovement.create({
      data: {
        productId,
        type: "SALE_OUT",
        quantity: quantity.toString(),
        sourceWarehouseId: warehouse.id,
        referenceType: "DISPATCH",
        referenceId: dispatch.id,
        createdById: session.userId,
      },
    });
  }
  for (const [orderItemId, shipped] of plan.shippedAfter) {
    await tx.orderItem.update({ where: { id: orderItemId }, data: { shippedQuantity: shipped.toString() } });
  }
  await tx.order.update({ where: { id: order.id }, data: { status: plan.orderStatusAfter } });

  return { dispatch, orderStatus: plan.orderStatusAfter };
}

async function createInvoiceInTx(tx: Tx, dispatchNoteId: string, session: SessionPayload) {
  const dispatch = await tx.dispatchNote.findUnique({
    where: { id: dispatchNoteId },
    include: { invoice: true, items: { include: { orderItem: true } }, order: { include: { party: true } } },
  });
  if (!dispatch) throw new BusinessRuleError("İrsaliye bulunamadı.", 404);
  if (dispatch.invoice) throw new BusinessRuleError(`Bu irsaliye zaten faturalandı (${dispatch.invoice.number}).`, 409);

  const { order } = dispatch;
  // Fiyat, iskonto ve KDV sipariş satırından; miktar irsaliyeden.
  const draft = draftInvoice(
    dispatch.items.map((i) => ({
      orderItemId: i.orderItemId,
      productId: i.productId,
      quantity: i.quantity.toString(),
      unitPrice: i.orderItem.unitPrice.toString(),
      lineDiscountPercent: i.orderItem.lineDiscountPercent.toString(),
      vatRate: i.orderItem.vatRate,
    })),
    order.generalDiscountPercent.toString(),
  );

  const invoiceDate = istanbulToday();
  const dueDate = addDays(invoiceDate, order.paymentTermDays);
  const year = invoiceDate.getUTCFullYear();
  const number = gibDocumentNumber(INVOICE_SERIES, year, await nextSequence(tx, `INVOICE-${year}`));

  const invoice = await tx.invoice.create({
    data: {
      number,
      partyId: order.partyId,
      dispatchNoteId: dispatch.id,
      invoiceDate,
      dueDate,
      createdById: session.userId,
      generalDiscountPercent: order.generalDiscountPercent,
      currency: "TRY",
      exchangeRate: "1",
      subtotalBeforeDiscount: draft.totals.subtotalBeforeDiscount.toString(),
      totalDiscount: draft.totals.totalDiscount.toString(),
      totalVat: draft.totals.totalVat.toString(),
      grandTotal: draft.totals.grandTotal.toString(),
      lines: {
        create: draft.lines.map((l) => ({
          orderItemId: l.orderItemId,
          productId: l.productId,
          quantity: new Decimal(l.quantity).toString(),
          unitPrice: new Decimal(l.unitPrice).toString(),
          lineDiscountPercent: new Decimal(l.lineDiscountPercent).toString(),
          vatRate: l.vatRate,
          lineNetAmount: l.result.netAmount.toString(),
          lineVatAmount: l.result.vatAmount.toString(),
        })),
      },
    },
  });

  // Fatura = cari borçlanır (KDV dahil toplam), fatura vadesiyle.
  await tx.partyTransaction.create({
    data: {
      partyId: order.partyId,
      direction: "DEBIT",
      amount: draft.totals.grandTotal.toString(),
      kind: "INVOICE",
      invoiceId: invoice.id,
      transactionDate: invoiceDate,
      dueDate,
    },
  });
  return invoice;
}

export async function createDispatch(orderId: string, input: DispatchInput, session: SessionPayload) {
  if (input.invoiceNow && !["PATRON", "MUHASEBE"].includes(session.role)) {
    throw new BusinessRuleError("Fatura kesme yetkiniz yok; yalnızca irsaliye oluşturabilirsiniz.", 403);
  }
  const result = await db.$transaction(async (tx) => {
    const { dispatch, orderStatus } = await createDispatchInTx(tx, orderId, input, session);
    const invoice = input.invoiceNow ? await createInvoiceInTx(tx, dispatch.id, session) : null;
    return { dispatch, orderStatus, invoice };
  }, SERIALIZABLE);

  await writeAuditLog({
    userId: session.userId,
    action: "DISPATCH_CREATE",
    entityType: "DispatchNote",
    entityId: result.dispatch.id,
    after: { number: result.dispatch.number, orderStatus: result.orderStatus },
  });
  if (result.invoice) {
    await writeAuditLog({
      userId: session.userId,
      action: "INVOICE_CREATE",
      entityType: "Invoice",
      entityId: result.invoice.id,
      after: { number: result.invoice.number, grandTotal: result.invoice.grandTotal.toString() },
    });
  }
  return result;
}

export async function createInvoiceFromDispatch(dispatchNoteId: string, session: SessionPayload) {
  const invoice = await db.$transaction((tx) => createInvoiceInTx(tx, dispatchNoteId, session), SERIALIZABLE);
  await writeAuditLog({
    userId: session.userId,
    action: "INVOICE_CREATE",
    entityType: "Invoice",
    entityId: invoice.id,
    after: { number: invoice.number, grandTotal: invoice.grandTotal.toString() },
  });
  return invoice;
}
