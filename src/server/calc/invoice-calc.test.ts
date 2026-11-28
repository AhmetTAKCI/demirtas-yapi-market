import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { calculateInvoiceLine, calculateInvoiceTotals } from "./invoice-calc";

function d(value: Decimal | string | number) {
  return new Decimal(value).toFixed(2);
}

describe("calculateInvoiceLine", () => {
  it("iskontosuz, tek KDV oranlı basit bir satırı doğru hesaplar", () => {
    // 10 torba çimento x 350 TL, %20 KDV, iskonto yok.
    const result = calculateInvoiceLine({
      quantity: 10,
      unitPrice: 350,
      lineDiscountPercent: 0,
      vatRate: 20,
    });

    expect(d(result.grossAmount)).toBe("3500.00");
    expect(d(result.netAmount)).toBe("3500.00");
    expect(d(result.vatAmount)).toBe("700.00");
    expect(d(result.lineTotal)).toBe("4200.00");
  });

  it("satır iskontosunu KDV matrahından önce düşer", () => {
    // 100 adet x 10 TL, %10 satır iskontosu, %1 KDV (gıda/temel ihtiyaç benzeri oran).
    const result = calculateInvoiceLine({
      quantity: 100,
      unitPrice: 10,
      lineDiscountPercent: 10,
      vatRate: 1,
    });

    expect(d(result.grossAmount)).toBe("1000.00");
    expect(d(result.lineDiscountAmount)).toBe("100.00");
    // Net = 1000 - 100 = 900; KDV = 900 * %1 = 9.
    expect(d(result.netAmount)).toBe("900.00");
    expect(d(result.vatAmount)).toBe("9.00");
    expect(d(result.lineTotal)).toBe("909.00");
  });

  it("satır iskontosu VE genel iskontoyu birlikte, doğru sırayla uygular", () => {
    // 1 adet x 1000 TL, %10 satır iskontosu, %5 genel iskonto, %20 KDV.
    // Satır iskontosu sonrası: 1000 * 0.9 = 900.
    // Genel iskonto sonrası:  900 * 0.95 = 855.
    // KDV: 855 * 0.20 = 171. Toplam: 1026.
    const result = calculateInvoiceLine(
      { quantity: 1, unitPrice: 1000, lineDiscountPercent: 10, vatRate: 20 },
      5,
    );

    expect(d(result.lineDiscountAmount)).toBe("100.00");
    expect(d(result.generalDiscountAmount)).toBe("45.00");
    expect(d(result.netAmount)).toBe("855.00");
    expect(d(result.vatAmount)).toBe("171.00");
    expect(d(result.lineTotal)).toBe("1026.00");
  });

  it("kuruş düzeyinde yarım-yukarı yuvarlar (ROUND_HALF_UP)", () => {
    // 3 adet x 0.005 birim fiyat farkı yaratacak bir senaryo:
    // 1 adet x 33.335 TL, iskonto/KDV yok -> tam 33.335, iki ondalığa
    // yuvarlanınca 33.34 olmalı (yukarı).
    const result = calculateInvoiceLine({
      quantity: 1,
      unitPrice: 33.335,
      lineDiscountPercent: 0,
      vatRate: 0,
    });

    expect(d(result.lineTotal)).toBe("33.34");
  });

  it("belge kendi içinde tutarlıdır: brüt − iskontolar = matrah, matrah + KDV = toplam", () => {
    // Uçtan uca testte yakalanan durum: 40 torba × 310,03, %10 satır + %5 genel, %20 KDV.
    const r = calculateInvoiceLine({ quantity: 40, unitPrice: "310.03", lineDiscountPercent: 10, vatRate: 20 }, 5);
    expect(d(r.netAmount)).toBe("10603.03");
    expect(d(r.vatAmount)).toBe("2120.61");
    expect(d(r.lineTotal)).toBe("12723.64"); // eski hatalı sürüm 12723.63 veriyordu

    // Rastgele çok sayıda girdide de iki eşitlik her zaman tutmalı.
    let seed = 42;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2000; i++) {
      const line = calculateInvoiceLine(
        {
          quantity: (rnd() * 1000).toFixed(3),
          unitPrice: (rnd() * 5000).toFixed(4),
          lineDiscountPercent: (rnd() * 30).toFixed(2),
          vatRate: [1, 10, 20][i % 3],
        },
        (rnd() * 15).toFixed(2),
      );
      expect(line.grossAmount.minus(line.lineDiscountAmount).minus(line.generalDiscountAmount).eq(line.netAmount)).toBe(true);
      expect(line.netAmount.plus(line.vatAmount).eq(line.lineTotal)).toBe(true);
      expect(line.netAmount.decimalPlaces()).toBeLessThanOrEqual(2);
    }
  });

  it("negatif miktarı reddeder", () => {
    expect(() =>
      calculateInvoiceLine({
        quantity: -1,
        unitPrice: 10,
        lineDiscountPercent: 0,
        vatRate: 20,
      }),
    ).toThrow(/negatif/);
  });

  it("100'den büyük iskonto yüzdesini reddeder", () => {
    expect(() =>
      calculateInvoiceLine({
        quantity: 1,
        unitPrice: 10,
        lineDiscountPercent: 150,
        vatRate: 20,
      }),
    ).toThrow(/0 ile 100/);
  });
});

