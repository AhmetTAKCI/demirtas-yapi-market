"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS } from "@/components/ui";

export type PartyFormValues = {
  code: string;
  name: string;
  type: "CUSTOMER" | "SUPPLIER" | "BOTH";
  currency: "TRY" | "EUR";
  taxId: string;
  taxOffice: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  note: string;
  riskLimit: string;
  isOrderBlocked: boolean;
  isActive: boolean;
  salespersonId: string;
};

export const EMPTY_PARTY: PartyFormValues = {
  code: "", name: "", type: "CUSTOMER", currency: "TRY", taxId: "", taxOffice: "", phone: "",
  email: "", city: "", district: "", note: "", riskLimit: "", isOrderBlocked: false, isActive: true, salespersonId: "",
};

export function PartyForm({
  mode,
  partyId,
  initial,
  salespeople,
  isPatron,
}: {
  mode: "create" | "edit";
  partyId?: string;
  initial: PartyFormValues;
  salespeople: { id: string; fullName: string }[];
  isPatron: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof PartyFormValues>(key: K, value: PartyFormValues[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSaving(true);
    try {
      const response = await fetch(mode === "create" ? "/api/parties" : `/api/parties/${partyId}`, {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, salespersonId: form.salespersonId || null }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = data?.details?.[0]?.message;
        setMessage({ kind: "error", text: detail ? `${data.error} ${detail}` : (data.error ?? "Kaydedilemedi.") });
        return;
      }
      if (mode === "create") {
        router.push(`/cari/${data.id}`);
      } else {
        setMessage({ kind: "ok", text: "Kaydedildi." });
        router.refresh();
      }
    } catch {
      setMessage({ kind: "error", text: "Sunucuya ulaşılamadı." });
    } finally {
      setSaving(false);
    }
  }

  const text = (key: keyof PartyFormValues, label: string, props: Record<string, unknown> = {}) => (
    <div>
      <label htmlFor={`pf-${key}`} className={LABEL_CLASS}>{label}</label>
      <input
        id={`pf-${key}`}
        value={form[key] as string}
        onChange={(e) => set(key, e.target.value as never)}
        className={INPUT_CLASS}
        {...props}
      />
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {text("code", "Cari kodu", {
        placeholder: mode === "create" ? "Boş bırakın: otomatik verilir" : undefined,
        disabled: mode === "edit",
        title: mode === "edit" ? "Cari kodu değiştirilemez (geçmiş belgeler bu koda bağlı)." : undefined,
      })}
      <div className="lg:col-span-3">{text("name", "Unvan", { required: true })}</div>

      <div>
        <label htmlFor="pf-type" className={LABEL_CLASS}>Tip</label>
        <select id="pf-type" value={form.type} onChange={(e) => set("type", e.target.value as PartyFormValues["type"])} className={INPUT_CLASS}>
          <option value="CUSTOMER">Müşteri</option>
          <option value="SUPPLIER">Tedarikçi</option>
          <option value="BOTH">Müşteri ve tedarikçi</option>
        </select>
      </div>
      <div>
        <label htmlFor="pf-currency" className={LABEL_CLASS}>Para birimi</label>
        <select id="pf-currency" value={form.currency} onChange={(e) => set("currency", e.target.value as PartyFormValues["currency"])} className={INPUT_CLASS}>
          <option value="TRY">TL</option>
          <option value="EUR">Euro</option>
        </select>
      </div>
      {text("taxId", "VKN / TCKN", { inputMode: "numeric", maxLength: 11 })}
      {text("taxOffice", "Vergi dairesi")}

      {text("phone", "Telefon", { inputMode: "tel", placeholder: "0532 123 45 67" })}
      {text("email", "E-posta", { type: "email" })}
      {text("city", "İl")}
      {text("district", "İlçe")}

      <div>
        <label htmlFor="pf-sales" className={LABEL_CLASS}>Satışçı</label>
        <select id="pf-sales" value={form.salespersonId} onChange={(e) => set("salespersonId", e.target.value)} className={INPUT_CLASS}>
          <option value="">— Atanmamış —</option>
          {salespeople.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="pf-risk" className={LABEL_CLASS}>
          Risk limiti (₺) {!isPatron && <span className="text-slate-400">— yalnız patron</span>}
        </label>
        <input
          id="pf-risk"
          inputMode="decimal"
          value={form.riskLimit}
          onChange={(e) => set("riskLimit", e.target.value)}
          placeholder="Boş = limit yok"
          disabled={!isPatron}
          className={INPUT_CLASS}
        />
      </div>
      <div className="flex items-end gap-4 lg:col-span-2">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={form.isOrderBlocked} disabled={!isPatron} onChange={(e) => set("isOrderBlocked", e.target.checked)} />
          Sipariş blokesi
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} />
          Aktif
        </label>
      </div>

      <div className="sm:col-span-2 lg:col-span-4">
        <label htmlFor="pf-note" className={LABEL_CLASS}>Not</label>
        <textarea id="pf-note" rows={2} value={form.note} onChange={(e) => set("note", e.target.value)} className={INPUT_CLASS} />
      </div>

      <div className="flex items-center gap-4 sm:col-span-2 lg:col-span-4">
        <button type="submit" disabled={saving} className={BUTTON_CLASS}>
          {saving ? "Kaydediliyor…" : mode === "create" ? "Cariyi oluştur" : "Değişiklikleri kaydet"}
        </button>
        {message && (
          <p role="status" className={`text-sm ${message.kind === "ok" ? "text-green-700" : "text-red-600"}`}>{message.text}</p>
        )}
      </div>
    </form>
  );
}
