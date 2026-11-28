"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS, UNIT_LABELS, postJson } from "@/components/ui";

const UNITS = Object.keys(UNIT_LABELS);

const EMPTY = {
  code: "",
  name: "",
  vatRate: "20",
  baseUnit: "KG",
  salesUnit: "KG",
  unitsPerSalesUnit: "1",
  purchaseUnit: "",
  unitsPerPurchaseUnit: "",
  criticalStockLevel: "0",
  listPrice: "",
  costPrice: "",
};

// Yeni ürün kartı. Varsayılan olarak kapalı (detay/özet) gelir; stok
// ekranının asıl işi stok hareketleri olduğu için formu öne çıkarmıyoruz.
export function ProductForm() {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const set = (field: keyof typeof EMPTY) => (value: string) =>
    setForm((prev) => ({ ...prev, [field]: value }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setIsSubmitting(true);

    const result = await postJson("/api/products", {
      ...form,
      vatRate: Number(form.vatRate),
      unitsPerSalesUnit: form.salesUnit !== form.baseUnit ? form.unitsPerSalesUnit : "1",
      // Alış birimi seçilmediyse ikisi de null gider (sunucu ikisinin birlikte
      // girilmesini zorunlu tutuyor).
      purchaseUnit: form.purchaseUnit || null,
      unitsPerPurchaseUnit: form.purchaseUnit ? form.unitsPerPurchaseUnit : null,
      listPrice: form.listPrice || "0",
      costPrice: form.costPrice || "0",
    });

    setIsSubmitting(false);
    if (!result.ok) {
      setMessage({ kind: "error", text: result.error });
      return;
    }
    setMessage({ kind: "ok", text: `${form.name} eklendi.` });
    setForm(EMPTY);
    router.refresh();
  }

  const salesDiffers = form.salesUnit !== form.baseUnit;

  return (
    <details className="rounded-lg border border-slate-200 bg-white p-5">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">Yeni ürün ekle</summary>

      <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="pf-code" className={LABEL_CLASS}>Ürün kodu</label>
          <input id="pf-code" required value={form.code} onChange={(e) => set("code")(e.target.value)} className={INPUT_CLASS} />
        </div>
        <div className="lg:col-span-2">
          <label htmlFor="pf-name" className={LABEL_CLASS}>Ürün adı</label>
          <input id="pf-name" required value={form.name} onChange={(e) => set("name")(e.target.value)} className={INPUT_CLASS} />
        </div>
        <div>
          <label htmlFor="pf-vat" className={LABEL_CLASS}>KDV oranı</label>
          <select id="pf-vat" value={form.vatRate} onChange={(e) => set("vatRate")(e.target.value)} className={INPUT_CLASS}>
            <option value="20">%20</option>
            <option value="10">%10</option>
            <option value="1">%1</option>
          </select>
        </div>

        <div>
          <label htmlFor="pf-base" className={LABEL_CLASS}>Stok birimi (temel)</label>
          <select id="pf-base" value={form.baseUnit} onChange={(e) => set("baseUnit")(e.target.value)} className={INPUT_CLASS}>
            {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="pf-sales" className={LABEL_CLASS}>Satış birimi</label>
          <select id="pf-sales" value={form.salesUnit} onChange={(e) => set("salesUnit")(e.target.value)} className={INPUT_CLASS}>
            {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="pf-salesfactor" className={LABEL_CLASS}>
            1 {UNIT_LABELS[form.salesUnit]} = kaç {UNIT_LABELS[form.baseUnit]}?
          </label>
          <input
            id="pf-salesfactor"
            inputMode="decimal"
            required
            disabled={!salesDiffers}
            value={salesDiffers ? form.unitsPerSalesUnit : "1"}
            onChange={(e) => set("unitsPerSalesUnit")(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label htmlFor="pf-critical" className={LABEL_CLASS}>
            Kritik stok ({UNIT_LABELS[form.baseUnit]})
          </label>
          <input id="pf-critical" inputMode="decimal" value={form.criticalStockLevel} onChange={(e) => set("criticalStockLevel")(e.target.value)} className={INPUT_CLASS} />
        </div>

        <div>
          <label htmlFor="pf-purchase" className={LABEL_CLASS}>Alış birimi (isteğe bağlı)</label>
          <select id="pf-purchase" value={form.purchaseUnit} onChange={(e) => set("purchaseUnit")(e.target.value)} className={INPUT_CLASS}>
            <option value="">— Yok —</option>
            {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="pf-purchasefactor" className={LABEL_CLASS}>
            {form.purchaseUnit ? `1 ${UNIT_LABELS[form.purchaseUnit]} = kaç ${UNIT_LABELS[form.baseUnit]}?` : "Alış çevrim katsayısı"}
          </label>
          <input
            id="pf-purchasefactor"
            inputMode="decimal"
            required={Boolean(form.purchaseUnit)}
            disabled={!form.purchaseUnit}
            value={form.unitsPerPurchaseUnit}
            onChange={(e) => set("unitsPerPurchaseUnit")(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label htmlFor="pf-list" className={LABEL_CLASS}>
            Satış fiyatı / {UNIT_LABELS[form.salesUnit]} (KDV hariç)
          </label>
          <input id="pf-list" inputMode="decimal" value={form.listPrice} onChange={(e) => set("listPrice")(e.target.value)} className={INPUT_CLASS} />
        </div>
        <div>
          <label htmlFor="pf-cost" className={LABEL_CLASS}>
            Maliyet / {UNIT_LABELS[form.salesUnit]} (KDV hariç)
          </label>
          <input id="pf-cost" inputMode="decimal" value={form.costPrice} onChange={(e) => set("costPrice")(e.target.value)} className={INPUT_CLASS} />
        </div>

        <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-4">
          <button type="submit" disabled={isSubmitting} className={BUTTON_CLASS}>
            {isSubmitting ? "Kaydediliyor…" : "Ürünü ekle"}
          </button>
          {message && (
            <p role="status" className={`text-sm ${message.kind === "ok" ? "text-green-700" : "text-red-600"}`}>
              {message.text}
            </p>
          )}
        </div>
      </form>
    </details>
  );
}
