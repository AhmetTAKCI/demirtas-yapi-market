// Ürün kartı güncelleme. Yetki: patron ve muhasebe.
// Birimler ve çevrim katsayıları DEĞİŞTİRİLEMEZ: geçmiş stok hareketleri temel
// birimle yazılmıştır, katsayı değişirse eski miktarların anlamı bozulur.
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { writeAuditLog } from "@/lib/audit";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { nonNegativeDecimal } from "@/lib/validation";
import { getBalance } from "@/server/stock/stock-service";

const schema = z.object({
  name: z.string().trim().min(1, "Ürün adı boş olamaz.").max(200),
  vatRate: z.union([z.literal(1), z.literal(10), z.literal(20)]),
  criticalStockLevel: nonNegativeDecimal,
  listPrice: nonNegativeDecimal,
  costPrice: nonNegativeDecimal,
  isActive: z.boolean(),
});

export const PATCH = withApi<{ id: string }>([Role.PATRON, Role.MUHASEBE], async (request, { session, params }) => {
  const input = schema.parse(await request.json());
  const before = await db.product.findUnique({ where: { id: params.id } });
  if (!before) throw new BusinessRuleError("Ürün bulunamadı.", 404);

  // Pasif ürün stok listesinde görünmez; elde mal varken gizlenirse sayım tutmaz.
  if (before.isActive && !input.isActive) {
    for (const w of await db.warehouse.findMany()) {
      if (!(await getBalance(db, before.id, w.id)).isZero()) {
        throw new BusinessRuleError(`${w.name} deposunda stok varken ürün pasif yapılamaz.`, 409);
      }
    }
  }
  const after = await db.product.update({
    where: { id: params.id },
    data: {
      name: input.name,
      vatRate: input.vatRate,
      criticalStockLevel: input.criticalStockLevel.toString(),
      listPrice: input.listPrice.toString(),
      costPrice: input.costPrice.toString(),
      isActive: input.isActive,
    },
  });
  await writeAuditLog({ userId: session.userId, action: "PRODUCT_UPDATE", entityType: "Product", entityId: after.id, before, after });
  return Response.json({ id: after.id });
});
