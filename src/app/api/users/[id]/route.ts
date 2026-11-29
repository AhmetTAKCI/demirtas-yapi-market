// Kullanıcının adı, rolü ve aktifliği. Yetki: yalnız patron.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { updateUser, updateUserSchema } from "@/server/users/user-service";

export const PATCH = withApi<{ id: string }>([Role.PATRON], async (request, { session, params }) => {
  return Response.json(await updateUser(params.id, updateUserSchema.parse(await request.json()), session));
});
