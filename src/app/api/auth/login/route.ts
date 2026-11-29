// Web girişi: başarılıysa httpOnly çerez yazar. Henüz oturum olmadığı için
// withApi kullanılamaz; CSRF kontrolü burada elle çağrılır.
import { authenticate } from "@/lib/auth/authenticate";
import { createSession } from "@/lib/auth/session";
import { csrfRejectedResponse, isSameOriginRequest } from "@/lib/security/csrf";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfRejectedResponse();
  const { failure, session } = await authenticate(request, "WEB");
  if (failure) return failure;
  await createSession(session);
  return Response.json({ role: session.role, fullName: session.fullName });
}
