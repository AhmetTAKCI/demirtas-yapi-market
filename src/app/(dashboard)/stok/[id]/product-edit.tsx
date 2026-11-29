"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS } from "@/components/ui";
import { saveJson } from "@/components/save-json";

type Values = { name: string; vatRate: number; criticalStockLevel: string; listPrice: string; costPrice: string; isActive: boolean };

export function ProductEdit({ id, initial, readOnly, salesUnit, baseUnit }: { id: string; initial: Values; readOnly: boolean; salesUnit: string; baseUnit: string }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const error = await saveJson(`/api/products/${id}`, "PATCH", form);
    setMessage(error ? { ok: false, text: error } : { ok: true, text: "Kaydedildi." });
    if (!error) router.refresh();
  }
  const number = (key: "criticalStockLevel" | "listPrice" | "costPrice", label: string) => (
    <div>
      <label htmlFor={`pe-${key}`} className={LABEL_CLASS}>{label}</label>
      <input id={`pe-${key}`} inputMode="decimal" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={INPUT_CLASS} />
    </div>
  );

  return (
    <form onSubmit={submit}>
      <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-3"><label htmlFor="pe-name" className={LABEL_CLASS}>Ürün adı</label><input id="pe-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={INPUT_CLASS} /></div>
        <div>
          <label htmlFor="pe-vat" className={LABEL_CLASS}>KDV</label>
          <select id="pe-vat" value={form.vatRate} onChange={(e) => setForm({ ...form, vatRate: Number(e.target.value) })} className={INPUT_CLASS}><option value={20}>%20</option><option value={10}>%10</option><option value={1}>%1</option></select>
        </div>
        {number("listPrice", `Satış fiyatı / ${salesUnit} (KDV hariç)`)}
        {number("costPrice", `Maliyet / ${salesUnit} (KDV hariç)`)}
        {number("criticalStockLevel", `Kritik stok (${baseUnit})`)}
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />Aktif</label>
        {!readOnly && <div className="flex items-center gap-4 lg:col-span-4"><button className={BUTTON_CLASS}>Kaydet</button>{message && <p role="status" className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}</div>}
      </fieldset>
    </form>
  );
}
