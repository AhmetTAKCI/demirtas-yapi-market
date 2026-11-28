// Listedeki "Sevk et" penceresi açılırken çağrılır: bekleyen satırlar ve
// depo stokları. Yetki: depo ve patron (sevk edebilen roller).
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { BusinessRuleError } from "@/lib/errors";
import { getDispatchInfo } from "@/server/sales/queries";

export const GET = withApi<{ id: string }>([Role.DEPO, Role.PATRON], async (_request, { session, params }) => {
  const info = await getDispatchInfo(params.id, session);
  if (!info) throw new BusinessRuleError("Sipariş bulunamadı.", 404);
  return Response.json(info);
});
