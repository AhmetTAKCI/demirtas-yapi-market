import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { addDays, draftInvoice, gibDocumentNumber, orderNumber, planDispatch, uninvoicedAmount, type PricedLine } from "./order-calc";

const cimento = { id: "oi-cimento", label: "Çimento 50 kg", quantity: 100, shippedQuantity: 0 };
const demir = { id: "oi-demir", label: "İnşaat Demiri Ø8", quantity: 2500, shippedQuantity: 0 };

describe("planDispatch — kısmi sevkiyat (brif: 100 torbanın 60'ı bugün, 40'ı sonra)", () => {
  it("60 torba sevk edilince sipariş kısmi sevk durumuna geçer", () => {
    const plan = planDispatch([cimento], [{ orderItemId: cimento.id, quantity: 60 }]);
    expect(plan.orderStatusAfter).toBe("PARTIALLY_SHIPPED");
    expect(plan.shippedAfter.get(cimento.id)?.toNumber()).toBe(60);
  });

  it("kalan 40 torba da sevk edilince sipariş tamamen sevk edilmiş olur", () => {
    const plan = planDispatch([{ ...cimento, shippedQuantity: 60 }], [{ orderItemId: cimento.id, quantity: 40 }]);
    expect(plan.orderStatusAfter).toBe("FULLY_SHIPPED");
  });

  it("kalandan fazla sevkiyatı reddeder", () => {
    expect(() =>
      planDispatch([{ ...cimento, shippedQuantity: 60 }], [{ orderItemId: cimento.id, quantity: 41 }]),
    ).toThrow(/kalan 40 iken 41 sevk edilemez/);
  });

  it("çok satırlı siparişte bir satır tamamlansa da diğeri bekliyorsa kısmi kalır", () => {
    const plan = planDispatch([cimento, demir], [{ orderItemId: cimento.id, quantity: 100 }]);
    expect(plan.orderStatusAfter).toBe("PARTIALLY_SHIPPED");
    expect(plan.lines).toHaveLength(1);
  });

  it("miktarı 0 olan satırları irsaliyeye almaz; hepsi 0 ise reddeder", () => {
    expect(planDispatch([cimento, demir], [
      { orderItemId: cimento.id, quantity: 10 },
      { orderItemId: demir.id, quantity: 0 },
    ]).lines.map((l) => l.orderItemId)).toEqual([cimento.id]);
    expect(() => planDispatch([cimento], [{ orderItemId: cimento.id, quantity: 0 }])).toThrow(/en az bir/);
  });

  it("başka siparişin satırını ve aynı satırın iki kez girilmesini reddeder", () => {
    expect(() => planDispatch([cimento], [{ orderItemId: "yabanci", quantity: 1 }])).toThrow(/ait olmayan/);
    expect(() =>
      planDispatch([cimento], [{ orderItemId: cimento.id, quantity: 1 }, { orderItemId: cimento.id, quantity: 1 }]),
    ).toThrow(/iki kez/);
  });

  it("ondalıklı sevkiyatta (kg) kayıp yaşatmaz", () => {
    const item = { id: "x", label: "Demir", quantity: "0.3", shippedQuantity: "0.1" };
    expect(planDispatch([item], [{ orderItemId: "x", quantity: "0.2" }]).orderStatusAfter).toBe("FULLY_SHIPPED");
  });
});

