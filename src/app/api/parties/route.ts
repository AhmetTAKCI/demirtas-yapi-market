// Yeni cari kartı. Yetki: patron ve muhasebe (risk limiti/bloke: yalnız patron).
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { partyInputSchema } from "@/server/cari/party-schema";
import { createParty } from "@/server/cari/party-write";

export const POST = withApi([Role.PATRON, Role.MUHASEBE], async (request, { session }) => {
  const input = partyInputSchema.parse(await request.json());
  const party = await createParty(input, session);
  return Response.json({ id: party.id, code: party.code }, { status: 201 });
});
