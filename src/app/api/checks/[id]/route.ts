// Çekin akıbeti: tahsil edildi / karşılıksız. Yetki: muhasebe ve patron.
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { resolveCheck } from "@/server/sales/payment-service";

const schema = z.object({ status: z.enum(["CLEARED", "BOUNCED"]) });

export const POST = withApi<{ id: string }>([Role.MUHASEBE, Role.PATRON], async (request, { session, params }) => {
  const { status } = schema.parse(await request.json());
  const check = await resolveCheck(params.id, status, session);
  return Response.json({ status: check.status });
});
