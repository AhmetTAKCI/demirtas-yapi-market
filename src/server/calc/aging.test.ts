import { describe, expect, it } from "vitest";
import { buildAgingReport, classifyAgingBucket, daysOverdue } from "./aging";

const ASOF = new Date("2026-06-30T00:00:00.000Z");

function daysAgo(n: number): Date {
  return new Date(ASOF.getTime() - n * 24 * 60 * 60 * 1000);
}

describe("classifyAgingBucket", () => {
  it("sınır değerleri doğru dilime atar", () => {
    expect(classifyAgingBucket(0)).toBe("0-30");
    expect(classifyAgingBucket(30)).toBe("0-30");
    expect(classifyAgingBucket(31)).toBe("31-60");
    expect(classifyAgingBucket(60)).toBe("31-60");
    expect(classifyAgingBucket(61)).toBe("61-90");
    expect(classifyAgingBucket(90)).toBe("61-90");
    expect(classifyAgingBucket(91)).toBe("90+");
  });
});

describe("daysOverdue", () => {
  it("vadesi henüz gelmemiş kayıt için 0 döner (negatif değil)", () => {
    const futureDue = new Date(ASOF.getTime() + 10 * 24 * 60 * 60 * 1000);
    expect(daysOverdue(futureDue, ASOF)).toBe(0);
  });

  it("vadesi geçmiş kayıt için geçen gün sayısını döner", () => {
    expect(daysOverdue(daysAgo(45), ASOF)).toBe(45);
  });
});

describe("buildAgingReport", () => {
  it("açık alacakları doğru dilimlere toplar", () => {
    const report = buildAgingReport(
      [
        { dueDate: daysAgo(5), openAmount: 1000 }, // 0-30
        { dueDate: daysAgo(40), openAmount: 2000 }, // 31-60
        { dueDate: daysAgo(75), openAmount: 3000 }, // 61-90
        { dueDate: daysAgo(120), openAmount: 4000 }, // 90+
        { dueDate: daysAgo(10), openAmount: 500 }, // 0-30 (ikinci kayıt, aynı dilim)
      ],
      ASOF,
    );

    expect(report["0-30"].toNumber()).toBe(1500);
    expect(report["31-60"].toNumber()).toBe(2000);
    expect(report["61-90"].toNumber()).toBe(3000);
    expect(report["90+"].toNumber()).toBe(4000);
  });

  it("negatif bakiyeyi reddeder", () => {
    expect(() =>
      buildAgingReport([{ dueDate: daysAgo(1), openAmount: -100 }], ASOF),
    ).toThrow(/negatif/);
  });
});
