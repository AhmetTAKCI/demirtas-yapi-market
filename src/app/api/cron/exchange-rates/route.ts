// Günlük zamanlanmış görev: TCMB kurunu çeker (ör. Vercel Cron, hafta içi 16:00).
// Oturum yerine paylaşılan gizli anahtarla korunur: zamanlayıcı bir kullanıcı
// değildir. CRON_SECRET tanımlı değilse uç nokta tamamen kapalıdır (fail-closed).
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { fetchAndStoreEurRate, istanbulToday } from "@/server/fx/tcmb";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  // Sabit süreli karşılaştırma: anahtarı karakter karakter tahmin etmeye karşı.
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return Response.json({ error: "Yetkisiz." }, { status: 401 });
  }
  const rate = await fetchAndStoreEurRate(db, istanbulToday());
  if (!rate) return Response.json({ error: "TCMB'ye ulaşılamadı." }, { status: 502 });
  return Response.json({ date: rate.date, buying: rate.buying, selling: rate.selling });
}
