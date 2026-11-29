// Yeni kullanıcı. Yetki: yalnız patron.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { createUser, createUserSchema } from "@/server/users/user-service";

export const POST = withApi([Role.PATRON], async (request, { session }) => {
  const user = await createUser(createUserSchema.parse(await request.json()), session);
  return Response.json(user, { status: 201 });
});
