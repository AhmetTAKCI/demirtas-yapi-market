import Link from "next/link";
import { notFound } from "next/navigation";
import Decimal from "decimal.js";
import { requirePage } from "@/lib/auth/rbac";
import { formatDate, formatMoney, UNIT_LABELS } from "@/components/ui";
import { ORDER_STATUS } from "@/components/sales-labels";
import { getOrderDetail } from "@/server/sales/queries";
import { CancelOrder, DispatchForm, InvoiceDispatch, RiskDecision } from "./actions";

export default async function SiparisDetayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requirePage("/siparisler");
  // Satışçı başkasının siparişini açarsa servis 403 fırlatır; burada 404 gibi davranırız.
  const detail = await getOrderDetail(id, session).catch(() => null);
  if (!detail) notFound();
  const { order, totals, warehouses, stockByItem } = detail;
  const role = session.role;
  const status = ORDER_STATUS[order.status];

  const pendingItems = order.items
    .filter((i) => i.shippedQuantity.lt(i.quantity))
    .map((i) => ({ id: i.id, name: i.product.name, salesUnit: i.product.salesUnit, remaining: new Decimal(i.quantity.toString()).minus(i.shippedQuantity.toString()).toString() }));

  const canDispatch = (role === "DEPO" || role === "PATRON") && ["APPROVED", "PARTIALLY_SHIPPED"].includes(order.status) && pendingItems.length > 0;
  const canInvoice = role === "MUHASEBE" || role === "PATRON";
  const canCancel = order.dispatchNotes.length === 0 && (
    (["PATRON", "MUHASEBE"].includes(role) && ["PENDING_RISK_APPROVAL", "APPROVED"].includes(order.status)) ||
    (role === "SATISCI" && order.status === "PENDING_RISK_APPROVAL")
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/siparisler" className="text-sm text-slate-500 hover:underline">‹ Siparişler</Link>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-xl font-semibold text-slate-900">
            <span className="font-mono">{order.number}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${status.tone}`}>{status.label}</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {["PATRON", "MUHASEBE"].includes(role) ? <Link href={`/cari/${order.partyId}`} className="hover:underline">{order.party.name}</Link> : order.party.name}
            {" · "}Satışçı: {order.salesperson.fullName}
            {order.createdBy.fullName !== order.salesperson.fullName && ` (giren: ${order.createdBy.fullName})`}
            {" · "}{formatDate(order.createdAt)}
            {" · "}Vade: {order.paymentTermDays === 0 ? "peşin" : `${order.paymentTermDays} gün`}
          </p>
          {order.note && <p className="mt-1 text-sm text-slate-600">Not: {order.note}</p>}
        </div>
        {canCancel && <CancelOrder orderId={order.id} />}
      </div>

      {order.riskApproval && (
        <section className={`rounded-lg border p-4 ${order.riskApproval.status === "PENDING" ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white"}`}>
          <h2 className="text-sm font-semibold text-slate-900">Risk limiti onayı</h2>
          <p className="mt-1 text-sm text-slate-700">
            Sipariş girildiğinde riskteki tutar <strong>{formatMoney(order.riskApproval.exposureAtRequest)} ₺</strong> olacaktı;
            müşterinin limiti <strong>{formatMoney(order.riskApproval.limitAtRequest)} ₺</strong>.
          </p>
          {order.riskApproval.status === "PENDING" ? (
            role === "PATRON" ? <div className="mt-3 max-w-md"><RiskDecision orderId={order.id} /></div> : <p className="mt-2 text-sm text-amber-800">Patron onayı bekleniyor; onaylanmadan sevk edilemez.</p>
          ) : (
            <p className="mt-2 text-sm text-slate-600">
              {order.riskApproval.status === "APPROVED" ? "Onaylandı" : "Reddedildi"} — {order.riskApproval.decidedBy?.fullName}, {formatDate(order.riskApproval.decidedAt)}
              {order.riskApproval.decisionNote && `: “${order.riskApproval.decisionNote}”`}
            </p>
          )}
        </section>
      )}

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Ürün</th>
              <th className="px-4 py-2 text-right">Sipariş</th>
              <th className="px-4 py-2 text-right">Sevk edilen</th>
              <th className="px-4 py-2 text-right">Kalan</th>
              <th className="px-4 py-2 text-right">Birim fiyat</th>
              <th className="px-4 py-2 text-right">İsk.</th>
              <th className="px-4 py-2 text-right">KDV</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {order.items.map((i) => {
              const unit = UNIT_LABELS[i.product.salesUnit];
              const remaining = new Decimal(i.quantity.toString()).minus(i.shippedQuantity.toString());
              return (
                <tr key={i.id}>
                  <td className="px-4 py-2">{i.product.name} <span className="font-mono text-xs text-slate-400">{i.product.code}</span></td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{Number(i.quantity).toLocaleString("tr-TR")} {unit}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{Number(i.shippedQuantity).toLocaleString("tr-TR")} {unit}</td>
                  <td className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${remaining.gt(0) ? "font-medium" : "text-slate-400"}`}>{remaining.toNumber().toLocaleString("tr-TR")} {unit}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(i.unitPrice)} ₺</td>
                  <td className="px-4 py-2 text-right tabular-nums">%{Number(i.lineDiscountPercent)}</td>
                  <td className="px-4 py-2 text-right">%{i.vatRate}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-slate-50 text-sm">
            <tr><td colSpan={6} className="px-4 py-1 text-right text-slate-500">İskonto (satır + genel %{Number(order.generalDiscountPercent)})</td><td className="whitespace-nowrap px-4 py-1 text-right tabular-nums">− {formatMoney(totals.totalDiscount)} ₺</td></tr>
            <tr><td colSpan={6} className="px-4 py-1 text-right text-slate-500">KDV</td><td className="whitespace-nowrap px-4 py-1 text-right tabular-nums">{formatMoney(totals.totalVat)} ₺</td></tr>
            <tr className="font-semibold"><td colSpan={6} className="px-4 py-2 text-right">Sipariş toplamı</td><td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(totals.grandTotal)} ₺</td></tr>
          </tfoot>
        </table>
      </section>

      {canDispatch && (
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Sevkiyat (irsaliye)</h2>
          <p className="mb-3 text-xs text-slate-500">
            Kısmi sevkiyat için miktarı düşürün (örn. 100 torbanın 60&apos;ı). Stok irsaliye anında düşer.
          </p>
          <DispatchForm orderId={order.id} items={pendingItems} warehouses={warehouses.map((w) => ({ id: w.id, name: w.name }))} stockByItem={stockByItem} canInvoice={canInvoice} />
        </section>
      )}

      <section className="rounded-lg border border-slate-200 bg-white">
        <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">İrsaliyeler ve faturalar</h2>
        {order.dispatchNotes.length === 0 ? (
          <p className="px-4 py-4 text-sm text-slate-500">Henüz sevkiyat yapılmadı.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {order.dispatchNotes.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div>
                  <span className="font-mono">{d.number}</span>
                  <span className="text-slate-500"> · {formatDate(d.dispatchDate)} · {d.warehouse.name} · {d.createdBy.fullName}</span>
                  <div className="text-xs text-slate-500">
                    {d.items.map((it) => `${Number(it.quantity).toLocaleString("tr-TR")} ${UNIT_LABELS[it.product.salesUnit]} ${it.product.name}`).join(" · ")}
                  </div>
                </div>
                {d.invoice ? (
                  canInvoice ? (
                    <Link href={`/faturalar/${d.invoice.id}`} className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800 hover:underline">
                      Fatura {d.invoice.number} · {formatMoney(d.invoice.grandTotal)} ₺
                    </Link>
                  ) : (
                    <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800">Faturalandı</span>
                  )
                ) : canInvoice ? (
                  <InvoiceDispatch dispatchId={d.id} />
                ) : (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">Fatura bekliyor</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
