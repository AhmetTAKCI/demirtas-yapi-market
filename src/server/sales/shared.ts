// Satış akışının servislerinde ortak kullanılan yardımcılar.
import "server-only";
import Decimal from "decimal.js";
import { Prisma } from "@/generated/prisma/client";
import { BusinessRuleError } from "@/lib/errors";
import type { SessionPayload } from "@/lib/auth/session";

export type Tx = Prisma.TransactionClient;

// Stok çıkışı ve risk kontrolü içeren işlemler SERIALIZABLE çalışır: aynı
// anda yapılan iki işlem birbirinin okuduğu veriyi değiştirirse veritabanı
// birini geri alır (P2034) ve API "tekrar deneyin" (409) döner. Böylece
// ne aynı stok iki kez satılır ne de iki sipariş birlikte limiti sessizce aşar.
export const SERIALIZABLE = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  timeout: 20_000,
};

/**
 * Belge numarası için sıradaki değer. `upsert` + `increment` PostgreSQL'de tek
 * bir INSERT ... ON CONFLICT DO UPDATE olarak çalışır; satır kilitlendiği için
 * eşzamanlı iki işlem aynı numarayı alamaz. İşlem geri alınırsa sayaç da geri
 * alınır, bu yüzden fatura numaralarında boşluk oluşmaz.
 */
export async function nextSequence(tx: Tx, key: string): Promise<number> {
  const counter = await tx.documentCounter.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return counter.value;
}

/** Carinin bakiyesi (borç − alacak), işlem içinden okunur. */
export async function partyBalance(tx: Tx, partyId: string): Promise<Decimal> {
  const sums = await tx.partyTransaction.groupBy({
    by: ["direction"],
    where: { partyId },
    _sum: { amount: true },
  });
  const of = (d: "DEBIT" | "CREDIT") =>
    new Decimal(sums.find((s) => s.direction === d)?._sum.amount?.toString() ?? 0);
  return of("DEBIT").minus(of("CREDIT"));
}

/**
 * Satışçı yalnızca KENDİ siparişlerini görebilir ve yönetebilir. Bu kontrol
 * sunucuda, her okuma/yazmada yapılır (arayüzde gizlemek yetmez).
 */
export function assertCanSeeOrder(order: { salespersonId: string }, session: SessionPayload) {
  if (session.role === "SATISCI" && order.salespersonId !== session.userId) {
    throw new BusinessRuleError("Bu sipariş size ait değil.", 403);
  }
}
