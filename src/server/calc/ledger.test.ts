import { describe, expect, it } from "vitest";
import {
  balanceOf,
  buildStatement,
  fxDifferenceMeaning,
  fxRevaluation,
  openReceivables,
  orderNeedsRiskApproval,
  riskStatus,
  type LedgerEntry,
} from "./ledger";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
let seq = 0;
const debit = (amount: number, date: string, due?: string): LedgerEntry => ({
  id: `e${++seq}`, direction: "DEBIT", amount, transactionDate: day(date), dueDate: due ? day(due) : null, kind: "INVOICE",
});
const credit = (amount: number, date: string): LedgerEntry => ({
  id: `e${++seq}`, direction: "CREDIT", amount, transactionDate: day(date), dueDate: null, kind: "PAYMENT",
});

describe("balanceOf", () => {
  it("borç − alacak; pozitif = cari bize borçlu", () => {
    expect(balanceOf([debit(1000, "2026-01-01"), credit(300, "2026-01-05")]).toNumber()).toBe(700);
  });
});

describe("buildStatement", () => {
  const entries = [
    debit(1000, "2026-01-10"),
    credit(400, "2026-02-05"),
    debit(250.5, "2026-03-01"),
    credit(100, "2026-03-20"),
  ];

  it("dönem öncesini devreden bakiyeye toplar, yürüyen bakiyeyi doğru taşır", () => {
    const st = buildStatement(entries, day("2026-02-01"), day("2026-03-31"));
    expect(st.openingBalance.toNumber()).toBe(1000);
    expect(st.lines.map((l) => l.runningBalance.toNumber())).toEqual([600, 850.5, 750.5]);
    expect(st.totalDebit.toNumber()).toBe(250.5);
    expect(st.totalCredit.toNumber()).toBe(500);
  });

  it("dönem sonu bakiyesi = devreden + borç − alacak", () => {
    const st = buildStatement(entries, day("2026-02-01"), day("2026-03-31"));
    expect(st.closingBalance.toNumber()).toBe(
      st.openingBalance.plus(st.totalDebit).minus(st.totalCredit).toNumber(),
    );
  });

  it("bitiş tarihinden sonraki hareketleri dahil etmez", () => {
    const st = buildStatement(entries, null, day("2026-02-28"));
    expect(st.closingBalance.toNumber()).toBe(600);
  });
});

describe("openReceivables (FIFO)", () => {
  it("tahsilat en eski vadeli borcu kapatır", () => {
    const open = openReceivables([
      debit(1000, "2026-01-01", "2026-01-31"),
      debit(500, "2026-02-01", "2026-02-28"),
      credit(1200, "2026-03-01"),
    ]);
    expect(open).toHaveLength(1);
    expect(open[0].dueDate).toEqual(day("2026-02-28"));
    expect(open[0].openAmount.toNumber()).toBe(300);
  });

  it("vade sırası kayıt sırasından farklıysa vadeye göre kapatır", () => {
    const open = openReceivables([
      debit(100, "2026-01-01", "2026-06-30"), // önce kesilmiş ama vadesi geç
      debit(100, "2026-02-01", "2026-02-15"),
      credit(100, "2026-03-01"),
    ]);
    expect(open.map((o) => o.dueDate)).toEqual([day("2026-06-30")]);
  });

  it("tahsilat borçtan fazlaysa açık alacak kalmaz", () => {
    expect(openReceivables([debit(100, "2026-01-01"), credit(150, "2026-01-02")])).toEqual([]);
  });

  it("vadesi olmayan borçta işlem tarihini kullanır", () => {
    const [item] = openReceivables([debit(100, "2026-04-01")]);
    expect(item.dueDate).toEqual(day("2026-04-01"));
  });
});

describe("riskStatus / orderNeedsRiskApproval", () => {
  it("limit tanımsızsa asla aşılmış sayılmaz", () => {
    expect(riskStatus({ balance: 1_000_000, limit: null }).exceeded).toBe(false);
    expect(orderNeedsRiskApproval({ balance: 1_000_000, limit: null, openOrdersTotal: 0, newOrderTotal: 1 })).toBe(false);
  });

  it("bakiye + açık siparişler limiti aşarsa aşılmış sayılır", () => {
    const status = riskStatus({ balance: 40_000, limit: 50_000, openOrdersTotal: 15_000 });
    expect(status.exposure.toNumber()).toBe(55_000);
    expect(status.exceeded).toBe(true);
    expect(status.usagePercent).toBe(110);
  });

  it("limite tam eşit olmak aşım değildir", () => {
    expect(orderNeedsRiskApproval({ balance: 30_000, limit: 50_000, openOrdersTotal: 0, newOrderTotal: 20_000 })).toBe(false);
    expect(orderNeedsRiskApproval({ balance: 30_000, limit: 50_000, openOrdersTotal: 0, newOrderTotal: 20_000.01 })).toBe(true);
  });

  it("alacaklı cari (avans) limiti artırmaz", () => {
    expect(riskStatus({ balance: -10_000, limit: 5_000, openOrdersTotal: 6_000 }).exceeded).toBe(true);
  });

  it('"peşin çalış" (limit 0) carinin her vadeli siparişi onaya düşer', () => {
    expect(orderNeedsRiskApproval({ balance: 0, limit: 0, openOrdersTotal: 0, newOrderTotal: 1 })).toBe(true);
  });
});

describe("fxRevaluation", () => {
  it("EUR borcumuzda kur artışı gider (aleyhimize) kur farkıdır", () => {
    // 31.12.2025'te 5.453,65 EUR borçluyuz (kur 50,2859); bugün kur 55,5058.
    const fx = fxRevaluation([{ direction: "CREDIT", amount: "5453.65", rate: "50.2859" }], "55.5058");
    expect(fx.balance.toString()).toBe("-5453.65");
    // 5.453,65 × 50,2859 = 274.241,698535 ; 5.453,65 × 55,5058 = 302.709,206170
    expect(fx.bookedTry.toFixed(2)).toBe("-274241.70");
    expect(fx.currentTry.toFixed(2)).toBe("-302709.21");
    // Fark yuvarlanmamış değerlerden hesaplanır (28.467,507635 → 28.467,51);
    // yuvarlanmış iki tutarın farkı (28.467,51) ile de tutarlı.
    expect(fx.difference.toFixed(2)).toBe("-28467.51");
    expect(fxDifferenceMeaning(fx)).toBe("GIDER");
  });

  it("EUR alacağımızda kur artışı gelir kur farkıdır", () => {
    const fx = fxRevaluation([{ direction: "DEBIT", amount: 1000, rate: 50 }], 55);
    expect(fx.difference.toNumber()).toBe(5000);
    expect(fxDifferenceMeaning(fx)).toBe("GELIR");
  });

  it("farklı kurlarla kaydedilmiş hareketleri ayrı ayrı değerler", () => {
    const fx = fxRevaluation(
      [
        { direction: "CREDIT", amount: 1000, rate: 50 }, // borçlandık: −50.000 TL
        { direction: "DEBIT", amount: 400, rate: 52 }, // ödedik: +20.800 TL
      ],
      55,
    );
    // Kalan borç 600 EUR × 55 = −33.000; kayıtlı değer −29.200; fark −3.800.
    expect(fx.difference.toNumber()).toBe(-3800);
  });
});
