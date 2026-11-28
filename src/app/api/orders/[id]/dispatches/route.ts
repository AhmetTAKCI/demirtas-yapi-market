// Siparişten irsaliye (kısmi veya tam sevkiyat). Stok bu adımda düşer.
// Yetki: depo ve patron. `invoiceNow: true` (sevk et ve faturala) için ayrıca
// fatura yetkisi gerekir; servis bunu ayrıca kontrol eder.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { createDispatch, dispatchInputSchema } from "@/server/sales/fulfillment-service";

export const POST = withApi<{ id: string }>([Role.DEPO, Role.PATRON], async (request, { session, params }) => {
  const input = dispatchInputSchema.parse(await request.json());
  const result = await createDispatch(params.id, input, session);
  return Response.json(
    {
      dispatchId: result.dispatch.id,
      dispatchNumber: result.dispatch.number,
      orderStatus: result.orderStatus,
      invoiceId: result.invoice?.id ?? null,
      invoiceNumber: result.invoice?.number ?? null,
    },
    { status: 201 },
  );
});
