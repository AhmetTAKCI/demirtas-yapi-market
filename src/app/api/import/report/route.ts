// Aktarım raporunu indirme: /api/import/report?batchId=...&format=csv|md
import { z } from "zod";
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { db } from "@/lib/db";
import { buildCsvReport, buildMarkdownReport } from "@/server/import/report";

const querySchema = z.object({
  batchId: z.string().min(1),
  format: z.enum(["csv", "md"]),
});

export const GET = withApi([Role.PATRON, Role.MUHASEBE], async (request) => {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const { batchId, format } = querySchema.parse(params);

  const body = format === "csv" ? await buildCsvReport(db, batchId) : await buildMarkdownReport(db, batchId);
  const fileName = `aktarim-raporu-${batchId}.${format}`;

  return new Response(body, {
    headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
});
