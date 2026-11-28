// Cari kartı güncelleme. Yetki: patron ve muhasebe (risk limiti/bloke: yalnız patron).
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { partyInputSchema } from "@/server/cari/party-schema";
import { updateParty } from "@/server/cari/party-write";

export const PATCH = withApi<{ id: string }>([Role.PATRON, Role.MUHASEBE], async (request, { session, params }) => {
  const input = partyInputSchema.parse(await request.json());
  const party = await updateParty(params.id, input, session);
  return Response.json({ id: party.id });
});
