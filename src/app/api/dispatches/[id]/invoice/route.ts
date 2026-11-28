// İrsaliyeden fatura. Cari bu adımda borçlanır. Yetki: muhasebe ve patron.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { createInvoiceFromDispatch } from "@/server/sales/fulfillment-service";

export const POST = withApi<{ id: string }>([Role.MUHASEBE, Role.PATRON], async (_request, { session, params }) => {
  const invoice = await createInvoiceFromDispatch(params.id, session);
  return Response.json(
    { invoiceId: invoice.id, number: invoice.number, grandTotal: invoice.grandTotal.toString() },
    { status: 201 },
  );
});
