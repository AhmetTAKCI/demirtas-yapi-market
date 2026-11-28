// Cari kartı ekleme/düzenleme girdisinin doğrulanması.
//
// Eski veri aktarımında geçersiz VKN "uyarıyla" aktarılır (eldeki veriyi
// kaybetmemek için); burada ise ELLE GİRİLEN yeni veri söz konusu olduğundan
// katıyız: kontrol hanesi tutmayan VKN/TCKN kaydedilmez. e-Fatura (Modül 05)
// geçerli bir vergi numarası olmadan üretilemez.
import { z } from "zod";
import { nonNegativeDecimal } from "@/lib/validation";
import { isValidTckn, isValidVkn, parseCity, parsePhone } from "@/server/import/parsers";

const optionalText = (max: number) =>
  z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional()
    .transform((v) => v ?? null);

// U+FFFD (�): istemci metni UTF-8 dışı bir kodlamayla gönderdiğinde sunucuda
// oluşan "bozuk karakter". Kaydedilirse "Şti." kalıcı olarak "�ti." olur;
// bu yüzden reddediyoruz.
const noBrokenChars = (v: string | null) => v === null || !v.includes("�");
const BROKEN_MSG = "Metin bozuk karakter içeriyor (kodlama hatası); tekrar girin.";

export const partyInputSchema = z.object({
  code: z.string().trim().max(30).optional(), // boşsa sunucu serideki sıradaki kodu verir
  name: z.string().trim().min(2, "Unvan en az 2 karakter olmalı.").max(200).refine(noBrokenChars, BROKEN_MSG),
  type: z.enum(["CUSTOMER", "SUPPLIER", "BOTH"]),
  currency: z.enum(["TRY", "EUR"]),
  taxId: optionalText(11).refine(
    (v) => v === null || (/^\d{10}$/.test(v) && isValidVkn(v)) || (/^\d{11}$/.test(v) && isValidTckn(v)),
    "Geçersiz VKN (10 hane) veya TCKN (11 hane): kontrol hanesi tutmuyor.",
  ),
  taxOffice: optionalText(100).refine(noBrokenChars, BROKEN_MSG),
  phone: optionalText(30).transform((v, ctx) => {
    if (v === null) return null;
    const parsed = parsePhone(v);
    if (parsed.issue) {
      ctx.addIssue({ code: "custom", message: "Telefon 10 haneli olmalı (örn. 0532 123 45 67)." });
      return z.NEVER;
    }
    return parsed.value;
  }),
  email: optionalText(200).refine((v) => v === null || z.email().safeParse(v).success, "Geçersiz e-posta."),
  city: optionalText(50).transform((v) => (v === null ? null : parseCity(v).value)),
  district: optionalText(50).refine(noBrokenChars, BROKEN_MSG),
  note: optionalText(500).refine(noBrokenChars, BROKEN_MSG),
  // Boş bırakılırsa null = limit tanımsız (kontrol yok); 0 = vadeli satış yok.
  riskLimit: z.union([z.literal(""), z.null(), nonNegativeDecimal]).transform((v) => (v === "" || v === null ? null : v)),
  isOrderBlocked: z.boolean(),
  isActive: z.boolean(),
  salespersonId: z.string().min(1).nullable(),
});

export type PartyInput = z.infer<typeof partyInputSchema>;
