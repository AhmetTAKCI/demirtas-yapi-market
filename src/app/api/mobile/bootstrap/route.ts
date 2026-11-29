// Mobil uygulamanın çevrimdışı çalışmak için indirdiği veri: müşteriler (bakiye ve
// risk durumuyla), ürünler, satışçının kendi son siparişleri. Yetki: satışçı.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { customerOptions, listOrders, productOptions } from "@/server/sales/queries";

export const GET = withApi([Role.SATISCI], async (_request, { session }) => {
  const [customers, products, orders] = await Promise.all([customerOptions(session), productOptions(), listOrders(session)]);
  return Response.json({
    syncedAt: new Date().toISOString(),
    customers,
    products,
    orders: orders.slice(0, 50).map((o) => ({
      id: o.id,
      number: o.number,
      partyName: o.party.name,
      status: o.status,
      total: o.total.toString(),
      createdAt: o.createdAt.toISOString(),
    })),
  });
});
