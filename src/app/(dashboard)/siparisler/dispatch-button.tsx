"use client";

import { useEffect, useState } from "react";
import { DispatchForm } from "./[id]/actions";

type DispatchInfo = {
  orderNumber: string;
  partyName: string;
  pendingItems: { id: string; name: string; salesUnit: string; remaining: string }[];
  warehouses: { id: string; name: string }[];
  stockByItem: Record<string, Record<string, string>>;
};

// Sipariş listesindeki "Sevk et" düğmesi: detay sayfasına gitmeden, listenin
// üzerinde açılan pencerede sevkiyat formunu gösterir. Form, detay sayfasındaki
// DispatchForm'un aynısıdır (aynı kurallar, aynı API).
export function DispatchButton({ orderId, canInvoice }: { orderId: string; canInvoice: boolean }) {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<DispatchInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function loadInfo() {
    setInfo(null);
    setError(null);
    try {
      const response = await fetch(`/api/orders/${orderId}/dispatch-info`);
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Sipariş bilgisi alınamadı.");
        return;
      }
      setInfo(data);
    } catch {
      setError("Sunucuya ulaşılamadı.");
    }
  }

  function openDialog() {
    setOpen(true);
    setSuccess(null);
    loadInfo();
  }

  // Esc tuşu pencereyi kapatır.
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
        className="whitespace-nowrap rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800"
      >
        Sevk et
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sevkiyat"
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-16"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="w-full max-w-3xl rounded-lg bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Sevkiyat {info && <span className="font-mono">{info.orderNumber}</span>}
                </h2>
                {info && <p className="text-sm text-slate-500">{info.partyName}</p>}
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Kapat" className="text-slate-400 hover:text-slate-700">✕</button>
            </div>

            {success && <p role="status" className="mb-3 rounded-md bg-green-50 p-2 text-sm text-green-800">{success}</p>}
            {!info && !error && <p className="text-sm text-slate-500">Yükleniyor…</p>}
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            {info && info.pendingItems.length === 0 && (
              <p className="text-sm text-slate-500">Bu siparişin sevk edilecek kalemi kalmadı.</p>
            )}
            {info && info.pendingItems.length > 0 && (
              <>
                <p className="mb-3 text-xs text-slate-500">
                  Kısmi sevkiyat için miktarı düşürün (örn. 100 torbanın 60&apos;ı). Stok irsaliye anında düşer.
                </p>
                <DispatchForm
                  orderId={orderId}
                  items={info.pendingItems}
                  warehouses={info.warehouses}
                  stockByItem={info.stockByItem}
                  canInvoice={canInvoice}
                  // Başarılı sevkiyattan sonra kalan miktarları ve stokları yeniden yükle;
                  // sipariş tamamlandıysa "kalem kalmadı" mesajı görünür.
                  onDone={(message) => {
                    setSuccess(message);
                    loadInfo();
                  }}
                />
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
