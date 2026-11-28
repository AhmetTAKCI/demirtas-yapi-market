// Her kritik yazma işleminden sonra çağrılan tek nokta: AuditLog tablosuna
// "kim, neyi, ne zaman, ne öncesi/ne sonrası" bilgisini yazar.
//
// Neden ayrı bir fonksiyon: Bu çağrıyı her route handler'ın kendi içine
// serpiştirmek yerine tek bir yerden geçirmek, "bu işlemi loglamayı
// unuttuk" riskini azaltır ve brifin istediği işlem kaydını tutarlı hale
// getirir.
import "server-only";
import { db } from "@/lib/db";

type AuditInput = {
  userId: string;
  action: string; // Örn: "INVOICE_CREATE", "USER_DISABLE".
  entityType: string; // Örn: "Invoice".
  entityId: string;
  before?: unknown;
  after?: unknown;
};

export async function writeAuditLog(input: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      userId: input.userId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      // JSON.parse(JSON.stringify(...)) ile Decimal/Date gibi Prisma'ya özgü
      // tipleri sade JSON'a çeviriyoruz; aksi halde Prisma'nın Json alanı
      // bu değerleri kabul etmez.
      beforeJson: input.before
        ? JSON.parse(JSON.stringify(input.before))
        : undefined,
      afterJson: input.after
        ? JSON.parse(JSON.stringify(input.after))
        : undefined,
    },
  });
}
