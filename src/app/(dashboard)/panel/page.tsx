import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import Decimal from "decimal.js";
import { formatDate, formatMoney, UNIT_LABELS } from "@/components/ui";
import { PAYMENT_METHOD } from "@/components/sales-labels";
import { DailyBars, StackedWeeks } from "@/components/charts";
import { AGING_BUCKET_KEYS } from "@/server/calc/aging";
import { addDays } from "@/server/calc/order-calc";
import { istanbulToday } from "@/server/fx/tcmb";
import {
  getCashForecast,
  getCriticalStockCount,
  getDailyTrend,
  getOverdueSummary,
  getProductProfitability,
  getTodaySummary,
} from "@/server/dashboard/dashboard-service";

// Kârlılık dönemi seçenekleri.
const PERIODS = { ay: "Bu ay", "30": "Son 30 gün", yil: "Bu yıl" } as const;
type Period = keyof typeof PERIODS;

function periodRange(period: Period, today: Date) {
  if (period === "30") return { from: addDays(today, -29), to: today };
  if (period === "yil") return { from: new Date(Date.UTC(today.getUTCFullYear(), 0, 1)), to: today };
  return { from: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)), to: today };
}

const shortDate = (d: Date) => d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

function Tile({ label, value, sub, tone = "default", href }: { label: string; value: string; sub?: string; tone?: "default" | "red" | "amber"; href?: string }) {
  const tones = { default: "border-slate-200 bg-white", red: "border-red-200 bg-red-50", amber: "border-amber-300 bg-amber-50" };
  const body = (
    <>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </>
  );
  const cls = `block rounded-lg border p-4 ${tones[tone]} ${href ? "hover:border-slate-400" : ""}`;
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

export default async function PanelPage({ searchParams }: { searchParams: Promise<{ donem?: string }> }) {
  await requirePage("/panel");
  const { donem } = await searchParams;
  const period: Period = donem && donem in PERIODS ? (donem as Period) : "ay";
  const today = istanbulToday();
  const range = periodRange(period, today);

  const [summary, trend, forecast, overdue, profit, criticalCount] = await Promise.all([
    getTodaySummary(today),
    getDailyTrend(today, 14),
    getCashForecast(today),
    getOverdueSummary(today),
    getProductProfitability(range.from, range.to),
    getCriticalStockCount(),
  ]);

  const forecastTotal = forecast.totalCheck.plus(forecast.totalReceivable);
  const profitTotals = profit.reduce(
    (t, p) => ({ revenue: t.revenue.plus(p.revenue), cost: t.cost.plus(p.cost), profit: t.profit.plus(p.profit) }),
    { revenue: new Decimal(0), cost: new Decimal(0), profit: new Decimal(0) },
  );
  const lossMakers = profit.filter((p) => p.profit.lt(0));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Patron Paneli</h1>
        <p className="mt-1 text-sm text-slate-500">{formatDate(today)} — ne sattık, ne tahsil ettik, önümüzdeki 30 günde kasaya ne girecek.</p>
      </div>

      {/* 1) Bugün */}
      <section>
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Bugün</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile
            label="Satış (kesilen faturalar, KDV dahil)"
            value={`${formatMoney(summary.salesGross)} ₺`}
            sub={`${summary.invoiceCount} fatura · KDV hariç ${formatMoney(summary.salesNet)} ₺`}
            href="/faturalar"
          />
          <Tile
            label="Tahsilat"
            value={`${formatMoney(summary.collections)} ₺`}
            sub={Object.entries(summary.collectionsByMethod).map(([m, v]) => `${PAYMENT_METHOD[m]} ${formatMoney(v)}`).join(" · ") || "Bugün tahsilat yok"}
          />
          <Tile label="Yeni sipariş" value={String(summary.ordersToday)} href="/siparisler" />
          <Tile
            label="Onayınızı bekleyen sipariş"
            value={String(summary.pendingApprovals)}
            sub="Risk limiti aşıldı"
            tone={summary.pendingApprovals > 0 ? "amber" : "default"}
            href="/siparisler?durum=PENDING_RISK_APPROVAL"
          />
        </div>
      </section>

      {/* 2) Son 14 gün */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Son 14 günün satışı (KDV dahil, günlük)</h2>
        <p className="mb-2 text-xs text-slate-500">Çubuğun üzerine gelince o günün satış ve tahsilat tutarı görünür.</p>
        {trend.every((d) => d.sales.isZero()) ? (
          <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-500">Son 14 günde kesilmiş fatura yok.</p>
        ) : (
        <DailyBars
          label="Son 14 günün günlük satış tutarları"
          data={trend.map((d) => ({
            label: shortDate(d.date),
            value: d.sales.toNumber(),
            detail: `${formatDate(d.date)} · Satış ${formatMoney(d.sales)} ₺ · Tahsilat ${formatMoney(d.collections)} ₺`,
          }))}
        />
        )}
      </section>

      {/* 3) Nakit akışı tahmini */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Önümüzdeki 30 günün nakit girişi tahmini</h2>
            <p className="text-xs text-slate-500">
              {formatDate(today)} – {formatDate(addDays(today, 30))} · Portföydeki çeklerin vadeleri + açık alacakların (fatura) vadeleri.
            </p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-semibold tabular-nums text-slate-900">{formatMoney(forecastTotal)} ₺</div>
            <div className="text-xs text-slate-500">Çek {formatMoney(forecast.totalCheck)} ₺ · Açık alacak {formatMoney(forecast.totalReceivable)} ₺</div>
          </div>
        </div>
        <div className="mt-3">
          {forecastTotal.isZero() ? (
            <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-500">
              Bu dönemde vadesi gelecek çek veya açık fatura yok.
            </p>
          ) : (
          <StackedWeeks
            label="Önümüzdeki 30 günün haftalık beklenen nakit girişi"
            seriesNames={["Açık alacak (fatura vadesi)", "Çek (vade)"]}
            data={forecast.weeks.map((w) => ({ label: `${shortDate(w.start)}–${shortDate(w.end)}`, a: w.receivable.toNumber(), b: w.check.toNumber() }))}
          />
          )}
        </div>
        {/* Grafiğin tablo görünümü (renk tek başına bilgi taşımasın; erişilebilirlik). */}
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr><th className="py-1">Hafta</th><th className="py-1 text-right">Açık alacak</th><th className="py-1 text-right">Çek</th><th className="py-1 text-right">Toplam</th></tr>
          </thead>
          <tbody>
            {forecast.weeks.map((w) => (
              <tr key={w.start.toISOString()} className="border-t border-slate-100">
                <td className="py-1">{formatDate(w.start)} – {formatDate(w.end)}</td>
                <td className="py-1 text-right tabular-nums">{formatMoney(w.receivable)} ₺</td>
                <td className="py-1 text-right tabular-nums">{formatMoney(w.check)} ₺</td>
                <td className="py-1 text-right font-medium tabular-nums">{formatMoney(w.receivable.plus(w.check))} ₺</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(forecast.overdueReceivable.gt(0) || forecast.overdueCheck.gt(0)) && (
          <p className="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-800">
            Tahmine <strong>dahil edilmeyen</strong>, vadesi geçmiş ama tahsil edilmemiş: açık alacak{" "}
            <strong>{formatMoney(forecast.overdueReceivable)} ₺</strong>
            {forecast.overdueCheck.gt(0) && <>, sonuçlanmamış çek <strong>{formatMoney(forecast.overdueCheck)} ₺</strong></>}.
            Ne zaman tahsil edileceği belli olmadığı için kasaya girecek para olarak sayılmadı.
          </p>
        )}
      </section>

      {/* 4) Vadesi geçen alacaklar */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-red-200 bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Vadesi geçen alacaklar</h2>
              <p className="text-xs text-slate-500">{overdue.customerCount} müşteri</p>
            </div>
            <Link href="/cari?durum=overdue&sira=overdue-desc" className="text-xs font-medium text-red-700 hover:underline">Tümünü gör →</Link>
          </div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-red-800">{formatMoney(overdue.overdueTotal)} ₺</div>
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {overdue.top.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 py-1.5">
                <Link href={`/cari/${r.id}`} className="truncate hover:underline">{r.name}</Link>
                <span className="whitespace-nowrap tabular-nums text-red-700">{formatMoney(r.overdue)} ₺</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Açık alacakların yaşı</h2>
            <Link href="/cari/yaslandirma" className="text-xs font-medium text-slate-600 hover:underline">Yaşlandırma raporu →</Link>
          </div>
          <dl className="mt-3 space-y-2 text-sm">
            {AGING_BUCKET_KEYS.map((k) => (
              <div key={k} className="flex justify-between">
                <dt className="text-slate-500">{k} gün</dt>
                <dd className={`tabular-nums ${k === "90+" ? "font-medium text-red-700" : ""}`}>{formatMoney(overdue.totals[k])} ₺</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            {summary.checksDueThisWeek > 0 && (
              <Link href="/cekler" className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-900 hover:underline">
                {summary.checksDueThisWeek} çekin vadesi 7 gün içinde
              </Link>
            )}
            {criticalCount > 0 && (
              <Link href="/stok" className="rounded-full bg-red-100 px-2.5 py-1 font-medium text-red-800 hover:underline">
                {criticalCount} üründe kritik stok
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* 5) Ürün bazında kârlılık */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Ürün bazında kârlılık</h2>
            <p className="text-xs text-slate-500">
              {formatDate(range.from)} – {formatDate(range.to)} faturaları. Kâr = KDV hariç net satış − miktar × ürün kartındaki alış maliyeti.
            </p>
          </div>
          <div className="flex gap-1 text-sm">
            {(Object.keys(PERIODS) as Period[]).map((p) => (
              <Link key={p} href={`/panel?donem=${p}`} className={`rounded-md px-3 py-1 ${p === period ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                {PERIODS[p]}
              </Link>
            ))}
          </div>
        </div>
        {profit.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">Bu dönemde kesilmiş fatura yok.</p>
        ) : (
          <>
            {lossMakers.length > 0 && (
              <p className="mx-4 mt-4 rounded-md bg-red-50 p-2 text-xs text-red-800">
                {lossMakers.length} ürün maliyetinin altında satılmış: {lossMakers.map((p) => p.name).join(", ")}.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Ürün</th>
                    <th className="px-4 py-2 text-right">Satılan</th>
                    <th className="px-4 py-2 text-right">Net satış</th>
                    <th className="px-4 py-2 text-right">Maliyet</th>
                    <th className="px-4 py-2 text-right">Brüt kâr</th>
                    <th className="px-4 py-2 text-right">Marj</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {profit.map((p) => (
                    <tr key={p.productId} className={p.profit.lt(0) ? "bg-red-50" : undefined}>
                      <td className="px-4 py-2">{p.name} <span className="font-mono text-xs text-slate-400">{p.code}</span></td>
                      <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{p.quantity.toNumber().toLocaleString("tr-TR")} {UNIT_LABELS[p.salesUnit] ?? p.salesUnit}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(p.revenue)} ₺</td>
                      <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(p.cost)} ₺</td>
                      <td className={`whitespace-nowrap px-4 py-2 text-right font-medium tabular-nums ${p.profit.lt(0) ? "text-red-700" : ""}`}>{formatMoney(p.profit)} ₺</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${p.profit.lt(0) ? "text-red-700" : "text-slate-600"}`}>{p.marginPercent === null ? "—" : `%${p.marginPercent.toLocaleString("tr-TR")}`}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold">
                  <tr>
                    <td className="px-4 py-2" colSpan={2}>Toplam</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(profitTotals.revenue)} ₺</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(profitTotals.cost)} ₺</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(profitTotals.profit)} ₺</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {profitTotals.revenue.gt(0) ? `%${profitTotals.profit.div(profitTotals.revenue).mul(100).toDecimalPlaces(1).toNumber().toLocaleString("tr-TR")}` : "—"}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
