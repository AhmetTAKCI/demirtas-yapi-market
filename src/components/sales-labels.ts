// Satış akışı durumlarının Türkçe etiketleri ve rozet renkleri (tüm ekranlarda aynı).
export const ORDER_STATUS: Record<string, { label: string; tone: string }> = {
  DRAFT: { label: "Taslak", tone: "bg-slate-100 text-slate-600" },
  PENDING_RISK_APPROVAL: { label: "Patron onayı bekliyor", tone: "bg-amber-100 text-amber-800" },
  APPROVED: { label: "Onaylı, sevk bekliyor", tone: "bg-sky-100 text-sky-800" },
  PARTIALLY_SHIPPED: { label: "Kısmi sevk edildi", tone: "bg-indigo-100 text-indigo-800" },
  FULLY_SHIPPED: { label: "Tamamen sevk edildi", tone: "bg-green-100 text-green-800" },
  REJECTED: { label: "Reddedildi", tone: "bg-red-100 text-red-700" },
  CANCELLED: { label: "İptal", tone: "bg-slate-200 text-slate-600" },
};

export const PAYMENT_METHOD: Record<string, string> = {
  CASH: "Nakit",
  BANK_TRANSFER: "Havale / EFT",
  CREDIT_CARD: "Kredi kartı",
  CHECK: "Çek",
};

export const CHECK_STATUS: Record<string, { label: string; tone: string }> = {
  PENDING: { label: "Portföyde", tone: "bg-sky-100 text-sky-800" },
  CLEARED: { label: "Tahsil edildi", tone: "bg-green-100 text-green-800" },
  BOUNCED: { label: "Karşılıksız", tone: "bg-red-100 text-red-700" },
};
