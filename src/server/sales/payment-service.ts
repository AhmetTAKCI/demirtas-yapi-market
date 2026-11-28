// TAHSİLAT ve ÇEK servisi (Modül 04).
//
// Brif: "Tahsilat: nakit, havale/EFT, kredi kartı ve çek. Çeklerin vadesi takip edilmeli."
//  - Tahsilat carinin hesabını ALACAKLANDIRIR (CREDIT). Çek, teslim alındığı
//    gün cariye işlenir (ticari teamül); nakde dönüşeceği gün ise çekin
//    vadesidir ve nakit akışı tahmini (Modül 07) o tarihi kullanır.
//  - Çek karşılıksız çıkarsa cari TEKRAR BORÇLANDIRILIR (CHECK_BOUNCED hareketi);
//    orijinal tahsilat kaydı silinmez, iz kaybolmaz.
import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { writeAuditLog } from "@/lib/audit";
import type { SessionPayload } from "@/lib/auth/session";
import { positiveDecimal } from "@/lib/validation";
import { istanbulToday } from "@/server/fx/tcmb";

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG olmalı.")
  .transform((v) => new Date(`${v}T00:00:00.000Z`))
  .refine((d) => !Number.isNaN(d.getTime()), "Geçersiz tarih.");

export const paymentInputSchema = z
  .object({
    partyId: z.string().min(1),
    invoiceId: z.string().min(1).nullable().optional(),
    method: z.enum(["CASH", "BANK_TRANSFER", "CREDIT_CARD", "CHECK"]),
    amount: positiveDecimal,
    paidAt: isoDay.optional(),
    note: z.string().trim().max(300).optional().transform((v) => v || null),
    check: z
      .object({
        bankName: z.string().trim().min(2, "Banka adını girin.").max(100),
        checkNumber: z.string().trim().min(1, "Çek numarasını girin.").max(50),
        dueDate: isoDay,
      })
      .optional(),
  })
  .refine((v) => v.method !== "CHECK" || v.check, { message: "Çek bilgileri (banka, numara, vade) zorunlu.", path: ["check"] });
export type PaymentInput = z.infer<typeof paymentInputSchema>;

export async function createPayment(input: PaymentInput, session: SessionPayload) {
  const party = await db.party.findUnique({ where: { id: input.partyId } });
  if (!party) throw new BusinessRuleError("Cari bulunamadı.", 404);
  if (party.currency !== "TRY") throw new BusinessRuleError("Döviz cinsinden tahsilat bu sürümde desteklenmiyor.", 400);

  if (input.invoiceId) {
    const invoice = await db.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice || invoice.partyId !== party.id) throw new BusinessRuleError("Fatura bu cariye ait değil.", 400);
  }

  const today = istanbulToday();
  const paidAt = input.paidAt ?? today;
  if (paidAt > today) throw new BusinessRuleError("Tahsilat tarihi ileri bir tarih olamaz.", 400);

  const payment = await db.$transaction(async (tx) => {
    const created = await tx.payment.create({
      data: {
        partyId: party.id,
        invoiceId: input.invoiceId ?? null,
        method: input.method,
        amount: input.amount.toString(),
        paidAt,
        note: input.note,
        createdById: session.userId,
        check: input.method === "CHECK" && input.check
          ? { create: { bankName: input.check.bankName, checkNumber: input.check.checkNumber, dueDate: input.check.dueDate } }
          : undefined,
      },
    });
    await tx.partyTransaction.create({
      data: {
        partyId: party.id,
        direction: "CREDIT",
        amount: input.amount.toString(),
        kind: "PAYMENT",
        paymentId: created.id,
        invoiceId: input.invoiceId ?? null,
        transactionDate: paidAt,
      },
    });
    return created;
  });

  await writeAuditLog({ userId: session.userId, action: "PAYMENT_CREATE", entityType: "Payment", entityId: payment.id, after: payment });
  return payment;
}

/** Çekin akıbeti: tahsil edildi (CLEARED) ya da karşılıksız (BOUNCED). Karar bir kez verilir. */
export async function resolveCheck(checkId: string, status: "CLEARED" | "BOUNCED", session: SessionPayload) {
  const result = await db.$transaction(async (tx) => {
    const check = await tx.check.findUnique({ where: { id: checkId }, include: { payment: true } });
    if (!check) throw new BusinessRuleError("Çek bulunamadı.", 404);
    if (check.status !== "PENDING") throw new BusinessRuleError("Bu çekin durumu zaten belirlenmiş.", 409);

    const updated = await tx.check.update({
      where: { id: checkId },
      data: { status, resolvedAt: new Date(), resolvedById: session.userId },
    });
    if (status === "BOUNCED") {
      // Karşılıksız çek: müşteri yeniden borçlanır, vadesi bugün (hemen vadesi geçmiş sayılır).
      const today = istanbulToday();
      await tx.partyTransaction.create({
        data: {
          partyId: check.payment.partyId,
          direction: "DEBIT",
          amount: check.payment.amount,
          kind: "CHECK_BOUNCED",
          paymentId: check.paymentId,
          transactionDate: today,
          dueDate: today,
        },
      });
    }
    return updated;
  });
  await writeAuditLog({ userId: session.userId, action: `CHECK_${status}`, entityType: "Check", entityId: checkId, after: result });
  return result;
}
