"use client";

import { useState } from "react";

type Source = { baslik: string; satirlar: Record<string, string | number | null>[]; not?: string };
type Message = { role: "user" | "assistant"; content: string; sources?: Source[] };

const EXAMPLES = [
  "Bu ay en çok borcu olan 5 müşteri kim?",
  "Geçen haftaya göre çimento satışı ne durumda?",
  "Önümüzdeki 30 günde kasaya ne girecek?",
  "Kritik seviyenin altındaki ürünler hangileri?",
];

export function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(question: string) {
    const content = question.trim();
    if (!content || busy) return;
    const next: Message[] = [...messages, { role: "user", content }];
    setMessages(next);
    setText("");
    setError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Son yazışma bağlam olarak gider; tablolar geri gönderilmez.
        body: JSON.stringify({ messages: next.slice(-9).map(({ role, content: c }) => ({ role, content: c.slice(0, 4000) })) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Yanıt alınamadı.");
      setMessages([...next, { role: "assistant", content: data.answer, sources: data.sources }]);
    } catch (e) {
      // Soru kaybolmasın: geri yaz, kullanıcı tekrar gönderebilsin.
      setMessages(messages);
      setText(content);
      setError(e instanceof Error ? e.message : "Yanıt alınamadı.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {messages.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((e) => (
            <button key={e} type="button" disabled={busy} onClick={() => ask(e)} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50">
              {e}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-3" aria-live="polite">
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-12 rounded-lg bg-slate-900 p-3 text-sm text-white" : "mr-4 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-900"}>
            <p className="whitespace-pre-wrap">{m.content}</p>
            {m.sources?.map((s, j) => <SourceTable key={j} source={s} />)}
          </div>
        ))}
        {busy && <p className="text-sm text-slate-500">Veriye bakılıyor…</p>}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void ask(text); }} className="flex gap-2">
        <input aria-label="Sorunuz" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Sorunuzu yazın…" className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900" />
        <button type="submit" disabled={busy || !text.trim()} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Sor</button>
      </form>
    </div>
  );
}

// Modelin cümlesi yanılsa bile patron kesin rakamı burada görür.
function SourceTable({ source }: { source: Source }) {
  const columns = [...new Set(source.satirlar.flatMap((r) => Object.keys(r)))];
  return (
    <details className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-2">
      <summary className="cursor-pointer text-xs font-medium text-slate-600">Kaynak veri: {source.baslik}</summary>
      <div className="mt-2 overflow-x-auto">
        {source.satirlar.length === 0 ? (
          <p className="text-xs text-slate-500">Kayıt yok.</p>
        ) : (
          <table className="w-full text-xs">
            <thead><tr>{columns.map((c) => <th key={c} className="px-2 py-1 text-left font-medium text-slate-500">{c.replaceAll("_", " ")}</th>)}</tr></thead>
            <tbody>{source.satirlar.map((r, i) => <tr key={i} className="border-t border-slate-200">{columns.map((c) => <td key={c} className="px-2 py-1 tabular-nums">{r[c] ?? "—"}</td>)}</tr>)}</tbody>
          </table>
        )}
      </div>
      {source.not && <p className="mt-1 text-xs text-slate-500">{source.not}</p>}
    </details>
  );
}
