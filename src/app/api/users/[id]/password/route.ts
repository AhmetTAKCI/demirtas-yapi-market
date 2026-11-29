// Parola sıfırlama (açık oturumları da düşürür). Yetki: yalnız patron.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { passwordSchema, resetPassword } from "@/server/users/user-service";

export const POST = withApi<{ id: string }>([Role.PATRON], async (request, { session, params }) => {
  const { password } = passwordSchema.parse(await request.json());
  await resetPassword(params.id, password, session);
  return Response.json({ ok: true });
});
