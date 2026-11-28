"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS, UNIT_LABELS, formatMoney } from "@/components/ui";
// Sunucunun faturada kullandığı hesap motorunun AYNISI: ekrandaki toplam ile
// kesilecek faturanın toplamı birebir aynı çıkar.
import { calculateInvoiceLine, calculateInvoiceTotals } from "@/server/calc/invoice-calc";

type Customer = {
  id: string; label: string; mine: boolean; balance: string; limit: string | null;
  exposure: string; blocked: boolean; note: string | null;
};
type Product = { id: string; code: string; name: string; salesUnit: string; listPrice: string; vatRate: number };
type Line = { key: number; productId: string; quantity: string; unitPrice: string; lineDiscountPercent: string };

const toDec = (v: string) => {
  try {
    const d = new Decimal((v || "0").replace(",", "."));
    return d.isFinite() ? d : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
};

export function OrderForm({ customers, products, isSalesperson }: { customers: Customer[]; products: Product[]; isSalesperson: boolean }) {
  const router = useRouter();
  // Her form açılışında bir kez üretilir: çift tıklama veya ağ kopup tekrar
  // gönderme durumunda sunucu aynı siparişi ikinci kez oluşturmaz.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [partyId, setPartyId] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: 1, productId: "", quantity: "", unitPrice: "", lineDiscountPercent: "0" }]);
  const [generalDiscount, setGeneralDiscount] = useState("0");
  const [termDays, setTermDays] = useState("30");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const productByLabel = useMemo(() => new Map(products.map((p) => [`${p.code} — ${p.name}`, p])), [products]);
  const customer = customers.find((c) => c.id === partyId);

  const setLine = (key: number, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // Canlı hesap: geçersiz/eksik satırlar 0 sayılır, hata fırlatmaz.
  const computed = useMemo(() => {
    const results = lines.map((l) => {
      const product = productById.get(l.productId);
      if (!product) return null;
      const price = l.unitPrice === "" ? toDec(product.listPrice) : toDec(l.unitPrice);
      const disc = Decimal.min(Decimal.max(toDec(l.lineDiscountPercent), 0), 100);
      return calculateInvoiceLine(
        { quantity: Decimal.max(toDec(l.quantity), 0), unitPrice: Decimal.max(price, 0), lineDiscountPercent: disc, vatRate: product.vatRate },
        Decimal.min(Decimal.max(toDec(generalDiscount), 0), 100),
      );
    });
    const valid = results.filter((r): r is NonNullable<typeof r> => r !== null);
    const vatByRate = new Map<number, Decimal>();
    lines.forEach((l, i) => {
      const p = productById.get(l.productId);
      const r = results[i];
      if (p && r) vatByRate.set(p.vatRate, (vatByRate.get(p.vatRate) ?? new Decimal(0)).plus(r.vatAmount));
    });
    return { results, totals: calculateInvoiceTotals(valid), vatByRate };
  }, [lines, generalDiscount, productById]);

  const exposureAfter = customer ? toDec(customer.exposure).plus(computed.totals.grandTotal) : null;
  const willNeedApproval = customer?.limit != null && exposureAfter !== null && exposureAfter.gt(customer.limit);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyId,
          idempotencyKey,
          generalDiscountPercent: generalDiscount || "0",
          paymentTermDays: Number(termDays) || 0,
          note,
          items: lines
            .filter((l) => l.productId)
            .map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
              ...(l.unitPrice !== "" ? { unitPrice: l.unitPrice } : {}),
              lineDiscountPercent: l.lineDiscountPercent || "0",
            })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = data?.details?.[0];
        setError(detail ? `${data.error} (${detail.path?.join(".")}: ${detail.message})` : (data.error ?? "Sipariş kaydedilemedi."));
        return;
      }
      router.push(`/siparisler/${data.orderId}`);
    } catch {
      setError("Sunucuya ulaşılamadı.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <label htmlFor="of-party" className={LABEL_CLASS}>Müşteri</label>
          <select id="of-party" required value={partyId} onChange={(e) => setPartyId(e.target.value)} className={INPUT_CLASS}>
            <option value="">— Müşteri seçin —</option>
            {isSalesperson && <optgroup label="Benim müşterilerim">{customers.filter((c) => c.mine).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>}
            <optgroup label={isSalesperson ? "Diğer müşteriler" : "Müşteriler"}>
              {customers.filter((c) => !isSalesperson || !c.mine).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </optgroup>
          </select>
        </div>
        {customer && (
          <div className={`rounded-md p-3 text-sm ${customer.blocked ? "bg-red-50 text-red-800" : "bg-slate-50 text-slate-700"}`}>
            {customer.blocked ? (
              <strong>Sipariş blokesi: {customer.note ?? "bu müşteriye mal verilmiyor"}</strong>
            ) : (
              <>
                <div>Bakiye: <strong className="tabular-nums">{formatMoney(customer.balance)} ₺</strong></div>
                <div>Risk limiti: <strong className="tabular-nums">{customer.limit === null ? "tanımsız" : `${formatMoney(customer.limit)} ₺`}</strong></div>
                <div>Riskteki tutar (bakiye + açık siparişler): <span className="tabular-nums">{formatMoney(customer.exposure)} ₺</span></div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Ürün</th>
              <th className="w-28 px-3 py-2">Miktar</th>
              <th className="w-32 px-3 py-2">Birim fiyat (KDV hariç)</th>
              <th className="w-24 px-3 py-2">İsk. %</th>
              <th className="px-3 py-2 text-right">KDV</th>
              <th className="px-3 py-2 text-right">Tutar (KDV dahil)</th>
              <th className="w-10 px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => {
              const product = productById.get(l.productId);
              const result = computed.results[i];
              return (
                <tr key={l.key} className="align-top">
                  <td className="px-3 py-2">
                    <input
                      list="product-list"
                      aria-label="Ürün"
                      placeholder="Kod veya ad yazın…"
                      defaultValue={product ? `${product.code} — ${product.name}` : ""}
                      onChange={(e) => {
                        const p = productByLabel.get(e.target.value);
                        setLine(l.key, { productId: p?.id ?? "", unitPrice: "" });
                      }}
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <input aria-label="Miktar" inputMode="decimal" required={Boolean(product)} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} className={INPUT_CLASS} />
                      <span className="text-xs text-slate-500">{product ? UNIT_LABELS[product.salesUnit] : ""}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <input aria-label="Birim fiyat" inputMode="decimal" placeholder={product ? formatMoney(product.listPrice) : ""} value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value })} className={INPUT_CLASS} />
                  </td>
                  <td className="px-3 py-2">
                    <input aria-label="Satır iskontosu" inputMode="decimal" value={l.lineDiscountPercent} onChange={(e) => setLine(l.key, { lineDiscountPercent: e.target.value })} className={INPUT_CLASS} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-slate-500">{product ? `%${product.vatRate}` : ""}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{result ? `${formatMoney(result.lineTotal)} ₺` : ""}</td>
                  <td className="px-3 py-2">
                    {lines.length > 1 && (
                      <button type="button" aria-label="Satırı sil" onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))} className="text-slate-400 hover:text-red-600">✕</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <datalist id="product-list">
          {products.map((p) => <option key={p.id} value={`${p.code} — ${p.name}`} />)}
        </datalist>
        <div className="border-t border-slate-100 p-3">
          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, { key: Math.max(...prev.map((x) => x.key)) + 1, productId: "", quantity: "", unitPrice: "", lineDiscountPercent: "0" }])}
            className="text-sm font-medium text-slate-700 hover:underline"
          >
            + Satır ekle
          </button>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2">
          <div>
            <label htmlFor="of-gd" className={LABEL_CLASS}>Genel iskonto (%)</label>
            <input id="of-gd" inputMode="decimal" value={generalDiscount} onChange={(e) => setGeneralDiscount(e.target.value)} className={INPUT_CLASS} />
          </div>
          <div>
            <label htmlFor="of-term" className={LABEL_CLASS}>Vade (gün, 0 = peşin)</label>
            <input id="of-term" inputMode="numeric" value={termDays} onChange={(e) => setTermDays(e.target.value.replace(/\D/g, ""))} className={INPUT_CLASS} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="of-note" className={LABEL_CLASS}>Not</label>
            <textarea id="of-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={INPUT_CLASS} />
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm">
          <dl className="space-y-1">
            <div className="flex justify-between"><dt className="text-slate-500">Brüt tutar</dt><dd className="tabular-nums">{formatMoney(computed.totals.subtotalBeforeDiscount)} ₺</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">İskonto (satır + genel)</dt><dd className="tabular-nums">− {formatMoney(computed.totals.totalDiscount)} ₺</dd></div>
            {[...computed.vatByRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, vat]) => (
              <div key={rate} className="flex justify-between"><dt className="text-slate-500">KDV %{rate}</dt><dd className="tabular-nums">{formatMoney(vat)} ₺</dd></div>
            ))}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold"><dt>Genel toplam</dt><dd className="tabular-nums">{formatMoney(computed.totals.grandTotal)} ₺</dd></div>
          </dl>
          {willNeedApproval && (
            <p className="mt-3 rounded-md bg-amber-50 p-2 text-amber-900">
              Bu siparişle riskteki tutar {formatMoney(exposureAfter!)} ₺ olur ve {formatMoney(customer!.limit!)} ₺ limitini aşar:
              sipariş kaydedilir ama <strong>patron onayına düşer</strong>.
            </p>
          )}
          {error && <p role="alert" className="mt-3 text-red-600">{error}</p>}
          <button type="submit" disabled={saving || !partyId || customer?.blocked} className={`mt-4 w-full ${BUTTON_CLASS}`}>
            {saving ? "Kaydediliyor…" : willNeedApproval ? "Kaydet ve onaya gönder" : "Siparişi kaydet"}
          </button>
        </div>
      </section>
    </form>
  );
}