describe("draftInvoice — karışık KDV, satır + genel iskonto", () => {
  // Gerçekçi bir sipariş: %20 KDV'li çimento (satır iskontolu), %20 KDV'li demir,
  // %1 KDV'li hurda; fatura altı %5 genel iskonto.
  const lines: PricedLine[] = [
    { orderItemId: "a", productId: "cmn", quantity: 100, unitPrice: "310.03", lineDiscountPercent: 10, vatRate: 20 },
    { orderItemId: "b", productId: "dmr", quantity: 2500, unitPrice: "31.79", lineDiscountPercent: 0, vatRate: 20 },
    { orderItemId: "c", productId: "krs", quantity: 300, unitPrice: "12.74", lineDiscountPercent: 0, vatRate: 1 },
  ];

  it("her satırı kendi KDV oranıyla hesaplar ve toplar", () => {
    const { lines: priced, totals } = draftInvoice(lines, 5);
    // Çimento: brüt 31.003,00 − satır isk. 3.100,30 = 27.902,70
    //         − genel isk. (27.902,70 × %5 = 1.395,135 → 1.395,14) = matrah 26.507,56
    //         KDV = 26.507,56 × %20 = 5.301,512 → 5.301,51
    expect(priced[0].result.generalDiscountAmount.toFixed(2)).toBe("1395.14");
    expect(priced[0].result.netAmount.toFixed(2)).toBe("26507.56");
    expect(priced[0].result.vatAmount.toFixed(2)).toBe("5301.51");
    // Hurda: 3.822,00 − %5 (191,10) = 3.630,90; KDV %1 = 36,309 → 36,31
    expect(priced[2].result.vatAmount.toFixed(2)).toBe("36.31");
    // Toplam KDV = satır KDV'lerinin toplamı (ortalama oran DEĞİL)
    const sumVat = priced.reduce((s, l) => s.plus(l.result.vatAmount), new Decimal(0));
    expect(totals.totalVat.toFixed(2)).toBe(sumVat.toFixed(2));
    expect(totals.grandTotal.toFixed(2)).toBe(
      priced.reduce((s, l) => s.plus(l.result.lineTotal), new Decimal(0)).toFixed(2),
    );
  });

  it("60 + 40 torbalık iki faturanın toplamı ile tek fatura arasında en fazla 2 kuruş yuvarlama farkı olur", () => {
    const one = draftInvoice([{ ...lines[0], quantity: 100 }], 5).totals.grandTotal;
    const sixty = draftInvoice([{ ...lines[0], quantity: 60 }], 5).totals.grandTotal;
    const forty = draftInvoice([{ ...lines[0], quantity: 40 }], 5).totals.grandTotal;
    // Satır başına en fazla 1 kuruş yuvarlama farkı kabul edilebilir (her fatura ayrı yuvarlanır).
    expect(sixty.plus(forty).minus(one).abs().lte("0.02")).toBe(true);
  });

  it("boş faturayı reddeder", () => {
    expect(() => draftInvoice([], 0)).toThrow(/en az bir satır/);
  });
});

describe("tarih ve belge numarası", () => {
  it("vade gününü ay/yıl sınırında doğru ekler", () => {
    expect(addDays(new Date(Date.UTC(2026, 11, 15)), 30)).toEqual(new Date(Date.UTC(2027, 0, 14)));
    expect(addDays(new Date(Date.UTC(2026, 1, 1)), 0)).toEqual(new Date(Date.UTC(2026, 1, 1)));
  });

  it("GİB biçiminde 16 karakterlik fatura numarası üretir", () => {
    const n = gibDocumentNumber("DYM", 2026, 1);
    expect(n).toBe("DYM2026000000001");
    expect(n).toHaveLength(16);
  });

  it("sipariş numarası üretir", () => {
    expect(orderNumber(2026, 42)).toBe("SP2026-000042");
  });
});

describe("uninvoicedAmount — risk limitine giren açık sipariş", () => {
  const line = { quantity: 100, unitPrice: "310.03", lineDiscountPercent: 10, vatRate: 20, generalDiscountPercent: 5 };

  it("genel iskontoyu da düşer (faturada çıkacak tutarla aynı)", () => {
    const invoice = draftInvoice([{ ...line, orderItemId: "a", productId: "p" }], 5).totals.grandTotal;
    expect(uninvoicedAmount({ ...line, invoicedQuantity: 0 }).eq(invoice)).toBe(true);
  });

  it("60'ı faturalanan 100 torbanın yalnız 40'ı açık sayılır; tamamı faturalanınca 0", () => {
    expect(uninvoicedAmount({ ...line, invoicedQuantity: 60 }).toFixed(2)).toBe("12723.64");
    expect(uninvoicedAmount({ ...line, invoicedQuantity: 100 }).toNumber()).toBe(0);
  });
});
