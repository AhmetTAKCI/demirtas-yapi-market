// Depolar arası transfer. Yetki: depo ve patron.
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { writeAuditLog } from "@/lib/audit";
import { idInput, positiveDecimal } from "@/lib/validation";
import {
  getProductOrThrow,
  quantityToBase,
  recordTransfer,
} from "@/server/stock/stock-service";

const schema = z.object({
  productId: idInput,
  fromWarehouseId: idInput,
  toWarehouseId: idInput,
  quantity: positiveDecimal,
  unit: z.enum(["BASE", "SALES", "PURCHASE"]),
});

export const POST = withApi([Role.DEPO, Role.PATRON], async (request, { session }) => {
  const input = schema.parse(await request.json());
  const product = await getProductOrThrow(input.productId);
  const quantityBase = quantityToBase(product, input.quantity, input.unit);

  const result = await recordTransfer({
    productId: product.id,
    fromWarehouseId: input.fromWarehouseId,
    toWarehouseId: input.toWarehouseId,
    quantityBase,
    userId: session.userId,
  });

  await writeAuditLog({
    userId: session.userId,
    action: "STOCK_TRANSFER",
    entityType: "StockMovement",
    entityId: result.transferRef,
    after: { out: result.out, in: result.into },
  });

  return Response.json({ transferRef: result.transferRef }, { status: 201 });
});
