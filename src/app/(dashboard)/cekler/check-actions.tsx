"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { postJson } from "@/components/ui";

export function CheckActions({ checkId }: { checkId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmBounce, setConfirmBounce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resolve(status: "CLEARED" | "BOUNCED") {
    setBusy(true);
    setError(null);
    const result = await postJson(`/api/checks/${checkId}`, { status });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-2">
      {confirmBounce ? (
        <>
          <span className="text-xs text-red-700">Tutar cariye tekrar borç yazılacak.</span>
          <button disabled={busy} onClick={() => resolve("BOUNCED")} className="rounded-md bg-red-600 px-2 py-1 text-xs text-white">Onayla</button>
          <button onClick={() => setConfirmBounce(false)} className="rounded-md border border-slate-300 px-2 py-1 text-xs">Vazgeç</button>
        </>
      ) : (
        <>
          <button disabled={busy} onClick={() => resolve("CLEARED")} className="rounded-md bg-green-700 px-2 py-1 text-xs font-medium text-white hover:bg-green-800">Tahsil edildi</button>
          <button disabled={busy} onClick={() => setConfirmBounce(true)} className="rounded-md border border-red-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50">Karşılıksız</button>
        </>
      )}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
