// Mobil giriş (yalnız satışçı): çerez yerine Bearer token döner.
import { authenticate } from "@/lib/auth/authenticate";
import { MOBILE_SESSION_SECONDS, signSessionToken } from "@/lib/auth/jwt";

export async function POST(request: Request) {
  const { failure, session } = await authenticate(request, "MOBILE");
  if (failure) return failure;
  if (session.role !== "SATISCI") {
    return Response.json({ error: "Mobil uygulama yalnızca satışçılar içindir." }, { status: 403 });
  }
  return Response.json({
    token: await signSessionToken(session, MOBILE_SESSION_SECONDS),
    userId: session.userId,
    fullName: session.fullName,
  });
}