describe("calculateInvoiceTotals", () => {
  it("karışık KDV oranlı satırları, her satırın kendi oranıyla toplar", () => {
    // Aynı faturada: %20 KDV'li bir ürün + %1 KDV'li bir ürün (brif örneği).
    const line1 = calculateInvoiceLine({
      quantity: 10,
      unitPrice: 100, // 1000 TL, %20 KDV -> 200 TL KDV.
      lineDiscountPercent: 0,
      vatRate: 20,
    });
    const line2 = calculateInvoiceLine({
      quantity: 10,
      unitPrice: 100, // 1000 TL, %1 KDV -> 10 TL KDV.
      lineDiscountPercent: 0,
      vatRate: 1,
    });

    const totals = calculateInvoiceTotals([line1, line2]);

    expect(d(totals.subtotalBeforeDiscount)).toBe("2000.00");
    // Yanlış bir "ortalama KDV oranı" yaklaşımı (%10.5 * 2000 = 210) ile
    // KARIŞTIRILMAMALI: doğru toplam 200 + 10 = 210 olsa da, bu rastgele
    // bir çakışmadır — oranlar farklı olduğunda (bkz. aşağıdaki satır
    // miktarları farklı senaryo) ortalama yöntem yanlış sonuç verirdi.
    expect(d(totals.totalVat)).toBe("210.00");
    expect(d(totals.grandTotal)).toBe("2210.00");
  });

  it("farklı miktarlı karışık KDV oranlarında ortalama-oran hatasına düşmez", () => {
    // %20 KDV'li 100 TL'lik satır + %1 KDV'li 900 TL'lik satır.
    // Yanlış "ortalama oran" yaklaşımı: toplam 1000 TL'ye tek bir
    // ağırlıklı ortalama oran uygulardı ve (yanlışlıkla) doğru sonuca
    // yakın bir şey üretebilirdi; biz oranları asla ortalamıyoruz, her
    // satırı kendi oranıyla hesaplayıp topluyoruz.
    const line1 = calculateInvoiceLine({
      quantity: 1,
      unitPrice: 100,
      lineDiscountPercent: 0,
      vatRate: 20,
    });
    const line2 = calculateInvoiceLine({
      quantity: 1,
      unitPrice: 900,
      lineDiscountPercent: 0,
      vatRate: 1,
    });

    const totals = calculateInvoiceTotals([line1, line2]);

    // Doğru KDV: 100*0.20 + 900*0.01 = 20 + 9 = 29.
    expect(d(totals.totalVat)).toBe("29.00");
    expect(d(totals.grandTotal)).toBe("1029.00");
  });
});
