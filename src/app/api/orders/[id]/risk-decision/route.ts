// Risk limiti aşan siparişin onayı/reddi. Yetki: YALNIZCA patron (brif:
// "limitini aşacak müşterinin siparişi patron onayına düşmeli").
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { decideRiskApproval } from "@/server/sales/order-service";

const schema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  note: z.string().trim().max(300).optional().transform((v) => v || null),
});

export const POST = withApi<{ id: string }>([Role.PATRON], async (request, { session, params }) => {
  const input = schema.parse(await request.json());
  const order = await decideRiskApproval(params.id, input.decision, input.note, session);
  return Response.json({ status: order.status });
});
