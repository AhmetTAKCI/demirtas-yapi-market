import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import { notFound } from "next/navigation";
import Decimal from "decimal.js";
import { formatDate, formatMoney, UNIT_LABELS } from "@/components/ui";
import { PAYMENT_METHOD, CHECK_STATUS } from "@/components/sales-labels";
import { PaymentForm } from "@/components/payment-form";
import { getInvoiceDetail } from "@/server/sales/queries";
import { istanbulToday } from "@/server/fx/tcmb";

export default async function FaturaDetayPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("/faturalar");
  const { id } = await params;
  const detail = await getInvoiceDetail(id);
  if (!detail) notFound();
  const { invoice, vatBreakdown } = detail;

  const paid = invoice.payments.reduce((s, p) => s.plus(p.amount.toString()), new Decimal(0));
  const remaining = Decimal.max(new Decimal(invoice.grandTotal.toString()).minus(paid), 0);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/faturalar" className="text-sm text-slate-500 hover:underline">‹ Faturalar</Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">Fatura <span className="font-mono">{invoice.number}</span></h1>
        <p className="mt-1 text-sm text-slate-500">
          <Link href={`/cari/${invoice.partyId}`} className="hover:underline">{invoice.party.name}</Link>
          {invoice.party.taxId && ` · VKN/TCKN ${invoice.party.taxId}`}
          {" · "}Tarih {formatDate(invoice.invoiceDate)} · Vade {formatDate(invoice.dueDate)}
          {invoice.dispatchNote && (
            <>
              {" · "}İrsaliye {invoice.dispatchNote.number} ·{" "}
              <Link href={`/siparisler/${invoice.dispatchNote.order.id}`} className="hover:underline">Sipariş {invoice.dispatchNote.order.number}</Link>
            </>
          )}
          {" · "}Kesen: {invoice.createdBy.fullName}
        </p>
        <a href={`/api/invoices/${invoice.id}/xml`} className="mt-3 inline-block rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
          e-Fatura XML indir (UBL-TR 1.2)
        </a>
      </div>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Ürün</th>
              <th className="px-4 py-2 text-right">Miktar</th>
              <th className="px-4 py-2 text-right">Birim fiyat</th>
              <th className="px-4 py-2 text-right">Satır isk.</th>
              <th className="px-4 py-2 text-right">Matrah</th>
              <th className="px-4 py-2 text-right">KDV</th>
              <th className="px-4 py-2 text-right">KDV tutarı</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {invoice.lines.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2">{l.product.name} <span className="font-mono text-xs text-slate-400">{l.product.code}</span></td>
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{Number(l.quantity).toLocaleString("tr-TR")} {UNIT_LABELS[l.product.salesUnit]}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(l.unitPrice)} ₺</td>
                <td className="px-4 py-2 text-right tabular-nums">%{Number(l.lineDiscountPercent)}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(l.lineNetAmount)} ₺</td>
                <td className="px-4 py-2 text-right">%{l.vatRate}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(l.lineVatAmount)} ₺</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* KDV dökümü: brif "aynı faturada farklı KDV oranları" — her oranın matrahı ve KDV'si ayrı. */}
        <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <h2 className="mb-2 font-semibold text-slate-900">KDV dökümü</h2>
          <table className="w-full">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-1">Oran</th><th className="py-1 text-right">Matrah</th><th className="py-1 text-right">KDV</th></tr></thead>
            <tbody>
              {vatBreakdown.map((v) => (
                <tr key={v.rate} className="border-t border-slate-100">
                  <td className="py-1">%{v.rate}</td>
                  <td className="py-1 text-right tabular-nums">{formatMoney(v.base)} ₺</td>
                  <td className="py-1 text-right tabular-nums">{formatMoney(v.vat)} ₺</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <dl className="space-y-1">
            <div className="flex justify-between"><dt className="text-slate-500">Brüt tutar</dt><dd className="tabular-nums">{formatMoney(invoice.subtotalBeforeDiscount)} ₺</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Toplam iskonto (satır + genel %{Number(invoice.generalDiscountPercent)})</dt><dd className="tabular-nums">− {formatMoney(invoice.totalDiscount)} ₺</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Toplam KDV</dt><dd className="tabular-nums">{formatMoney(invoice.totalVat)} ₺</dd></div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold"><dt>Genel toplam</dt><dd className="tabular-nums">{formatMoney(invoice.grandTotal)} ₺</dd></div>
            <div className="flex justify-between text-slate-500"><dt>Bu faturaya bağlı tahsilat</dt><dd className="tabular-nums">{formatMoney(paid)} ₺</dd></div>
          </dl>
        </section>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Tahsilatlar</h2>
        {invoice.payments.length > 0 && (
          <ul className="mb-4 divide-y divide-slate-100 text-sm">
            {invoice.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{formatDate(p.paidAt)} · {PAYMENT_METHOD[p.method]}{p.check && ` · ${p.check.bankName} ${p.check.checkNumber}, vade ${formatDate(p.check.dueDate)}`}</span>
                <span className="flex items-center gap-2">
                  {p.check && <span className={`rounded-full px-2 py-0.5 text-xs ${CHECK_STATUS[p.check.status].tone}`}>{CHECK_STATUS[p.check.status].label}</span>}
                  <span className="tabular-nums">{formatMoney(p.amount)} ₺</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <PaymentForm
          partyId={invoice.partyId}
          invoiceId={invoice.id}
          defaultAmount={remaining.gt(0) ? remaining.toFixed(2) : ""}
          today={istanbulToday().toISOString().slice(0, 10)}
        />
      </section>
    </div>
  );
}
