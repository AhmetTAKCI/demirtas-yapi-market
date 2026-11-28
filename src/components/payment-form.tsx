"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS, postJson } from "@/components/ui";
import { PAYMENT_METHOD } from "@/components/sales-labels";

// Tahsilat girişi (nakit, havale/EFT, kredi kartı, çek). Fatura ekranından
// açılırsa tahsilat o faturaya bağlanır ve tutar varsayılan olarak faturanın
// kalanı gelir; cari ekranından açılırsa cariye genel tahsilattır.
export function PaymentForm({
  partyId,
  invoiceId,
  defaultAmount,
  today,
}: {
  partyId: string;
  invoiceId?: string;
  defaultAmount?: string;
  today: string; // YYYY-AA-GG (İstanbul)
}) {
  const router = useRouter();
  const [method, setMethod] = useState("CASH");
  const [amount, setAmount] = useState(defaultAmount ?? "");
  const [paidAt, setPaidAt] = useState(today);
  const [bankName, setBankName] = useState("");
  const [checkNumber, setCheckNumber] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const result = await postJson("/api/payments", {
      partyId,
      invoiceId: invoiceId ?? null,
      method,
      amount,
      paidAt,
      note,
      ...(method === "CHECK" ? { check: { bankName, checkNumber, dueDate } } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: result.error });
      return;
    }
    setMessage({ ok: true, text: "Tahsilat kaydedildi." });
    setAmount("");
    setBankName("");
    setCheckNumber("");
    setDueDate("");
    setNote("");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label htmlFor="pay-method" className={LABEL_CLASS}>Ödeme şekli</label>
        <select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value)} className={INPUT_CLASS}>
          {Object.entries(PAYMENT_METHOD).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="pay-amount" className={LABEL_CLASS}>Tutar (₺)</label>
        <input id="pay-amount" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={INPUT_CLASS} />
      </div>
      <div>
        <label htmlFor="pay-date" className={LABEL_CLASS}>Tahsilat tarihi</label>
        <input id="pay-date" type="date" required max={today} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className={INPUT_CLASS} />
      </div>
      <div>
        <label htmlFor="pay-note" className={LABEL_CLASS}>Not</label>
        <input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} className={INPUT_CLASS} />
      </div>
      {method === "CHECK" && (
        <>
          <div>
            <label htmlFor="pay-bank" className={LABEL_CLASS}>Banka</label>
            <input id="pay-bank" required value={bankName} onChange={(e) => setBankName(e.target.value)} className={INPUT_CLASS} />
          </div>
          <div>
            <label htmlFor="pay-check" className={LABEL_CLASS}>Çek no</label>
            <input id="pay-check" required value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} className={INPUT_CLASS} />
          </div>
          <div>
            <label htmlFor="pay-due" className={LABEL_CLASS}>Çek vadesi</label>
            <input id="pay-due" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={INPUT_CLASS} />
          </div>
        </>
      )}
      <div className="flex items-end gap-3 sm:col-span-2 lg:col-span-4">
        <button type="submit" disabled={busy} className={BUTTON_CLASS}>{busy ? "Kaydediliyor…" : "Tahsilatı kaydet"}</button>
        {message && <p role="status" className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
      </div>
    </form>
  );
}
