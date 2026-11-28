// Sipariş iptali (yalnız hiç sevk edilmemişse). Satışçı yalnızca kendi
// onay bekleyen siparişini iptal edebilir; ayrıntılar servistedir.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { cancelOrder } from "@/server/sales/order-service";

export const POST = withApi<{ id: string }>([Role.SATISCI, Role.MUHASEBE, Role.PATRON], async (_request, { session, params }) => {
  const order = await cancelOrder(params.id, session);
  return Response.json({ status: order.status });
});
