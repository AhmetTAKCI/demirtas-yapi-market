import Link from "next/link";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/auth/rbac";

// Brif (Modül 01): "İşlem kaydı: kim, neyi, ne zaman ekledi, değiştirdi veya sildi."
const PAGE_SIZE = 50;
const ACTIONS: Record<string, string> = {
  LOGIN: "Giriş", LOGOUT: "Çıkış", USER_CREATE: "Kullanıcı ekledi", USER_UPDATE: "Kullanıcı değiştirdi",
  USER_PASSWORD_RESET: "Parola sıfırladı", PARTY_CREATE: "Cari ekledi", PARTY_UPDATE: "Cari değiştirdi",
  PRODUCT_CREATE: "Ürün ekledi", PRODUCT_UPDATE: "Ürün değiştirdi", STOCK_IN: "Mal girişi",
  STOCK_TRANSFER: "Depo transferi", STOCK_COUNT_ADJUST: "Sayım düzeltmesi", ORDER_CREATE: "Sipariş girdi",
  ORDER_CANCEL: "Sipariş iptal etti", ORDER_RISK_APPROVE: "Risk onayı verdi", ORDER_RISK_REJECT: "Risk onayını reddetti",
  DISPATCH_CREATE: "İrsaliye kesti", INVOICE_CREATE: "Fatura kesti", PAYMENT_CREATE: "Tahsilat girdi",
  CHECK_CLEARED: "Çeki tahsil etti", CHECK_BOUNCED: "Çeki karşılıksız işaretledi", LEGACY_IMPORT: "Veri aktardı",
  FX_RATE_REFRESH: "Kuru güncelledi",
};

// Öncesi/sonrası kayıtlarından yalnız DEĞİŞEN alanlar.
function changes(before: unknown, after: unknown) {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  return [...new Set([...Object.keys(b), ...Object.keys(a)])]
    .filter((k) => k !== "updatedAt" && JSON.stringify(b[k]) !== JSON.stringify(a[k]))
    .map((k) => ({ key: k, from: b[k], to: a[k] }));
}
const show = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default async function IslemKaydiPage({ searchParams }: { searchParams: Promise<{ kisi?: string; islem?: string; sayfa?: string }> }) {
  await requirePage("/islem-kaydi");
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(sp.sayfa)) || 1);
  const where = { ...(sp.kisi ? { userId: sp.kisi } : {}), ...(sp.islem ? { action: sp.islem } : {}) };
  const [rows, total, users] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { user: { select: { fullName: true } } } }),
    db.auditLog.count({ where }),
    db.user.findMany({ orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: number) => `/islem-kaydi?${new URLSearchParams({ ...(sp.kisi ? { kisi: sp.kisi } : {}), ...(sp.islem ? { islem: sp.islem } : {}), sayfa: String(p) })}`;
  const select = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">İşlem Kaydı</h1>
        <p className="mt-1 text-sm text-slate-500">Kim, neyi, ne zaman yaptı. Kayıtlar ekrandan değiştirilemez ve silinemez.</p>
      </div>
      <form className="flex flex-wrap items-end gap-2">
        <select name="kisi" aria-label="Kişi" defaultValue={sp.kisi ?? ""} className={select}><option value="">Herkes</option>{users.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}</select>
        <select name="islem" aria-label="İşlem" defaultValue={sp.islem ?? ""} className={select}><option value="">Tüm işlemler</option>{Object.entries(ACTIONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button className="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white">Süz</button>
      </form>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">Zaman</th><th className="px-4 py-2">Kişi</th><th className="px-4 py-2">İşlem</th><th className="px-4 py-2">Değişiklik</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 align-top text-slate-800">
            {rows.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">Kayıt yok.</td></tr>}
            {rows.map((r) => {
              const diff = changes(r.beforeJson, r.afterJson);
              return (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-500">{r.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</td>
                  <td className="whitespace-nowrap px-4 py-2">{r.user.fullName}</td>
                  <td className="whitespace-nowrap px-4 py-2">{ACTIONS[r.action] ?? r.action}</td>
                  <td className="px-4 py-2">
                    {diff.length === 0 ? <span className="text-slate-400">—</span> : (
                      <details>
                        <summary className="cursor-pointer text-slate-600">{diff.length} alan</summary>
                        <ul className="mt-1 space-y-0.5 break-all text-xs text-slate-600">
                          {diff.map((d) => <li key={d.key}><strong>{d.key}</strong>: {r.beforeJson ? `${show(d.from)} → ` : ""}{show(d.to)}</li>)}
                        </ul>
                      </details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3 text-sm text-slate-600">
        <span>{total} kayıt · Sayfa {page} / {pages}</span>
        {page > 1 && <Link href={href(page - 1)} className="hover:underline">‹ Önceki</Link>}
        {page < pages && <Link href={href(page + 1)} className="hover:underline">Sonraki ›</Link>}
      </div>
    </div>
  );
}
