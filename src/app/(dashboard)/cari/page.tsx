import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import { db } from "@/lib/db";
import { formatBalance, formatMoney } from "@/components/ui";
import { listParties, type PartyListFilters } from "@/server/cari/cari-service";

const TYPE_LABELS: Record<string, string> = { CUSTOMER: "Müşteri", SUPPLIER: "Tedarikçi", BOTH: "Müşteri/Tedarikçi" };

const STATUS_OPTIONS = [
  { value: "", label: "Tümü" },
  { value: "overdue", label: "Vadesi geçenler" },
  { value: "over-limit", label: "Risk limiti aşılanlar" },
  { value: "blocked", label: "Sipariş blokeliler" },
  { value: "inactive", label: "Pasif cariler" },
];

type Search = { q?: string; tip?: string; durum?: string; satisci?: string; sira?: string; sayfa?: string };

export default async function CariPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePage("/cari");
  const sp = await searchParams;
  const filters: PartyListFilters = {
    q: sp.q?.trim() || undefined,
    type: sp.tip === "CUSTOMER" || sp.tip === "SUPPLIER" ? sp.tip : undefined,
    status: STATUS_OPTIONS.some((o) => o.value === sp.durum && o.value) ? (sp.durum as PartyListFilters["status"]) : undefined,
    salespersonId: sp.satisci || undefined,
    sort: (["code", "name", "balance-desc", "overdue-desc"] as const).find((s) => s === sp.sira) ?? "code",
    page: Number(sp.sayfa) || 1,
  };

  const [result, salespeople] = await Promise.all([
    listParties(filters),
    db.user.findMany({ where: { role: "SATISCI" }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
  ]);

  const pageHref = (page: number) => {
    const query = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    query.set("sayfa", String(page));
    return `/cari?${query.toString()}`;
  };

  const selectClass = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Cari Hesaplar</h1>
          <p className="mt-1 text-sm text-slate-500">Müşteri ve tedarikçi kartları, bakiyeler ve risk durumu.</p>
        </div>
        <div className="flex gap-2">
          {/* Brif: "vadesi geçen alacakların tek tıkla görüldüğü" sistem. */}
          <Link href="/cari?durum=overdue&sira=overdue-desc" className="rounded-md bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700">
            Vadesi geçen alacaklar
          </Link>
          <Link href="/cari/yaslandirma" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
            Yaşlandırma raporu
          </Link>
          <Link href="/cari/yeni" className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800">
            Yeni cari
          </Link>
        </div>
      </div>

      {/* Özet: yalnız TL cariler (EUR bakiyeyi TL ile toplamak anlamsız). */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Toplam alacak (TL cariler)</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{formatMoney(result.totals.receivable)} ₺</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Toplam borç (TL cariler)</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{formatMoney(result.totals.payable)} ₺</div>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <div className="text-xs text-red-700">Vadesi geçen alacak</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-red-800">{formatMoney(result.totals.overdue)} ₺</div>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-3">
        <div className="min-w-56 flex-1">
          <label htmlFor="q" className="mb-1 block text-xs font-medium text-slate-600">Ara (kod, unvan, VKN)</label>
          <input id="q" name="q" defaultValue={sp.q ?? ""} placeholder="örn. Tekin, 120.01.068" className={`w-full ${selectClass}`} />
        </div>
        <div>
          <label htmlFor="tip" className="mb-1 block text-xs font-medium text-slate-600">Tip</label>
          <select id="tip" name="tip" defaultValue={sp.tip ?? ""} className={selectClass}>
            <option value="">Tümü</option>
            <option value="CUSTOMER">Müşteri</option>
            <option value="SUPPLIER">Tedarikçi</option>
          </select>
        </div>
        <div>
          <label htmlFor="durum" className="mb-1 block text-xs font-medium text-slate-600">Durum</label>
          <select id="durum" name="durum" defaultValue={sp.durum ?? ""} className={selectClass}>
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="satisci" className="mb-1 block text-xs font-medium text-slate-600">Satışçı</label>
          <select id="satisci" name="satisci" defaultValue={sp.satisci ?? ""} className={selectClass}>
            <option value="">Tümü</option>
            {salespeople.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="sira" className="mb-1 block text-xs font-medium text-slate-600">Sıralama</label>
          <select id="sira" name="sira" defaultValue={sp.sira ?? "code"} className={selectClass}>
            <option value="code">Cari kodu</option>
            <option value="name">Unvan</option>
            <option value="balance-desc">Bakiye (büyükten)</option>
            <option value="overdue-desc">Vadesi geçen (büyükten)</option>
          </select>
        </div>
        <button className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">Uygula</button>
        <Link href="/cari" className="px-2 py-1.5 text-sm text-slate-600 hover:underline">Temizle</Link>
      </form>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Kod</th>
              <th className="px-4 py-2">Unvan</th>
              <th className="px-4 py-2">Tip</th>
              <th className="px-4 py-2">İl</th>
              <th className="px-4 py-2">Satışçı</th>
              <th className="px-4 py-2 text-right">Bakiye</th>
              <th className="px-4 py-2 text-right">Vadesi geçen</th>
              <th className="px-4 py-2">Risk</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {result.rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-500">Bu süzgece uyan cari yok.</td></tr>
            )}
            {result.rows.map((r) => (
              <tr key={r.id} className={r.isActive ? "hover:bg-slate-50" : "bg-slate-50 text-slate-400"}>
                <td className="px-4 py-2 font-mono text-xs">
                  <Link href={`/cari/${r.id}`} className="text-slate-600 hover:underline">{r.code}</Link>
                </td>
                <td className="px-4 py-2">
                  <Link href={`/cari/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                  <span className="ml-2 inline-flex gap-1">
                    {r.isOrderBlocked && <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">Bloke</span>}
                    {!r.isActive && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs font-medium text-slate-600">Pasif</span>}
                    {r.currency === "EUR" && <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-xs font-medium text-indigo-700">EUR</span>}
                  </span>
                </td>
                <td className="px-4 py-2 text-slate-500">{TYPE_LABELS[r.type]}</td>
                <td className="px-4 py-2 text-slate-500">{r.city ?? "—"}</td>
                <td className="px-4 py-2 text-slate-500">{r.salesperson ?? "—"}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatBalance(r.balance, r.currency)}</td>
                <td className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${r.overdue.gt(0) ? "font-medium text-red-700" : "text-slate-400"}`}>
                  {r.overdue.gt(0) ? `${formatMoney(r.overdue)} ₺` : "—"}
                </td>
                <td className="px-4 py-2">
                  {r.risk.limit === null ? (
                    <span className="text-xs text-slate-400">Limit yok</span>
                  ) : (
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${r.risk.exceeded ? "bg-red-100 text-red-700" : (r.risk.usagePercent ?? 0) >= 80 ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-700"}`}>
                      {r.risk.limit.isZero() ? "Peşin" : `%${r.risk.usagePercent}`}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm text-slate-600">
        <span>{result.total} cari</span>
        {result.pageCount > 1 && (
          <div className="flex items-center gap-2">
            {result.page > 1 && <Link href={pageHref(result.page - 1)} className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100">‹ Önceki</Link>}
            <span>Sayfa {result.page} / {result.pageCount}</span>
            {result.page < result.pageCount && <Link href={pageHref(result.page + 1)} className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100">Sonraki ›</Link>}
          </div>
        )}
      </div>
    </div>
  );
}
