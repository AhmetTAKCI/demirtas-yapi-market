"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS } from "@/components/ui";

type Summary = {
  batchId: string;
  total: number;
  imported: number;
  corrected: number;
  warning: number;
  failed: number;
  skipped: number;
};

export function UploadForm() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setError(null);
    setSummary(null);
    setIsRunning(true);

    // Dosya FormData ile gönderilir; Content-Type başlığını tarayıcı
    // (multipart sınır değeriyle birlikte) kendisi koyar, elle yazılmaz.
    const body = new FormData();
    body.append("file", file);

    try {
      const response = await fetch("/api/import", { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error ?? "Aktarım başarısız.");
        return;
      }
      setSummary(data);
      router.push(`/aktarim?aktarim=${data.batchId}`);
      router.refresh();
    } catch {
      setError("Sunucuya ulaşılamadı.");
    } finally {
      setIsRunning(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-white p-5">
      <div>
        <label htmlFor="legacy-file" className="block text-xs font-medium text-slate-600 mb-1">
          Excel dosyası (.xlsx — &ldquo;Cariler&rdquo; ve &ldquo;Ürünler&rdquo; sayfaları)
        </label>
        <input
          id="legacy-file"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:text-slate-700 hover:file:bg-slate-200"
        />
      </div>
      <button type="submit" disabled={!file || isRunning} className={BUTTON_CLASS}>
        {isRunning ? "Aktarılıyor…" : "Aktarımı çalıştır"}
      </button>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {summary && (
        <p role="status" className="text-sm text-green-700">
          Tamamlandı: {summary.imported + summary.corrected + summary.warning} satır aktarıldı,{" "}
          {summary.failed} satır aktarılamadı, {summary.skipped} satır değişmediği için atlandı.
        </p>
      )}
    </form>
  );
}
