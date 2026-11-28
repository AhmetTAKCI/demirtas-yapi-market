// STOK BAKİYESİ HESABI (Modül 03).
//
// Stok miktarı hiçbir tabloda "güncel miktar" sütunu olarak tutulmaz; her
// zaman hareketlerden türetilir:
//   bakiye(ürün, depo) = o depoya GİREN hareketler − o depodan ÇIKAN hareketler
// Kural tek ve basit: bir hareketin `targetWarehouseId`'si doluysa o depoya
// giriştir, `sourceWarehouseId`'si doluysa o depodan çıkıştır. Transfer iki
// satırdır (biri çıkış, biri giriş), sayım düzeltmesi de fazlaysa giriş,
// eksikse çıkış olarak yazılır. Böylece tarih filtresi uygulanarak
// "geçmişteki herhangi bir günde hangi depoda ne vardı" sorusu da aynı
// formülle cevaplanır (brif: "geriye dönük görülebilmeli").
//
// Bu dosya veritabanına dokunmaz; veritabanı tarafı toplamları (SUM) çıkarır,
// burası birleştirir. Bu ayrım, kuralları testle doğrulamayı kolaylaştırır.
import Decimal from "decimal.js";
import { BusinessRuleError } from "@/lib/errors";

export type MovementSum = {
  productId: string;
  warehouseId: string;
  quantity: Decimal.Value;
};

export function balanceKey(productId: string, warehouseId: string): string {
  return `${productId}:${warehouseId}`;
}

export function computeBalances(
  inbound: MovementSum[],
  outbound: MovementSum[],
): Map<string, Decimal> {
  const balances = new Map<string, Decimal>();

  const add = (row: MovementSum, sign: 1 | -1) => {
    const key = balanceKey(row.productId, row.warehouseId);
    const current = balances.get(key) ?? new Decimal(0);
    balances.set(key, current.plus(new Decimal(row.quantity).mul(sign)));
  };

  inbound.forEach((row) => add(row, 1));
  outbound.forEach((row) => add(row, -1));

  return balances;
}

export class InsufficientStockError extends BusinessRuleError {
  constructor(available: Decimal, requested: Decimal) {
    super(
      `Yetersiz stok: depoda ${available.toString()} var, ${requested.toString()} istendi.`,
    );
  }
}

// Çıkış ve transferlerden ÖNCE çağrılır: depoda olmayan malın çıkışını
// engeller. Negatif stoğa izin vermek, "sistemdeki stokla depodaki stok
// tutmuyor" sorununun ta kendisidir.
export function assertSufficientStock(
  available: Decimal.Value,
  requested: Decimal.Value,
): void {
  const availableDec = new Decimal(available);
  const requestedDec = new Decimal(requested);
  if (requestedDec.gt(availableDec)) {
    throw new InsufficientStockError(availableDec, requestedDec);
  }
}

// Kritik stok uyarısı: eşik 0 ise (tanımlanmamış) uyarı verilmez.
// Eşiğe eşit olmak da uyarı sebebidir (son "güvenli" miktara inildi).
export function isBelowCritical(
  totalQuantity: Decimal.Value,
  criticalLevel: Decimal.Value,
): boolean {
  const level = new Decimal(criticalLevel);
  if (level.lte(0)) return false;
  return new Decimal(totalQuantity).lte(level);
}
