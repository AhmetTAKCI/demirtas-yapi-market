import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import Decimal from "decimal.js";
import { formatDate, formatMoney } from "@/components/ui";
import { listInvoices } from "@/server/sales/queries";
import { istanbulToday } from "@/server/fx/tcmb";

export default async function FaturalarPage() {
  await requirePage("/faturalar");
  const [invoices, today] = [await listInvoices(), istanbulToday()];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Faturalar</h1>
        <p className="mt-1 text-sm text-slate-500">
          Faturalar siparişin irsaliyesinden kesilir (Siparişler ekranı). Numara biçimi GİB e-Fatura uyumludur.
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Fatura no</th>
              <th className="px-4 py-2">Tarih</th>
              <th className="px-4 py-2">Vade</th>
              <th className="px-4 py-2">Müşteri</th>
              <th className="px-4 py-2 text-right">KDV</th>
              <th className="px-4 py-2 text-right">Toplam</th>
              <th className="px-4 py-2 text-right">Bağlı tahsilat</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {invoices.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">Henüz fatura yok.</td></tr>
            )}
            {invoices.map((inv) => {
              const paid = inv.payments.reduce((s, p) => s.plus(p.amount.toString()), new Decimal(0));
              const overdue = inv.dueDate < today && paid.lt(inv.grandTotal.toString());
              return (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-mono text-xs"><Link href={`/faturalar/${inv.id}`} className="hover:underline">{inv.number}</Link></td>
                  <td className="whitespace-nowrap px-4 py-2">{formatDate(inv.invoiceDate)}</td>
                  <td className={`whitespace-nowrap px-4 py-2 ${overdue ? "font-medium text-red-700" : "text-slate-500"}`}>{formatDate(inv.dueDate)}</td>
                  <td className="px-4 py-2"><Link href={`/cari/${inv.party.id}`} className="hover:underline">{inv.party.name}</Link></td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatMoney(inv.totalVat)} ₺</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right font-medium tabular-nums">{formatMoney(inv.grandTotal)} ₺</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-slate-500">{paid.isZero() ? "—" : `${formatMoney(paid)} ₺`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
