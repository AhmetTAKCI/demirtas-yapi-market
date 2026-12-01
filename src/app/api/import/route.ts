// Eski veri aktarımını web arayüzünden başlatır (Excel yükleme).
// Yetki: patron ve muhasebe. Komut satırındaki `npm run import:legacy` ile
// birebir aynı kodu (runLegacyImport) çalıştırır.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { runLegacyImport } from "@/server/import/apply";

// Canlıda (Vercel) ~800 satırlık aktarım birkaç saniyeden uzun sürebilir.
export const maxDuration = 300;

// Gerçek dosya ~90 KB. Sınır, sıkıştırılmış "zip bombası" gibi aşırı büyük
// yüklemelerin sunucuyu meşgul etmesini önler.
const MAX_BYTES = 5 * 1024 * 1024;

export const POST = withApi([Role.PATRON, Role.MUHASEBE], async (request, { session }) => {
  const form = await request.formData();
  const file = form.get("file");

  if (!(file instanceof File)) {
    throw new BusinessRuleError("Bir Excel dosyası seçin.", 400);
  }
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    throw new BusinessRuleError("Yalnızca .xlsx dosyası yüklenebilir.", 400);
  }
  if (file.size > MAX_BYTES) {
    throw new BusinessRuleError("Dosya 5 MB'tan büyük olamaz.", 400);
  }

  const summary = await runLegacyImport(db, {
    buffer: await file.arrayBuffer(),
    fileName: file.name,
    userId: session.userId,
  });

  return Response.json(summary, { status: 201 });
});
