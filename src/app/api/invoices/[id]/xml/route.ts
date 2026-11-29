// e-Fatura XML indirme (UBL-TR 1.2). Yetki: muhasebe ve patron.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { getInvoiceXml } from "@/server/efatura/invoice-xml";

export const GET = withApi<{ id: string }>([Role.MUHASEBE, Role.PATRON], async (_request, { params }) => {
  const { number, xml } = await getInvoiceXml(params.id);
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${number}.xml"`,
    },
  });
});
