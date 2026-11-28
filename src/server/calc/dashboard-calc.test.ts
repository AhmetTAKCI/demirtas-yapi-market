import { describe, expect, it } from "vitest";
import { cashForecast, productProfitability } from "./dashboard-calc";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const TODAY = day("2026-11-29");

describe("cashForecast", () => {
  it("bugünden bugün+30'a kadar (iki uç dahil) kapsar; bugün+31 dışarıda kalır", () => {
    const f = cashForecast(
      [
        { dueDate: day("2026-11-29"), amount: 100, source: "RECEIVABLE" }, // bugün: dahil
        // Bugün 30 gün vadeyle kesilen fatura: dahil olmalı (gerçek veride yakalanan durum).
        { dueDate: day("2026-12-29"), amount: 200, source: "RECEIVABLE" }, // bugün+30: dahil
        { dueDate: day("2026-12-30"), amount: 999, source: "CHECK" }, // bugün+31: hariç
      ],
      TODAY,
    );
    expect(f.days).toHaveLength(31);
    expect(f.totalReceivable.toNumber()).toBe(300);
    expect(f.totalCheck.toNumber()).toBe(0);
    expect(f.days[30].receivable.toNumber()).toBe(200);
  });

  it("vadesi geçmiş tutarları tahmine KATMAZ, ayrı gösterir", () => {
    const f = cashForecast(
      [
        { dueDate: day("2025-08-17"), amount: 16650.41, source: "RECEIVABLE" },
        { dueDate: day("2026-11-20"), amount: 5000, source: "CHECK" },
        { dueDate: day("2026-12-05"), amount: 1000, source: "RECEIVABLE" },
      ],
      TODAY,
    );
    expect(f.totalReceivable.toNumber()).toBe(1000);
    expect(f.totalCheck.toNumber()).toBe(0);
    expect(f.overdueReceivable.toNumber()).toBe(16650.41);
    expect(f.overdueCheck.toNumber()).toBe(5000);
  });

  it("aynı güne düşen kalemleri toplar ve haftalara doğru dağıtır", () => {
    const f = cashForecast(
      [
        { dueDate: day("2026-12-01"), amount: "0.10", source: "CHECK" },
        { dueDate: day("2026-12-01"), amount: "0.20", source: "CHECK" },
        { dueDate: day("2026-12-06"), amount: 50, source: "RECEIVABLE" }, // 8. gün → 2. hafta
      ],
      TODAY,
    );
    expect(f.days[2].check.toString()).toBe("0.3"); // ondalık kayıpsız
    expect(f.weeks).toHaveLength(5); // 7+7+7+7+3
    expect(f.weeks[0].check.toString()).toBe("0.3");
    expect(f.weeks[1].receivable.toNumber()).toBe(50);
    expect(f.weeks[4].start).toEqual(day("2026-12-27"));
    expect(f.weeks[4].end).toEqual(day("2026-12-29"));
  });

  it("sıfır/negatif tutarları yok sayar", () => {
    const f = cashForecast([{ dueDate: TODAY, amount: 0, source: "CHECK" }], TODAY);
    expect(f.totalCheck.toNumber()).toBe(0);
  });
});

describe("productProfitability", () => {
  const cement = { productId: "c", code: "CMN-0001", name: "Çimento", salesUnit: "TORBA", unitCost: 245 };

  it("kâr = KDV hariç net satış − miktar × birim maliyet; aynı ürünün satırlarını toplar", () => {
    const [row] = productProfitability([
      { ...cement, quantity: 60, netAmount: "15904.54" },
      { ...cement, quantity: 40, netAmount: "10603.03" },
    ]);
    expect(row.quantity.toNumber()).toBe(100);
    expect(row.revenue.toFixed(2)).toBe("26507.57");
    expect(row.cost.toFixed(2)).toBe("24500.00");
    expect(row.profit.toFixed(2)).toBe("2007.57");
    expect(row.marginPercent).toBe(7.6);
  });

  it("maliyetin altında satılan ürünü eksi kârla gösterir", () => {
    const [row] = productProfitability([
      { productId: "d", code: "DMR-0007", name: "Demir Ø20", salesUnit: "KG", quantity: 100, netAmount: "1853", unitCost: "26.33" },
    ]);
    expect(row.profit.toFixed(2)).toBe("-780.00");
    expect(row.marginPercent).toBe(-42.1);
  });

  it("en kârlıdan en az kârlıya sıralar", () => {
    const rows = productProfitability([
      { ...cement, productId: "a", quantity: 1, netAmount: 100, unitCost: 90 },
      { ...cement, productId: "b", quantity: 1, netAmount: 100, unitCost: 10 },
    ]);
    expect(rows.map((r) => r.productId)).toEqual(["b", "a"]);
  });
});
