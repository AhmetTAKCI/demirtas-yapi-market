// SİPARİŞ SERVİSİ (Modül 04): oluşturma, risk onayı, iptal.
import "server-only";
import Decimal from "decimal.js";
import { z } from "zod";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { writeAuditLog } from "@/lib/audit";
import type { SessionPayload } from "@/lib/auth/session";
import { Prisma } from "@/generated/prisma/client";
import { nonNegativeDecimal, positiveDecimal } from "@/lib/validation";
import { draftInvoice, orderNumber } from "@/server/calc/order-calc";
import { orderNeedsRiskApproval } from "@/server/calc/ledger";
import { openOrdersTotals } from "@/server/cari/cari-service";
import { istanbulToday } from "@/server/fx/tcmb";
import { assertCanSeeOrder, nextSequence, partyBalance, SERIALIZABLE } from "./shared";

const percent = nonNegativeDecimal.refine((d) => d.lte(100), { message: "Yüzde 0-100 arası olmalı." });

export const orderInputSchema = z.object({
  partyId: z.string().min(1, "Müşteri seçin."),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: positiveDecimal, // satış birimi cinsinden (torba, kg, adet...)
        unitPrice: nonNegativeDecimal.optional(), // boşsa ürünün liste fiyatı
        lineDiscountPercent: percent.default(new Decimal(0)),
      }),
    )
    .min(1, "En az bir ürün ekleyin.")
    .max(100),
  generalDiscountPercent: percent.default(new Decimal(0)),
  paymentTermDays: z.number().int().min(0).max(365).default(0),
  note: z.string().trim().max(500).optional().transform((v) => v || null),
  // Patron/muhasebe bir satışçı adına sipariş girebilir.
  salespersonId: z.string().optional(),
  // Mobil uygulamanın çevrimdışı ürettiği benzersiz anahtar (Modül 08).
  idempotencyKey: z.string().uuid().optional(),
});
export type OrderInput = z.infer<typeof orderInputSchema>;

export type CreateOrderResult = { orderId: string; number: string; status: string; duplicate: boolean };

export async function createOrder(input: OrderInput, session: SessionPayload): Promise<CreateOrderResult> {
  // Aynı anahtarla daha önce gelmiş bir sipariş varsa yenisini OLUŞTURMA,
  // mevcut olanı döndür. Mobil uygulama bağlantı kopup tekrar denediğinde
  // aynı sipariş iki kez oluşmaz (brif, Modül 08).
  if (input.idempotencyKey) {
    const existing = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      assertCanSeeOrder(existing, session);
      return { orderId: existing.id, number: existing.number, status: existing.status, duplicate: true };
    }
  }

  const party = await db.party.findUnique({ where: { id: input.partyId } });
  if (!party || !party.isActive) throw new BusinessRuleError("Müşteri bulunamadı veya pasif.", 404);
  if (party.type === "SUPPLIER") throw new BusinessRuleError("Tedarikçiye satış siparişi açılamaz.", 400);
  if (party.isOrderBlocked) {
    throw new BusinessRuleError(
      `Bu müşteriye sipariş açılamaz (sipariş blokesi)${party.note ? `: ${party.note}` : ""}.`,
    );
  }
  if (party.currency !== "TRY") {
    throw new BusinessRuleError("Döviz cinsinden satış siparişi bu sürümde desteklenmiyor.", 400);
  }

  // Satışçı her zaman kendi adına girer; patron/muhasebe belirtilen satışçı,
  // yoksa müşterinin satışçısı, o da yoksa kendisi adına girer.
  let salespersonId = session.userId;
  if (session.role !== "SATISCI") {
    salespersonId = input.salespersonId || party.salespersonId || session.userId;
    if (input.salespersonId) {
      const sp = await db.user.findUnique({ where: { id: input.salespersonId } });
      if (!sp || sp.role !== "SATISCI") throw new BusinessRuleError("Seçilen kişi satışçı değil.", 400);
    }
  }

  const products = await db.product.findMany({ where: { id: { in: input.items.map((i) => i.productId) } } });
  const productById = new Map(products.map((p) => [p.id, p]));
  const items = input.items.map((item) => {
    const product = productById.get(item.productId);
    if (!product || !product.isActive) throw new BusinessRuleError("Siparişte bulunmayan/pasif bir ürün var.", 400);
    const unitPrice = item.unitPrice ?? new Decimal(product.listPrice.toString());
    if (unitPrice.lte(0)) {
      throw new BusinessRuleError(`${product.name}: liste fiyatı tanımsız; birim fiyat girin.`, 400);
    }
    return {
      productId: product.id,
      quantity: item.quantity,
      unitPrice,
      lineDiscountPercent: item.lineDiscountPercent,
      vatRate: product.vatRate, // sipariş anındaki KDV oranı saklanır
    };
  });

  const total = draftInvoice(
    items.map((i) => ({ ...i, orderItemId: i.productId })),
    input.generalDiscountPercent,
  ).totals.grandTotal;

  try {
    const result = await db.$transaction(async (tx) => {
      // Risk kontrolü AYNI işlemde: bakiye + açık siparişler + bu sipariş > limit ise onaya düşer.
      const balance = await partyBalance(tx, party.id);
      const openOrders = (await openOrdersTotals([party.id], tx)).get(party.id) ?? new Decimal(0);
      const limit = party.riskLimit?.toString() ?? null;
      const needsApproval = orderNeedsRiskApproval({ balance, limit, openOrdersTotal: openOrders, newOrderTotal: total });

      const year = istanbulToday().getUTCFullYear();
      const number = orderNumber(year, await nextSequence(tx, `ORDER-${year}`));

      const order = await tx.order.create({
        data: {
          number,
          partyId: party.id,
          salespersonId,
          createdById: session.userId,
          status: needsApproval ? "PENDING_RISK_APPROVAL" : "APPROVED",
          generalDiscountPercent: input.generalDiscountPercent.toString(),
          paymentTermDays: input.paymentTermDays,
          note: input.note,
          idempotencyKey: input.idempotencyKey,
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity.toString(),
              unitPrice: i.unitPrice.toString(),
              lineDiscountPercent: i.lineDiscountPercent.toString(),
              vatRate: i.vatRate,
            })),
          },
        },
      });

      if (needsApproval) {
        await tx.riskApproval.create({
          data: {
            orderId: order.id,
            partyId: party.id,
            limitAtRequest: limit ?? "0",
            exposureAtRequest: Decimal.max(balance, 0).plus(openOrders).plus(total).toString(),
          },
        });
      }
      return order;
    }, SERIALIZABLE);

    await writeAuditLog({
      userId: session.userId,
      action: "ORDER_CREATE",
      entityType: "Order",
      entityId: result.id,
      after: { number: result.number, status: result.status, total: total.toString() },
    });
    return { orderId: result.id, number: result.number, status: result.status, duplicate: false };
  } catch (error) {
    // Aynı idempotency anahtarıyla iki istek AYNI ANDA geldiyse biri benzersizlik
    // kısıtına takılır; onu hata değil, "zaten oluşturuldu" olarak cevaplıyoruz.
    if (
      input.idempotencyKey &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const existing = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (existing) return { orderId: existing.id, number: existing.number, status: existing.status, duplicate: true };
    }
    throw error;
  }
}

