import Link from "next/link";
import { requirePage } from "@/lib/auth/rbac";
import { formatDate, formatMoney } from "@/components/ui";
import { ORDER_STATUS } from "@/components/sales-labels";
import type { OrderStatus } from "@/generated/prisma/client";
import { listOrders } from "@/server/sales/queries";
import { DispatchButton } from "./dispatch-button";
import { InvoiceButton } from "./invoice-button";

// Sevk edilebilir durumlar: onaylı veya kısmen sevk edilmiş.
const DISPATCHABLE = ["APPROVED", "PARTIALLY_SHIPPED"];

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tümü" },
  { value: "PENDING_RISK_APPROVAL", label: "Onay bekleyen" },
  { value: "APPROVED", label: "Onaylı (sevk bekleyen)" },
  { value: "PARTIALLY_SHIPPED", label: "Kısmi sevk" },
  { value: "FULLY_SHIPPED", label: "Tamamlanan" },
  { value: "REJECTED", label: "Reddedilen" },
  { value: "CANCELLED", label: "İptal" },
];

export default async function SiparislerPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  const { durum } = await searchParams;
  const session = await requirePage("/siparisler");
  const status = FILTERS.some((f) => f.value === durum && f.value) ? (durum as OrderStatus) : undefined;
  const [orders, pending] = await Promise.all([
    listOrders(session, status),
    session.role === "PATRON" ? listOrders(session, "PENDING_RISK_APPROVAL") : Promise.resolve([]),
  ]);
  const canCreate = ["SATISCI", "MUHASEBE", "PATRON"].includes(session.role);
  // Düğmeler sadece kolaylık; asıl yetki kontrolü ilgili API'lerdedir.
  const canDispatch = session.role === "DEPO" || session.role === "PATRON";
  const canInvoice = session.role === "MUHASEBE" || session.role === "PATRON";
  const showActions = canDispatch || canInvoice;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Siparişler</h1>
          <p className="mt-1 text-sm text-slate-500">
            {session.role === "SATISCI" ? "Yalnızca sizin girdiğiniz siparişler." : "Sipariş → irsaliye → fatura akışı."}
          </p>
        </div>
        {canCreate && (
          <Link href="/siparisler/yeni" className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800">
            Yeni sipariş
          </Link>
        )}
      </div>

      {pending.length > 0 && !status && (
        <Link href="/siparisler?durum=PENDING_RISK_APPROVAL" className="block rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 hover:bg-amber-100">
          <strong>{pending.length} sipariş</strong> risk limiti aşıldığı için onayınızı bekliyor →
        </Link>
      )}

      <div className="flex flex-wrap gap-1 text-sm">
        {FILTERS.map((f) => (
          <Link
            key={f.value}
            href={f.value ? `/siparisler?durum=${f.value}` : "/siparisler"}
            className={`rounded-md px-3 py-1 ${(status ?? "") === f.value ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Sipariş no</th>
              <th className="px-4 py-2">Tarih</th>
              <th className="px-4 py-2">Müşteri</th>
              <th className="px-4 py-2">Satışçı</th>
              <th className="px-4 py-2 text-right">Tutar (KDV dahil)</th>
              <th className="px-4 py-2">Sevk</th>
              <th className="px-4 py-2">Durum</th>
              {showActions && <th className="px-4 py-2 text-right">İşlem</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {orders.length === 0 && (
              <tr><td colSpan={showActions ? 8 : 7} className="px-4 py-6 text-center text-slate-500">Sipariş yok.</td></tr>
            )}
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-slate-50">
                <td className="px-4 py-2 font-mono text-xs"><Link href={`/siparisler/${o.id}`} className="hover:underline">{o.number}</Link></td>
                <td className="whitespace-nowrap px-4 py-2 text-slate-500">{formatDate(o.createdAt)}</td>
                <td className="px-4 py-2"><Link href={`/siparisler/${o.id}`} className="hover:underline">{o.party.name}</Link></td>
                <td className="px-4 py-2 text-slate-500">{o.salesperson.fullName}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(o.total)} ₺</td>
                <td className="px-4 py-2">
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full bg-indigo-500" style={{ width: `${o.shippedPercent}%` }} />
                  </div>
                </td>
                <td className="px-4 py-2">
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${ORDER_STATUS[o.status].tone}`}>
                    {ORDER_STATUS[o.status].label}
                  </span>
                </td>
                {showActions && (
                  <td className="px-4 py-2 text-right">
                    <div className="inline-flex gap-2">
                      {canDispatch && DISPATCHABLE.includes(o.status) && (
                        <DispatchButton orderId={o.id} canInvoice={session.role === "PATRON"} />
                      )}
                      {canInvoice && o.uninvoicedDispatches > 0 && (
                        <InvoiceButton orderId={o.id} count={o.uninvoicedDispatches} />
                      )}
                      {/* Muhasebe için: sevk edilmemiş siparişte neden düğme olmadığı belli olsun. */}
                      {canInvoice && !canDispatch && o.uninvoicedDispatches === 0 && DISPATCHABLE.includes(o.status) && (
                        <span className="text-xs text-slate-400">Sevkiyat bekleniyor</span>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
