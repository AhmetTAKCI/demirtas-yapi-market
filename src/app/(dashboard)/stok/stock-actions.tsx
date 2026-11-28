"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS, UNIT_LABELS, postJson } from "@/components/ui";

type ProductOption = {
  id: string;
  code: string;
  name: string;
  baseUnit: string;
  salesUnit: string;
  purchaseUnit: string | null;
};
type WarehouseOption = { id: string; name: string };
type Mode = "in" | "transfer" | "count";

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "in", label: "Mal girişi", hint: "Tedarikçiden gelen malı depoya ekler." },
  { key: "transfer", label: "Depolar arası transfer", hint: "Malı bir depodan diğerine taşır; toplam stok değişmez." },
  { key: "count", label: "Sayım", hint: "Depoda saydığınız miktarı girin; sistem farkı kendisi düzeltir." },
];

export function StockActions({
  products,
  warehouses,
}: {
  products: ProductOption[];
  warehouses: WarehouseOption[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("in");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [toWarehouseId, setToWarehouseId] = useState(warehouses[1]?.id ?? "");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("SALES");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const product = products.find((p) => p.id === productId);

  // Seçilen ürünün tanımlı birimlerine göre birim seçenekleri: kg her zaman,
  // satış birimi (torba) ve alış birimi (ton) yalnızca tanımlıysa.
  const unitOptions = useMemo(() => {
    if (!product) return [];
    const options = [{ value: "BASE", label: UNIT_LABELS[product.baseUnit] ?? product.baseUnit }];
    if (product.salesUnit !== product.baseUnit) {
      options.push({ value: "SALES", label: UNIT_LABELS[product.salesUnit] ?? product.salesUnit });
    }
    if (product.purchaseUnit && product.purchaseUnit !== product.baseUnit) {
      options.push({ value: "PURCHASE", label: UNIT_LABELS[product.purchaseUnit] ?? product.purchaseUnit });
    }
    return options;
  }, [product]);

  // Seçili birim, yeni ürünün seçeneklerinde yoksa ilk seçeneğe düşer.
  const effectiveUnit = unitOptions.some((o) => o.value === unit) ? unit : (unitOptions[0]?.value ?? "BASE");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setIsSubmitting(true);

    const common = { productId, quantity, unit: effectiveUnit };
    const result =
      mode === "in"
        ? await postJson("/api/stock/in", { ...common, warehouseId })
        : mode === "transfer"
          ? await postJson("/api/stock/transfer", { ...common, fromWarehouseId: warehouseId, toWarehouseId })
          : await postJson("/api/stock/count", { ...common, warehouseId });

    setIsSubmitting(false);

    if (!result.ok) {
      setMessage({ kind: "error", text: result.error });
      return;
    }

    if (mode === "count") {
      const diff = Number(result.data.difference);
      setMessage({
        kind: "ok",
        text: diff === 0 ? "Sayım sistemle tutuyor, düzeltme gerekmedi." : `Sayım kaydedildi. Fark: ${diff > 0 ? "+" : ""}${diff} (temel birim).`,
      });
    } else {
      setMessage({ kind: "ok", text: "İşlem kaydedildi." });
    }
    setQuantity("");
    router.refresh(); // Sunucu bileşenini (stok tablosu) yeniden yükler.
  }

  const activeMode = MODES.find((m) => m.key === mode)!;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap gap-2" role="tablist">
        {MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            role="tab"
            aria-selected={mode === m.key}
            onClick={() => {
              setMode(m.key);
              setMessage(null);
            }}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              mode === m.key ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">{activeMode.hint}</p>

      <form onSubmit={handleSubmit} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <div className="lg:col-span-2">
          <label htmlFor="sa-product" className={LABEL_CLASS}>Ürün</label>
          <select id="sa-product" value={productId} onChange={(e) => setProductId(e.target.value)} className={INPUT_CLASS}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sa-warehouse" className={LABEL_CLASS}>
            {mode === "transfer" ? "Çıkan depo" : "Depo"}
          </label>
          <select id="sa-warehouse" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={INPUT_CLASS}>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </div>

        {mode === "transfer" && (
          <div>
            <label htmlFor="sa-to" className={LABEL_CLASS}>Giren depo</label>
            <select id="sa-to" value={toWarehouseId} onChange={(e) => setToWarehouseId(e.target.value)} className={INPUT_CLASS}>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className="flex gap-2">
          <div className="flex-1">
            <label htmlFor="sa-qty" className={LABEL_CLASS}>
              {mode === "count" ? "Sayılan miktar" : "Miktar"}
            </label>
            <input
              id="sa-qty"
              inputMode="decimal"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="0"
              className={INPUT_CLASS}
            />
          </div>
          <div className="w-24">
            <label htmlFor="sa-unit" className={LABEL_CLASS}>Birim</label>
            <select id="sa-unit" value={effectiveUnit} onChange={(e) => setUnit(e.target.value)} className={INPUT_CLASS}>
              {unitOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="sm:col-span-2 lg:col-span-5 flex items-center gap-4">
          <button type="submit" disabled={isSubmitting} className={BUTTON_CLASS}>
            {isSubmitting ? "Kaydediliyor…" : "Kaydet"}
          </button>
          {message && (
            <p role="status" className={`text-sm ${message.kind === "ok" ? "text-green-700" : "text-red-600"}`}>
              {message.text}
            </p>
          )}
        </div>
      </form>
    </section>
  );
}