/** Patron, risk limitini aşan siparişi onaylar veya reddeder. */
export async function decideRiskApproval(
  orderId: string,
  decision: "APPROVED" | "REJECTED",
  note: string | null,
  session: SessionPayload,
) {
  const updated = await db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { riskApproval: true } });
    if (!order) throw new BusinessRuleError("Sipariş bulunamadı.", 404);
    if (order.status !== "PENDING_RISK_APPROVAL" || order.riskApproval?.status !== "PENDING") {
      throw new BusinessRuleError("Bu sipariş onay beklemiyor.", 409);
    }
    await tx.riskApproval.update({
      where: { orderId },
      data: { status: decision, decidedById: session.userId, decidedAt: new Date(), decisionNote: note },
    });
    return tx.order.update({ where: { id: orderId }, data: { status: decision === "APPROVED" ? "APPROVED" : "REJECTED" } });
  });
  await writeAuditLog({
    userId: session.userId,
    action: decision === "APPROVED" ? "ORDER_RISK_APPROVE" : "ORDER_RISK_REJECT",
    entityType: "Order",
    entityId: orderId,
    after: { status: updated.status, note },
  });
  return updated;
}

/** Hiç sevk edilmemiş siparişi iptal eder. Sevk edilmiş sipariş iptal edilemez. */
export async function cancelOrder(orderId: string, session: SessionPayload) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { _count: { select: { dispatchNotes: true } } } });
  if (!order) throw new BusinessRuleError("Sipariş bulunamadı.", 404);
  assertCanSeeOrder(order, session);
  if (session.role === "SATISCI" && order.status !== "PENDING_RISK_APPROVAL") {
    throw new BusinessRuleError("Onaylanmış siparişi yalnızca patron veya muhasebe iptal edebilir.", 403);
  }
  if (order._count.dispatchNotes > 0) {
    throw new BusinessRuleError("Sevkiyatı yapılmış sipariş iptal edilemez.", 409);
  }
  if (!["PENDING_RISK_APPROVAL", "APPROVED"].includes(order.status)) {
    throw new BusinessRuleError("Bu durumdaki sipariş iptal edilemez.", 409);
  }
  const updated = await db.order.update({ where: { id: orderId }, data: { status: "CANCELLED" } });
  await writeAuditLog({ userId: session.userId, action: "ORDER_CANCEL", entityType: "Order", entityId: orderId, before: { status: order.status }, after: { status: "CANCELLED" } });
  return updated;
}
