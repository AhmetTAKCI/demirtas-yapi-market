"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/components/ui";

export function RefreshRateButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setError(null);
    const result = await postJson("/api/exchange-rates", {});
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="text-right">
      <button
        type="button"
        onClick={refresh}
        disabled={busy}
        className="rounded-md border border-indigo-300 bg-white px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
      >
        {busy ? "Güncelleniyor…" : "Kuru TCMB'den güncelle"}
      </button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
