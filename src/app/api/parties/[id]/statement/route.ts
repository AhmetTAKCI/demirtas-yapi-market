// Cari ekstre PDF'i: /api/parties/{id}/statement?from=YYYY-AA-GG&to=YYYY-AA-GG
// Tarihler isteğe bağlı; boşsa tüm hareketler.
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { getPartyStatement, kindLabel } from "@/server/cari/cari-service";
import { renderStatementPdf } from "@/server/pdf/statement-pdf";
import { istanbulToday } from "@/server/fx/tcmb";

const dateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? v : null));

export const GET = withApi<{ id: string }>([Role.PATRON, Role.MUHASEBE], async (request, { params }) => {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const fromText = dateParam.parse(query.from);
  const toText = dateParam.parse(query.to);
  // Başlangıç günün başı, bitiş günün sonu (o günkü hareketler dahil).
  const from = fromText ? new Date(`${fromText}T00:00:00.000Z`) : null;
  const to = toText ? new Date(`${toText}T23:59:59.999Z`) : null;

  const { party, statement } = await getPartyStatement(params.id, from, to);
  const pdf = await renderStatementPdf({ party, statement, from, to, today: istanbulToday(), describe: kindLabel });

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="ekstre-${party.code}-${stamp}.pdf"`,
    },
  });
});
