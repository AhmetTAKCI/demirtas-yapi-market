import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import { formatDate, formatMoney } from "@/components/ui";
import { AGING_BUCKET_KEYS } from "@/server/calc/aging";
import { getAgingReport } from "@/server/cari/cari-service";

// Brif: "Yaşlandırma raporu: açık alacaklar 0–30, 31–60, 61–90 ve 90+ gün dilimlerinde."
export default async function YaslandirmaPage() {
  await requirePage("/cari");
  const report = await getAgingReport();
  const bucketTone: Record<string, string> = {
    "0-30": "text-slate-800",
    "31-60": "text-amber-700",
    "61-90": "text-orange-700",
    "90+": "text-red-700",
  };

  return (
    <div className="space-y-6">
      <div>
        <Link href="/cari" className="text-sm text-slate-500 hover:underline">‹ Cari hesaplar</Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">Alacak Yaşlandırma Raporu</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          {formatDate(report.asOf)} itibarıyla müşterilerin açık alacakları, vade tarihine göre geçen gün sayısıyla
          dilimlenmiştir. Tahsilatlar en eski vadeli borcu kapatır (FIFO). Vadesi henüz gelmemiş alacaklar 0–30
          dilimindedir. Yalnızca TL cariler.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {AGING_BUCKET_KEYS.map((k) => (
          <div key={k} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">{k} gün</div>
            <div className={`mt-1 text-lg font-semibold tabular-nums ${bucketTone[k]}`}>{formatMoney(report.totals[k])} ₺</div>
          </div>
        ))}
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Toplam açık alacak</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{formatMoney(report.grandTotal)} ₺</div>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <div className="text-xs text-red-700">Vadesi geçen</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-red-800">{formatMoney(report.overdueTotal)} ₺</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Kod</th>
              <th className="px-4 py-2">Müşteri</th>
              <th className="px-4 py-2">Satışçı</th>
              {AGING_BUCKET_KEYS.map((k) => <th key={k} className="px-4 py-2 text-right">{k}</th>)}
              <th className="px-4 py-2 text-right">Toplam</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {report.rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-500">Açık alacak yok.</td></tr>
            )}
            {report.rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="px-4 py-2 font-mono text-xs text-slate-500">{r.code}</td>
                <td className="px-4 py-2"><Link href={`/cari/${r.id}`} className="hover:underline">{r.name}</Link></td>
                <td className="px-4 py-2 text-slate-500">{r.salesperson ?? "—"}</td>
                {AGING_BUCKET_KEYS.map((k) => (
                  <td key={k} className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${r.buckets[k].gt(0) ? bucketTone[k] : "text-slate-300"}`}>
                    {r.buckets[k].gt(0) ? formatMoney(r.buckets[k]) : "—"}
                  </td>
                ))}
                <td className="whitespace-nowrap px-4 py-2 text-right font-medium tabular-nums">{formatMoney(r.total)}</td>
              </tr>
            ))}
          </tbody>
          {report.rows.length > 0 && (
            <tfoot className="bg-slate-50 font-semibold text-slate-900">
              <tr>
                <td className="px-4 py-2" colSpan={3}>Toplam ({report.rows.length} müşteri)</td>
                {AGING_BUCKET_KEYS.map((k) => (
                  <td key={k} className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(report.totals[k])}</td>
                ))}
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(report.grandTotal)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
