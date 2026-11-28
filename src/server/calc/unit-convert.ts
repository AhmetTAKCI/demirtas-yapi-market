// BİRİM DÖNÜŞÜM MOTORU (Modül 03).
//
// Tasarım kararı: dönüşüm katsayıları (torba=50kg, ton=1000kg gibi) KODA
// GÖMÜLMEZ; her ürünün kendi `unitsPerSalesUnit` / `unitsPerPurchaseUnit`
// alanında (prisma/schema.prisma -> Product) veri olarak tutulur. Bu dosya
// sadece çarpma/bölme işlemini tek, test edilmiş bir yerde toplar. Böylece
// yeni bir ürün (örn. "palet" birimi) eklemek kod değişikliği değil, veri
// girişi gerektirir.
import Decimal from "decimal.js";

/**
 * Satış/alış birimindeki bir miktarı, stokta tutulan TEMEL BİRİME çevirir.
 * Örnek: 3 torba çimento, unitsPerSalesUnit=50 -> 150 kg.
 */
export function toBaseUnit(
  quantityInSalesUnit: Decimal.Value,
  unitsPerSalesUnit: Decimal.Value,
): Decimal {
  const quantity = new Decimal(quantityInSalesUnit);
  const factor = new Decimal(unitsPerSalesUnit);

  if (factor.lte(0)) {
    throw new Error("Birim dönüşüm katsayısı sıfırdan büyük olmalı.");
  }
  if (quantity.isNegative()) {
    throw new Error("Miktar negatif olamaz.");
  }

  return quantity.mul(factor);
}

/**
 * Temel birimdeki bir stok miktarını, kullanıcıya gösterilecek satış/alış
 * birimine çevirir. Örnek: 150 kg çimento, unitsPerSalesUnit=50 -> 3 torba.
 */
export function fromBaseUnit(
  quantityInBaseUnit: Decimal.Value,
  unitsPerSalesUnit: Decimal.Value,
): Decimal {
  const quantity = new Decimal(quantityInBaseUnit);
  const factor = new Decimal(unitsPerSalesUnit);

  if (factor.lte(0)) {
    throw new Error("Birim dönüşüm katsayısı sıfırdan büyük olmalı.");
  }

  return quantity.div(factor);
}
