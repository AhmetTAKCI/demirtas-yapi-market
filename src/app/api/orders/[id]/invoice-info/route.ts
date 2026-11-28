// Listedeki "Faturala" penceresi açılırken çağrılır: faturalanmamış irsaliyeler
// ve kesilecek fatura tutarları. Yetki: muhasebe ve patron (fatura kesebilen roller).
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { BusinessRuleError } from "@/lib/errors";
import { getInvoiceInfo } from "@/server/sales/queries";

export const GET = withApi<{ id: string }>([Role.MUHASEBE, Role.PATRON], async (_request, { params }) => {
  const info = await getInvoiceInfo(params.id);
  if (!info) throw new BusinessRuleError("Sipariş bulunamadı.", 404);
  return Response.json(info);
});
