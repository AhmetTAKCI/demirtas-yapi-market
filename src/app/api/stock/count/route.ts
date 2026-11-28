// Sayım düzeltmesi: depoda sayılan gerçek miktar girilir, sistem farkı
// hareket olarak yazar. Yetki: depo ve patron.
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { writeAuditLog } from "@/lib/audit";
import { idInput, nonNegativeDecimal } from "@/lib/validation";
import {
  getProductOrThrow,
  quantityToBase,
  recordStockCount,
} from "@/server/stock/stock-service";

const schema = z.object({
  productId: idInput,
  warehouseId: idInput,
  // Sayım sonucu 0 olabilir (depoda hiç kalmamış), bu yüzden negatif-olmayan.
  quantity: nonNegativeDecimal,
  unit: z.enum(["BASE", "SALES", "PURCHASE"]),
});

export const POST = withApi([Role.DEPO, Role.PATRON], async (request, { session }) => {
  const input = schema.parse(await request.json());
  const product = await getProductOrThrow(input.productId);
  const countedQuantityBase = quantityToBase(product, input.quantity, input.unit);

  const result = await recordStockCount({
    productId: product.id,
    warehouseId: input.warehouseId,
    countedQuantityBase,
    userId: session.userId,
  });

  if (result.movement) {
    await writeAuditLog({
      userId: session.userId,
      action: "STOCK_COUNT_ADJUST",
      entityType: "StockMovement",
      entityId: result.movement.id,
      before: { quantity: result.previous.toString() },
      after: { quantity: countedQuantityBase.toString() },
    });
  }

  return Response.json({
    previous: result.previous.toString(),
    difference: result.difference.toString(),
    adjusted: result.movement !== null,
  });
});
