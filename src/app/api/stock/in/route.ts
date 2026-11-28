// Mal girişi (tedarikçiden alım). Yetki: depo ve patron.
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { writeAuditLog } from "@/lib/audit";
import { idInput, positiveDecimal } from "@/lib/validation";
import {
  getProductOrThrow,
  quantityToBase,
  recordStockIn,
} from "@/server/stock/stock-service";

const schema = z.object({
  productId: idInput,
  warehouseId: idInput,
  quantity: positiveDecimal,
  unit: z.enum(["BASE", "SALES", "PURCHASE"]),
});

export const POST = withApi([Role.DEPO, Role.PATRON], async (request, { session }) => {
  const input = schema.parse(await request.json());
  const product = await getProductOrThrow(input.productId);
  const quantityBase = quantityToBase(product, input.quantity, input.unit);

  const movement = await recordStockIn({
    productId: product.id,
    warehouseId: input.warehouseId,
    quantityBase,
    userId: session.userId,
  });

  await writeAuditLog({
    userId: session.userId,
    action: "STOCK_IN",
    entityType: "StockMovement",
    entityId: movement.id,
    after: movement,
  });

  return Response.json({ movementId: movement.id }, { status: 201 });
});
