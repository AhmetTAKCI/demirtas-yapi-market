// Her API route handler'ının başında tekrar eden üç kontrolü tek yerde
// toplayan sarmalayıcı (wrapper):
//   1) CSRF: isteğin kendi sitemizden geldiğini doğrula.
//   2) RBAC: oturumun, bu rotaya izin verilen rollerden birine ait olduğunu doğrula.
//   3) Hata biçimlendirme: AuthError/ZodError gibi beklenen hataları tutarlı
//      bir JSON gövdesine çevir; beklenmeyen hataları 500 olarak logla.
//
// Önemli: Bu sarmalayıcı KOLAYLIK sağlar, güvenliğin KENDİSİ değildir —
// her route kendi `allowedRoles` listesini açıkça yazmak zorundadır; "varsayılan
// olarak herkese açık" bir davranış yoktur (fail-closed).
import "server-only";
import { ZodError } from "zod";
import { Prisma, type Role } from "@/generated/prisma/client";
import { BusinessRuleError } from "@/lib/errors";
import { requireRole, type AuthError } from "@/lib/auth/rbac";
import { isSameOriginRequest, csrfRejectedResponse } from "@/lib/security/csrf";
import type { SessionPayload } from "@/lib/auth/session";

type Handler = (
  request: Request,
  context: { session: SessionPayload },
) => Promise<Response>;

export function withApi(allowedRoles: Role[], handler: Handler) {
  return async (request: Request): Promise<Response> => {
    if (!isSameOriginRequest(request)) {
      return csrfRejectedResponse();
    }

    try {
      const session = await requireRole(allowedRoles);
      return await handler(request, { session });
    } catch (error) {
      if (isAuthError(error)) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      if (error instanceof BusinessRuleError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        // P2034: Serializable işlemde eşzamanlı çakışma (iki kişi aynı anda
        // aynı stoğu değiştirdi); veritabanı birini geri aldı.
        if (error.code === "P2034") {
          return Response.json(
            { error: "Aynı kayıt üzerinde eşzamanlı bir işlem yapıldı, lütfen tekrar deneyin." },
            { status: 409 },
          );
        }
        // P2002: benzersiz alan ihlali (örn. aynı ürün kodu ikinci kez).
        if (error.code === "P2002") {
          return Response.json(
            { error: "Bu kayıt zaten mevcut (benzersiz alan tekrar edildi)." },
            { status: 409 },
          );
        }
      }
      if (error instanceof ZodError) {
        // Zod hataları, kullanıcı girdisinin hangi alanında ne sorun
        // olduğunu Türkçe'ye çevirmeden de anlaşılır şekilde döner.
        return Response.json(
          { error: "Geçersiz istek verisi.", details: error.issues },
          { status: 400 },
        );
      }
      console.error("[api-handler] beklenmeyen hata:", error);
      return Response.json(
        { error: "Sunucu hatası oluştu." },
        { status: 500 },
      );
    }
  };
}

function isAuthError(error: unknown): error is AuthError {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    "name" in error &&
    (error as { name: unknown }).name === "AuthError"
  );
}
