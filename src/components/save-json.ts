// PATCH/POST kaydetme yardımcısı: hata mesajını tek metne indirger.
export async function saveJson(url: string, method: "POST" | "PATCH", body: unknown): Promise<string | null> {
  try {
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (response.ok) return null;
    const data = await response.json().catch(() => ({}));
    const detail = data?.details?.[0]?.message;
    return detail ? `${data.error} ${detail}` : (data.error ?? "Kaydedilemedi.");
  } catch {
    return "Sunucuya ulaşılamadı.";
  }
}
