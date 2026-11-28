// Formlarda tekrar eden Tailwind sınıfları — her ekranda aynı görünüm.
export const INPUT_CLASS =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500";

export const LABEL_CLASS = "block text-xs font-medium text-slate-600 mb-1";

export const BUTTON_CLASS =
  "rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50";

export const UNIT_LABELS: Record<string, string> = {
  KG: "kg",
  TORBA: "torba",
  TON: "ton",
  ADET: "adet",
  METRE: "metre",
};

// Ekranda gösterim için Türkçe sayı biçimi (1.234,5). Hesaplamada
// KULLANILMAZ; hesaplar her zaman Decimal ile yapılır.
export function formatQuantity(value: string | number, maxFractionDigits = 3): string {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: maxFractionDigits }).format(
    Number(value),
  );
}

// İstemci tarafı ortak POST yardımcısı: sunucunun döndürdüğü Türkçe hata
// mesajını (veya zod alan hatasını) ekranda göstermek için tek biçime çevirir.
export async function postJson(
  url: string,
  body: unknown,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const firstIssue = data?.details?.[0]?.message;
      return { ok: false, error: firstIssue ? `${data.error} ${firstIssue}` : (data.error ?? "İşlem başarısız.") };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edin." };
  }
}
