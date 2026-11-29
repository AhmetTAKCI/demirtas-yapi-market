import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import { db } from "@/lib/db";
import { STATUS_LABELS } from "@/server/import/report";
import { UploadForm } from "./upload-form";

// Durum -> rozet rengi. Kırmızı = aktarılamadı, sarı = kontrol gerekli,
// mavi = düzeltildi, yeşil = sorunsuz, gri = atlandı.
const STATUS_STYLES: Record<string, string> = {
  FAILED: "bg-red-100 text-red-800",
  WARNING: "bg-amber-100 text-amber-800",
  CORRECTED: "bg-sky-100 text-sky-800",
  IMPORTED: "bg-green-100 text-green-800",
  SKIPPED_DUPLICATE: "bg-slate-100 text-slate-600",
};
const STATUS_ORDER = ["FAILED", "WARNING", "CORRECTED", "IMPORTED", "SKIPPED_DUPLICATE"] as const;
type StatusKey = (typeof STATUS_ORDER)[number];

export default async function AktarimPage({
  searchParams,
}: {
  searchParams: Promise<{ aktarim?: string; durum?: string; sayfa?: string }>;
}) {
  await requirePage("/aktarim");
  const params = await searchParams;
  const batches = await db.importBatch.findMany({
    orderBy: { startedAt: "desc" },
    take: 10,
    include: { startedBy: { select: { fullName: true } } },
  });

  const selected = batches.find((b) => b.id === params.aktarim) ?? batches[0];
  // Varsayılan görünüm: önce ilgilenilmesi gereken satırlar (aktarılamayanlar).
  const status: StatusKey = (STATUS_ORDER as readonly string[]).includes(params.durum ?? "")
    ? (params.durum as StatusKey)
    : "FAILED";
  const sheet = params.sayfa === "Cariler" || params.sayfa === "Ürünler" ? params.sayfa : undefined;

  const [rows, counts] = selected
    ? await Promise.all([
        db.importRow.findMany({
          where: { batchId: selected.id, status, ...(sheet ? { sheetName: sheet } : {}) },
          orderBy: [{ sheetName: "asc" }, { rowNumber: "asc" }],
        }),
        db.importRow.groupBy({ by: ["status"], where: { batchId: selected.id }, _count: true }),
      ])
    : [[], []];
  const countOf = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;

  const href = (overrides: Record<string, string | undefined>) => {
    const query = new URLSearchParams();
    const merged = { aktarim: selected?.id, durum: status, sayfa: sheet, ...overrides };
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value);
    return `/aktarim?${query.toString()}`;
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Eski Verilerin Aktarılması</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Muhasebedeki Excel&apos;den cariler (açılış bakiyeleriyle) ve ürünler (depo stoklarıyla) aktarılır.
          Aktarım tekrar çalıştırılabilir: değişmemiş satırlar atlanır, kayıtlar çoğalmaz.
        </p>
      </div>

      <UploadForm />

      {!selected && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
          Henüz aktarım yapılmadı. Yukarıdan Excel dosyasını yükleyin.
        </p>
      )}

      {selected && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Aktarım raporu</h2>
              <p className="text-xs text-slate-500">
                {selected.sourceFile} · {selected.startedBy.fullName} ·{" "}
                {selected.startedAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {batches.length > 1 && (
                <form className="flex items-center gap-2">
                  <label htmlFor="aktarim" className="text-xs text-slate-500">Geçmiş aktarımlar</label>
                  <select
                    id="aktarim"
                    name="aktarim"
                    defaultValue={selected.id}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900"
                  >
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.startedAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })} — {b.totalRows} satır
                      </option>
                    ))}
                  </select>
                  <button className="rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-700 hover:bg-slate-100">
                    Aç
                  </button>
                </form>
              )}
              <a
                href={`/api/import/report?batchId=${selected.id}&format=csv`}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 text-slate-700 hover:bg-slate-100"
              >
                CSV indir
              </a>
              <a
                href={`/api/import/report?batchId=${selected.id}&format=md`}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 text-slate-700 hover:bg-slate-100"
              >
                Markdown indir
              </a>
            </div>
          </div>

          {/* Durum sekmeleri: sayılar özet, tıklayınca o durumdaki satırlar listelenir. */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {STATUS_ORDER.map((s) => (
              <Link
                key={s}
                href={href({ durum: s })}
                className={`rounded-lg border bg-white p-3 ${s === status ? "border-slate-900" : "border-slate-200 hover:border-slate-400"}`}
              >
                <div className="text-2xl font-semibold tabular-nums text-slate-900">{countOf(s)}</div>
                <div className="text-xs text-slate-500">{STATUS_LABELS[s]}</div>
              </Link>
            ))}
          </div>

          <div className="flex gap-1 text-sm">
            {[undefined, "Cariler", "Ürünler"].map((s) => (
              <Link
                key={s ?? "hepsi"}
                href={href({ sayfa: s ?? "" })}
                className={`rounded-md px-3 py-1 ${sheet === s ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
              >
                {s ?? "Tümü"}
              </Link>
            ))}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Sayfa</th>
                  <th className="px-4 py-2 text-right">Satır</th>
                  <th className="px-4 py-2">Kayıt</th>
                  <th className="px-4 py-2">Durum</th>
                  <th className="px-4 py-2">Gerekçe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 align-top text-slate-800">
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      Bu durumda satır yok.
                    </td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2 text-slate-500">{row.sheetName}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-slate-500">{row.rowNumber}</td>
                    <td className="px-4 py-2">{row.sourceLabel}</td>
                    <td className="px-4 py-2">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[row.status]}`}>
                        {STATUS_LABELS[row.status]}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      {row.reasons.length > 0 ? (
                        <ul className="list-disc space-y-1 pl-4 text-slate-700">
                          {row.reasons.map((reason, i) => (
                            <li key={i}>{reason}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
