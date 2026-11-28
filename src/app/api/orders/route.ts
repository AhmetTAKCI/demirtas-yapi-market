// Yeni satış siparişi. Yetki: satışçı (kendi adına), muhasebe ve patron.
// Mobil uygulama (Modül 08) da bu uç noktayı `idempotencyKey` ile kullanır;
// aynı anahtar ikinci kez gelirse yeni sipariş oluşmaz, mevcut döner (200).
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { createOrder, orderInputSchema } from "@/server/sales/order-service";

export const POST = withApi([Role.SATISCI, Role.MUHASEBE, Role.PATRON], async (request, { session }) => {
  const input = orderInputSchema.parse(await request.json());
  const result = await createOrder(input, session);
  return Response.json(result, { status: result.duplicate ? 200 : 201 });
});
