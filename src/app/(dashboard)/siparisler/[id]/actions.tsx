"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS, UNIT_LABELS, postJson } from "@/components/ui";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(url: string, body: unknown, onOk?: (data: Record<string, unknown>) => void) {
    setBusy(true);
    setError(null);
    const result = await postJson(url, body);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onOk?.(result.data);
    router.refresh();
  }
  return { busy, error, run };
}

export function RiskDecision({ orderId }: { orderId: string }) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  return (
    <div className="space-y-2">
      <input aria-label="Karar notu" placeholder="Not (isteğe bağlı), örn. 'önce tahsilat'" value={note} onChange={(e) => setNote(e.target.value)} className={INPUT_CLASS} />
      <div className="flex gap-2">
        <button disabled={busy} onClick={() => run(`/api/orders/${orderId}/risk-decision`, { decision: "APPROVED", note })} className="rounded-md bg-green-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50">
          Onayla
        </button>
        <button disabled={busy} onClick={() => run(`/api/orders/${orderId}/risk-decision`, { decision: "REJECTED", note })} className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
          Reddet
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

export function CancelOrder({ orderId }: { orderId: string }) {
  const { busy, error, run } = useAction();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="text-right">
      {confirming ? (
        <span className="inline-flex items-center gap-2 text-sm">
          Sipariş iptal edilsin mi?
          <button disabled={busy} onClick={() => run(`/api/orders/${orderId}/cancel`, {})} className="rounded-md bg-red-600 px-2 py-1 text-white">Evet, iptal et</button>
          <button onClick={() => setConfirming(false)} className="rounded-md border border-slate-300 px-2 py-1">Vazgeç</button>
        </span>
      ) : (
        <button onClick={() => setConfirming(true)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100">Siparişi iptal et</button>
      )}
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}

export function InvoiceDispatch({ dispatchId }: { dispatchId: string }) {
  const { busy, error, run } = useAction();
  return (
    <span>
      <button disabled={busy} onClick={() => run(`/api/dispatches/${dispatchId}/invoice`, {})} className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50">
        {busy ? "Kesiliyor…" : "Faturala"}
      </button>
      {error && <span className="ml-2 text-xs text-red-600">{error}</span>}
    </span>
  );
}

type PendingItem = { id: string; name: string; salesUnit: string; remaining: string };

export function DispatchForm({
  orderId,
  items,
  warehouses,
  stockByItem,
  canInvoice,
  onDone,
}: {
  orderId: string;
  items: PendingItem[];
  warehouses: { id: string; name: string }[];
  stockByItem: Record<string, Record<string, string>>;
  canInvoice: boolean;
  // Sevkiyat başarıyla kaydedilince çağrılır (listedeki pencere bunu kullanarak
  // kalan miktarları yeniden yükler).
  onDone?: (message: string) => void;
}) {
  const { busy, error, run } = useAction();
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  // Varsayılan: kalan miktarın tamamı. Kısmi sevkiyat için kullanıcı düşürür (örn. 100 → 60).
  const [quantities, setQuantities] = useState<Record<string, string>>(Object.fromEntries(items.map((i) => [i.id, i.remaining])));
  const [result, setResult] = useState<string | null>(null);

  function dispatch(invoiceNow: boolean) {
    setResult(null);
    run(
      `/api/orders/${orderId}/dispatches`,
      { warehouseId, invoiceNow, lines: items.map((i) => ({ orderItemId: i.id, quantity: quantities[i.id] || "0" })) },
      (data) => {
        const message = `İrsaliye ${data.dispatchNumber} oluşturuldu${data.invoiceNumber ? `, fatura ${data.invoiceNumber} kesildi` : ""}.`;
        setResult(message);
        onDone?.(message);
      },
    );
  }

  return (
    <form
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        dispatch(false);
      }}
      className="space-y-3"
    >
      <div className="max-w-xs">
        <label htmlFor="df-wh" className={LABEL_CLASS}>Çıkış deposu</label>
        <select id="df-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={INPUT_CLASS}>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr><th className="py-1">Ürün</th><th className="py-1 text-right">Kalan</th><th className="py-1 text-right">Depoda</th><th className="w-40 py-1">Bu sevkiyatta</th></tr>
        </thead>
        <tbody>
          {items.map((i) => {
            const inStock = Number(stockByItem[i.id]?.[warehouseId] ?? 0);
            const wanted = Number((quantities[i.id] || "0").replace(",", "."));
            return (
              <tr key={i.id} className="border-t border-slate-100">
                <td className="py-1.5">{i.name}</td>
                <td className="py-1.5 text-right tabular-nums">{i.remaining} {UNIT_LABELS[i.salesUnit]}</td>
                <td className={`py-1.5 text-right tabular-nums ${wanted > inStock ? "font-medium text-red-600" : "text-slate-500"}`}>
                  {inStock.toLocaleString("tr-TR")} {UNIT_LABELS[i.salesUnit]}
                </td>
                <td className="py-1.5">
                  <input aria-label={`${i.name} sevk miktarı`} inputMode="decimal" value={quantities[i.id]} onChange={(e) => setQuantities((q) => ({ ...q, [i.id]: e.target.value }))} className={INPUT_CLASS} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className={BUTTON_CLASS}>{busy ? "İşleniyor…" : "İrsaliye oluştur (sevk et)"}</button>
        {canInvoice && (
          <button type="button" disabled={busy} onClick={() => dispatch(true)} className="rounded-md border border-slate-900 px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-50">
            Sevk et ve faturala
          </button>
        )}
      </div>
      {result && <p role="status" className="text-sm text-green-700">{result}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
