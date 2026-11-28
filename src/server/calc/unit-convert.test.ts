import { describe, expect, it } from "vitest";
import { fromBaseUnit, toBaseUnit } from "./unit-convert";

describe("toBaseUnit / fromBaseUnit", () => {
  it("çimento: torba -> kg (1 torba = 50 kg, brif örneği)", () => {
    expect(toBaseUnit(3, 50).toNumber()).toBe(150);
    expect(fromBaseUnit(150, 50).toNumber()).toBe(3);
  });

  it("inşaat demiri: ton -> kg (1 ton = 1000 kg, brif örneği)", () => {
    // Demir ton olarak alınır, kg olarak satılır: alış tarafında
    // unitsPerPurchaseUnit=1000 ile tona, satış tarafında ise temel
    // birim zaten kg olduğu için ek bir çevrim gerekmez.
    expect(toBaseUnit(2.5, 1000).toNumber()).toBe(2500);
  });

  it("gidiş-dönüş (round-trip) dönüşümde veri kaybetmez", () => {
    const base = toBaseUnit(7, 50);
    const backToSalesUnit = fromBaseUnit(base, 50);
    expect(backToSalesUnit.toNumber()).toBe(7);
  });

  it("sıfır veya negatif dönüşüm katsayısını reddeder", () => {
    expect(() => toBaseUnit(1, 0)).toThrow(/katsayı/);
    expect(() => toBaseUnit(1, -5)).toThrow(/katsayı/);
  });

  it("negatif miktarı reddeder", () => {
    expect(() => toBaseUnit(-1, 50)).toThrow(/negatif/);
  });
});
