// Türkçe harf farkını yok sayan arama: "İNŞAAT" = "insaat". Telefonun yerel ayarına güvenmez.
const MAP: Record<string, string> = { İ: "i", I: "i", ı: "i", Ş: "s", ş: "s", Ğ: "g", ğ: "g", Ü: "u", ü: "u", Ö: "o", ö: "o", Ç: "c", ç: "c" };
export const fold = (value: string) => value.replace(/[İIıŞşĞğÜüÖöÇç]/g, (c) => MAP[c]).toLowerCase();
