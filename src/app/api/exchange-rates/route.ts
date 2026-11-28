// Kuru elle yenileme ("Kuru şimdi güncelle" düğmesi). Yetki: patron ve muhasebe.
// Normalde kur, ilk ihtiyaç duyulduğunda ve günlük zamanlanmış görevle
// (/api/cron/exchange-rates) otomatik alınır.
import { Role } from "@/generated/prisma/enums";
import { withApi } from "@/lib/api-handler";
import { db } from "@/lib/db";
import { BusinessRuleError } from "@/lib/errors";
import { writeAuditLog } from "@/lib/audit";
import { fetchAndStoreEurRate, istanbulToday } from "@/server/fx/tcmb";

export const POST = withApi([Role.PATRON, Role.MUHASEBE], async (_request, { session }) => {
  const rate = await fetchAndStoreEurRate(db, istanbulToday());
  if (!rate) {
    throw new BusinessRuleError("TCMB kur servisine şu an ulaşılamıyor; son bilinen kur kullanılmaya devam ediyor.", 503);
  }
  await writeAuditLog({ userId: session.userId, action: "FX_RATE_REFRESH", entityType: "ExchangeRate", entityId: `EUR:${rate.date.toISOString().slice(0, 10)}`, after: rate });
  return Response.json(rate);
});
