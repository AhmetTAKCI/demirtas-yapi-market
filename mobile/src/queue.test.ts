import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { interpretResponse, OrderQueue, ordersNotInSnapshot, type QueuedOrder, type SendResult } from "./queue";

const order = (key: string, scope = "s|emre"): Omit<QueuedOrder, "state"> => ({
  key, scope, createdAt: "2026-11-29T10:00:00.000Z", partyId: "p1", partyName: "Tekin", total: "100",
  body: { partyId: "p1", idempotencyKey: key, generalDiscountPercent: "0", paymentTermDays: 30, items: [] },
});
// Telefonun kalıcı belleği: uygulama kapanıp açılsa da (yeni OrderQueue) kalır.
function disk() {
  let data = "[]";
  return {
    load: async () => JSON.parse(data) as QueuedOrder[],
    save: async (o: QueuedOrder[]) => { await new Promise((r) => setTimeout(r, 1)); data = JSON.stringify(o); },
  };
}
// Gerçek sunucunun davranışı: aynı anahtar → aynı sipariş.
function server() {
  const orders = new Map<string, string>();
  return {
    orders,
    accept: async (o: QueuedOrder): Promise<SendResult> => {
      if (!orders.has(o.body.idempotencyKey)) orders.set(o.body.idempotencyKey, `SP-${orders.size + 1}`);
      return { kind: "sent", number: orders.get(o.body.idempotencyKey)!, status: "APPROVED" };
    },
  };
}

describe("OrderQueue", () => {
  it("çevrimdışı siparişleri saklar, bağlantı gelince sırayla gönderir", async () => {
    const q = new OrderQueue(disk()), s = server();
    await q.add(order("a")); await q.add(order("b"));
    expect((await q.sync("s|emre", async () => { throw new Error("ağ yok"); })).waiting).toBe(2);
    expect((await q.sync("s|emre", s.accept)).sent).toBe(2);
    expect([...s.orders.keys()]).toEqual(["a", "b"]);
  });

  it("sunucu kaydedip yanıt yolda kaybolursa sipariş iki kez oluşmaz", async () => {
    const q = new OrderQueue(disk()), s = server();
    await q.add(order("a"));
    await q.sync("s|emre", async (o) => { await s.accept(o); throw new Error("bağlantı koptu"); });
    await q.sync("s|emre", s.accept);
    expect(s.orders.size).toBe(1);
    expect((await q.list("s|emre"))[0]).toMatchObject({ state: "SENT", number: "SP-1" });
  });

  it("uygulama gönderim sırasında kapanırsa sipariş kaybolmaz ve çiftlenmez", async () => {
    const d = disk(), s = server();
    const q1 = new OrderQueue(d);
    await q1.add(order("a"));
    void q1.sync("s|emre", async (o) => { await s.accept(o); return new Promise(() => {}); }); // asla dönmez
    await new Promise((r) => setTimeout(r, 20));
    const q2 = new OrderQueue(d); // yeniden açılış
    await q2.sync("s|emre", s.accept);
    expect(s.orders.size).toBe(1);
    expect((await q2.list("s|emre"))[0].state).toBe("SENT");
  });

  it("aynı anda iki eşitleme tek kez gönderir; çift dokunma tek sipariş olur", async () => {
    const q = new OrderQueue(disk()), s = server();
    let calls = 0;
    await Promise.all([q.add(order("a")), q.add(order("a"))]);
    const send = async (o: QueuedOrder) => { calls++; return s.accept(o); };
    await Promise.all([q.sync("s|emre", send), q.sync("s|emre", send)]);
    expect(calls).toBe(1);
    expect(await q.list("s|emre")).toHaveLength(1);
  });

  it("eşitleme sürerken eklenen sipariş ezilmez", async () => {
    const q = new OrderQueue(disk()), s = server();
    await q.add(order("a"));
    await q.sync("s|emre", async (o) => { await q.add(order("b")); return s.accept(o); });
    expect((await q.list("s|emre")).map((o) => [o.key, o.state])).toEqual([["a", "SENT"], ["b", "PENDING"]]);
  });

  it("başka satışçı girişinde öncekinin siparişi gönderilmez", async () => {
    const q = new OrderQueue(disk()), s = server();
    await q.add(order("a", "s|emre"));
    expect((await q.sync("s|mehmet", s.accept)).sent).toBe(0);
    expect(s.orders.size).toBe(0);
  });

  it("reddedilen sipariş diğerlerini engellemez; oturum düşerse hepsi bekler", async () => {
    const q = new OrderQueue(disk()), s = server();
    await q.add(order("a")); await q.add(order("b"));
    const r = await q.sync("s|emre", async (o) => (o.key === "a" ? { kind: "rejected", error: "Sipariş blokesi" } : s.accept(o)));
    expect(r).toMatchObject({ sent: 1, rejected: 1 });
    await q.dismiss("b"); // gönderilmiş silinmez
    expect(await q.list("s|emre")).toHaveLength(2);
    await q.add(order("c"));
    expect(await q.sync("s|emre", async () => ({ kind: "auth" }))).toMatchObject({ waiting: 1, authRequired: true });
  });
});

describe("interpretResponse", () => {
  it("Wi-Fi giriş sayfasının 200 + HTML yanıtını gönderildi saymaz", () => {
    expect(interpretResponse(200, "<html>").kind).toBe("retry");
    expect(interpretResponse(403, "<html>").kind).toBe("retry");
  });
  it.each([
    [201, { orderId: "x", number: "SP1", status: "APPROVED" }, "sent"],
    [200, { orderId: "x", number: "SP1", duplicate: true }, "sent"],
    [401, { error: "e" }, "auth"],
    [409, { error: "eşzamanlı" }, "retry"],
    [503, { error: "e" }, "retry"],
    [422, { error: "Sipariş blokesi" }, "rejected"],
  ])("%d → %s", (status, body, kind) => {
    expect(interpretResponse(status as number, body).kind).toBe(kind);
  });
});

it("yerel risk: bekleyenler ve son indirmeden sonra gönderilenler sayılır", () => {
  const all: QueuedOrder[] = [
    { ...order("a"), state: "PENDING" },
    // Sabah girilmiş ama son indirmeden SONRA gönderilmiş: hâlâ sayılmalı.
    { ...order("b"), state: "SENT", createdAt: "2026-11-29T07:00:00.000Z", sentAt: "2026-11-29T11:00:00.000Z" },
    { ...order("c"), state: "SENT", sentAt: "2026-11-29T08:00:00.000Z" },
    { ...order("d"), state: "FAILED" },
  ];
  expect(ordersNotInSnapshot(all, "p1", "2026-11-29T09:00:00.000Z").map((o) => o.key)).toEqual(["a", "b"]);
});

it("mobil hesap motoru web'dekinin birebir kopyasıdır", () => {
  const read = (p: string) => readFileSync(path.resolve(__dirname, p), "utf8").replace(/\r\n/g, "\n");
  expect(read("./invoice-calc.ts")).toBe(read("../../src/server/calc/invoice-calc.ts"));
});
