import { destroySession, getSession } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { isSameOriginRequest, csrfRejectedResponse } from "@/lib/security/csrf";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return csrfRejectedResponse();
  }

  const session = await getSession();
  await destroySession();

  if (session) {
    await writeAuditLog({
      userId: session.userId,
      action: "LOGOUT",
      entityType: "User",
      entityId: session.userId,
    });
  }

  return Response.json({ ok: true });
}
