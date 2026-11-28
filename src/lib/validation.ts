// Tekrarlanan zod şemaları. Miktar ve tutarları istemciden METİN olarak
// alıp doğrudan Decimal'e çeviriyoruz; JSON'daki number tipi zaten IEEE-754
// kayan noktadır ve "0.1" gibi değerleri bozabilir.
import Decimal from "decimal.js";
import { z } from "zod";

function toDecimal(value: string | number): Decimal | null {
  try {
    const dec = new Decimal(typeof value === "string" ? value.replace(",", ".") : value);
    return dec.isFinite() ? dec : null;
  } catch {
    return null;
  }
}

// Türkçe klavyede ondalık ayırıcı virgül olduğu için "12,5" de kabul edilir.
export const decimalInput = z
  .union([z.string().trim().min(1), z.number()])
  .transform((value, ctx) => {
    const dec = toDecimal(value);
    if (!dec) {
      ctx.addIssue({ code: "custom", message: "Geçerli bir sayı girin." });
      return z.NEVER;
    }
    return dec;
  });

export const positiveDecimal = decimalInput.refine((d) => d.gt(0), {
  message: "Sıfırdan büyük olmalı.",
});

export const nonNegativeDecimal = decimalInput.refine((d) => d.gte(0), {
  message: "Negatif olamaz.",
});

export const idInput = z.string().min(1, "Seçim yapın.");
