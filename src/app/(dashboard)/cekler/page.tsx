import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import Decimal from "decimal.js";
import { formatDate, formatMoney } from "@/components/ui";
import { CHECK_STATUS } from "@/components/sales-labels";
import { listChecks } from "@/server/sales/queries";
import { istanbulToday } from "@/server/fx/tcmb";
import { addDays } from "@/server/calc/order-calc";
import { CheckActions } from "./check-actions";

// Brif: "Çeklerin vadesi takip edilmeli." Portföydeki çekler vadeye göre
// sıralanır; vadesi geçenler kırmızı, önümüzdeki 7 gün içinde düşecekler sarı.
export default async function CeklerPage() {
  await requirePage("/cekler");
  const [checks, today] = [await listChecks(), istanbulToday()];
  const inAWeek = addDays(today, 7);
  const pending = checks.filter((c) => c.status === "PENDING");
  const sum = (list: typeof checks) => list.reduce((s, c) => s.plus(c.payment.amount.toString()), new Decimal(0));
  const overdue = pending.filter((c) => c.dueDate < today);
  const soon = pending.filter((c) => c.dueDate >= today && c.dueDate <= inAWeek);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Çek Portföyü</h1>
        <p className="mt-1 text-sm text-slate-500">Müşterilerden alınan çekler ve vadeleri. Karşılıksız çıkan çek tutarı cariye yeniden borç yazılır.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Portföyde ({pending.length} çek)</div>
          <div className="mt-1 text-lg font-semibold tabular-nums">{formatMoney(sum(pending))} ₺</div>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <div className="text-xs text-amber-800">7 gün içinde vadesi gelen ({soon.length})</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-amber-900">{formatMoney(sum(soon))} ₺</div>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <div className="text-xs text-red-700">Vadesi geçmiş, sonuçlanmamış ({overdue.length})</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-red-800">{formatMoney(sum(overdue))} ₺</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Vade</th>
              <th className="px-4 py-2">Müşteri</th>
              <th className="px-4 py-2">Banka / Çek no</th>
              <th className="px-4 py-2 text-right">Tutar</th>
              <th className="px-4 py-2">Durum</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {checks.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Portföyde çek yok.</td></tr>
            )}
            {checks.map((c) => {
              const isOverdue = c.status === "PENDING" && c.dueDate < today;
              const isSoon = c.status === "PENDING" && !isOverdue && c.dueDate <= inAWeek;
              return (
                <tr key={c.id} className={isOverdue ? "bg-red-50" : isSoon ? "bg-amber-50" : undefined}>
                  <td className={`whitespace-nowrap px-4 py-2 ${isOverdue ? "font-medium text-red-700" : ""}`}>{formatDate(c.dueDate)}</td>
                  <td className="px-4 py-2"><Link href={`/cari/${c.payment.party.id}`} className="hover:underline">{c.payment.party.name}</Link></td>
                  <td className="px-4 py-2 text-slate-600">{c.bankName} · {c.checkNumber}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(c.payment.amount)} ₺</td>
                  <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CHECK_STATUS[c.status].tone}`}>{CHECK_STATUS[c.status].label}</span></td>
                  <td className="px-4 py-2 text-right">{c.status === "PENDING" && <CheckActions checkId={c.id} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
