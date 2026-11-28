"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UNIT_LABELS, formatMoney, postJson } from "@/components/ui";

type InvoiceInfo = {
  orderNumber: string;
  partyId: string;
  partyName: string;
  dispatches: {
    id: string;
    number: string;
    dispatchDate: string;
    warehouse: string;
    items: { name: string; quantity: string; salesUnit: string }[];
    total: string;
  }[];
};
type Issued = { invoiceId: string; number: string; grandTotal: string };

// Sipariş listesindeki "Faturala" düğmesi: faturalanmamış irsaliyeleri bir
// pencerede listeler; her biri tek tıkla faturalanır. Kesilen faturanın
// sayfasına (tahsilat girişi orada) doğrudan bağlantı verilir.
export function InvoiceButton({ orderId, count }: { orderId: string; count: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<InvoiceInfo | null>(null);
  const [issued, setIssued] = useState<Issued[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadInfo() {
    setError(null);
    try {
      const response = await fetch(`/api/orders/${orderId}/invoice-info`);
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Bilgi alınamadı.");
        return;
      }
      setInfo(data);
    } catch {
      setError("Sunucuya ulaşılamadı.");
    }
  }

  function openDialog() {
    setOpen(true);
    setInfo(null);
    setIssued([]);
    loadInfo();
  }

  async function invoice(dispatchId: string) {
    setBusyId(dispatchId);
    setError(null);
    const result = await postJson(`/api/dispatches/${dispatchId}/invoice`, {});
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setIssued((prev) => [...prev, result.data as unknown as Issued]);
    await loadInfo(); // kesilen irsaliye listeden düşer
    router.refresh(); // arkadaki listede düğme sayısı güncellenir
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        className="whitespace-nowrap rounded-md bg-emerald-700 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-800"
      >
        Faturala{count > 1 ? ` (${count})` : ""}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Faturalama"
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-16"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="w-full max-w-2xl rounded-lg bg-white p-5 text-left shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Faturalama {info && <span className="font-mono">{info.orderNumber}</span>}
                </h2>
                {info && <p className="text-sm text-slate-500">{info.partyName}</p>}
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Kapat" className="text-slate-400 hover:text-slate-700">✕</button>
            </div>

            {issued.map((inv) => (
              <div key={inv.invoiceId} role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-green-50 p-3 text-sm text-green-800">
                <span>
                  Fatura <strong className="font-mono">{inv.number}</strong> kesildi · {formatMoney(inv.grandTotal)} ₺. Cari borçlandırıldı.
                </span>
                <Link href={`/faturalar/${inv.invoiceId}`} className="rounded-md bg-green-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-green-800">
                  Faturayı aç ve tahsilat gir →
                </Link>
              </div>
            ))}

            {!info && !error && <p className="text-sm text-slate-500">Yükleniyor…</p>}
            {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}

            {info && info.dispatches.length === 0 && (
              <p className="text-sm text-slate-500">Faturalanmamış irsaliye kalmadı.</p>
            )}
            {info && info.dispatches.length > 0 && (
              <>
                <p className="mb-2 text-xs text-slate-500">
                  Her irsaliyeden bir fatura kesilir. Fiyat, iskonto ve KDV siparişten; miktar irsaliyeden gelir.
                </p>
                <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                  {info.dispatches.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                      <div>
                        <div>
                          <span className="font-mono">{d.number}</span>
                          <span className="text-slate-500"> · {new Date(d.dispatchDate).toLocaleDateString("tr-TR", { timeZone: "UTC" })} · {d.warehouse}</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {d.items.map((i) => `${Number(i.quantity).toLocaleString("tr-TR")} ${UNIT_LABELS[i.salesUnit] ?? i.salesUnit} ${i.name}`).join(" · ")}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-medium tabular-nums">{formatMoney(d.total)} ₺</span>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => invoice(d.id)}
                          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {busyId === d.id ? "Kesiliyor…" : "Faturayı kes"}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
