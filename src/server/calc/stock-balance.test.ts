import { describe, expect, it } from "vitest";
import {
  assertSufficientStock,
  balanceKey,
  computeBalances,
  isBelowCritical,
} from "./stock-balance";

describe("computeBalances", () => {
  it("bakiye = girişler − çıkışlar", () => {
    const balances = computeBalances(
      [{ productId: "cimento", warehouseId: "MERKEZ", quantity: 5000 }],
      [{ productId: "cimento", warehouseId: "MERKEZ", quantity: 1500 }],
    );
    expect(balances.get(balanceKey("cimento", "MERKEZ"))?.toNumber()).toBe(3500);
  });

  it("transfer toplam stoğu değiştirmez, sadece depolar arasında taşır", () => {
    // Merkez'e 1000 kg giriş, ardından Merkez -> OSB 400 kg transfer
    // (transfer = Merkez'den çıkış + OSB'ye giriş).
    const balances = computeBalances(
      [
        { productId: "demir", warehouseId: "MERKEZ", quantity: 1000 },
        { productId: "demir", warehouseId: "OSB", quantity: 400 },
      ],
      [{ productId: "demir", warehouseId: "MERKEZ", quantity: 400 }],
    );

    const merkez = balances.get(balanceKey("demir", "MERKEZ"))!.toNumber();
    const osb = balances.get(balanceKey("demir", "OSB"))!.toNumber();
    expect(merkez).toBe(600);
    expect(osb).toBe(400);
    expect(merkez + osb).toBe(1000);
  });

  it("ondalıklı miktarlarda kayıp yaşatmaz", () => {
    const balances = computeBalances(
      [{ productId: "p", warehouseId: "w", quantity: "0.3" }],
      [{ productId: "p", warehouseId: "w", quantity: "0.1" }],
    );
    // Normal JS sayılarıyla 0.3 - 0.1 = 0.19999999999999998 olurdu.
    expect(balances.get(balanceKey("p", "w"))?.toString()).toBe("0.2");
  });

  it("hiç hareketi olmayan ürün/depo için kayıt üretmez", () => {
    expect(computeBalances([], []).size).toBe(0);
  });
});

describe("assertSufficientStock", () => {
  it("yeterli stokta hata vermez (eşitlik dahil)", () => {
    expect(() => assertSufficientStock(100, 100)).not.toThrow();
  });

  it("depodakinden fazla çıkışı engeller", () => {
    expect(() => assertSufficientStock(60, 100)).toThrow(/Yetersiz stok/);
  });
});

describe("isBelowCritical", () => {
  it("eşiğin altında ve eşitte uyarı verir", () => {
    expect(isBelowCritical(40, 50)).toBe(true);
    expect(isBelowCritical(50, 50)).toBe(true);
  });

  it("eşiğin üstünde uyarı vermez", () => {
    expect(isBelowCritical(51, 50)).toBe(false);
  });

  it("eşik tanımlanmamışsa (0) hiç uyarı vermez", () => {
    expect(isBelowCritical(0, 0)).toBe(false);
  });
});
