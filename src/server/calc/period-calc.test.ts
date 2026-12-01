import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { changePercent, comparisonPeriods } from "./period-calc";

const d = (s: string) => new Date(s + "T00:00:00Z");
const iso = (p: { from: Date; to: Date }) => [p.from.toISOString().slice(0, 10), p.to.toISOString().slice(0, 10)];

describe("comparisonPeriods", () => {
  it("salı: pzt-sal, geçen pzt-sal ve geçen haftanın tamamı", () => {
    const p = comparisonPeriods(d("2026-12-01"), "hafta");
    expect(iso(p.current)).toEqual(["2026-11-30", "2026-12-01"]);
    expect(iso(p.previousSame)).toEqual(["2026-11-23", "2026-11-24"]);
    expect(iso(p.previousFull)).toEqual(["2026-11-23", "2026-11-29"]);
  });
  it("pazar günü haftanın son günüdür", () => {
    expect(iso(comparisonPeriods(d("2026-11-29"), "hafta").current)).toEqual(["2026-11-23", "2026-11-29"]);
  });
  it("31 Mart şubatı aşmaz, ocak önceki yıla geçer", () => {
    expect(iso(comparisonPeriods(d("2026-03-31"), "ay").previousSame)).toEqual(["2026-02-01", "2026-02-28"]);
    expect(iso(comparisonPeriods(d("2027-01-05"), "ay").previousFull)).toEqual(["2026-12-01", "2026-12-31"]);
  });
});

describe("changePercent", () => {
  it("artış, düşüş ve tanımsız", () => {
    expect(changePercent(new Decimal(150), new Decimal(100))).toBe("50.0");
    expect(changePercent(new Decimal(75), new Decimal(100))).toBe("-25.0");
    expect(changePercent(new Decimal(75), new Decimal(0))).toBeNull();
  });
});
