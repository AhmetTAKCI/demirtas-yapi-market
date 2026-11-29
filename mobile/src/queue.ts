// ÇEVRİMDIŞI SİPARİŞ KUYRUĞU (Modül 08). Brif: "İnternet yokken çalışmalı;
// bağlantı geldiğinde siparişler sunucuya gönderilmeli ve aynı sipariş iki kez
// oluşmamalı." React/telefon bağımlılığı yoktur, queue.test.ts ile test edilir.
//
// Kayıp yok   : sipariş, gönderilmeden ÖNCE telefona yazılır.
// Çift yok    : benzersiz anahtar sipariş girilirken bir kez üretilir, her
//               denemede aynısı gider; sunucu aynı anahtarda mevcut siparişi döner.
//               (Yanıt yolda kaybolsa, uygulama gönderim sırasında kapansa bile.)
// Karışma yok : kayıtlar sunucu+kullanıcı kapsamına bağlıdır; başka satışçı giriş
//               yaparsa öncekinin siparişi onun adına gönderilmez.

export type OrderBody = {
  partyId: string;
  idempotencyKey: string;
  generalDiscountPercent: string;
  paymentTermDays: number;
  note?: string;
  items: { productId: string; quantity: string; unitPrice: string; lineDiscountPercent: string }[];
};

export type QueuedOrder = {
  key: string; // = body.idempotencyKey
  scope: string; // sunucu adresi | kullanıcı
  createdAt: string;
  partyId: string;
  partyName: string;
  total: string; // KDV dahil, ekranda gösterim ve yerel risk için
  body: OrderBody;
  state: "PENDING" | "SENT" | "FAILED";
  error?: string;
  number?: string;
  serverStatus?: string;
  sentAt?: string;
};

export type SendResult =
  | { kind: "sent"; number: string; status: string }
  | { kind: "retry" } // ağ yok, sunucu hatası, çakışma: kuyrukta kalır
  | { kind: "auth" } // oturum düştü: kuyrukta kalır, giriş istenir
  | { kind: "rejected"; error: string }; // iş kuralı: tekrar denemek sonucu değiştirmez

/**
 * Sunucu yanıtını yorumlar. Yanıtın GERÇEKTEN bizim sunucumuzdan geldiği
 * gövdeden anlaşılır: otel/kafe Wi-Fi giriş sayfaları her isteğe 200 + HTML döner,
 * buna "gönderildi" demek siparişi kaybettirirdi.
 */
export function interpretResponse(status: number, body: unknown): SendResult {
  const data = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if ((status === 200 || status === 201) && typeof data.orderId === "string" && typeof data.number === "string") {
    return { kind: "sent", number: data.number, status: String(data.status ?? "") };
  }
  if (typeof data.error !== "string") return { kind: "retry" };
  if (status === 401) return { kind: "auth" };
  if (status === 408 || status === 409 || status === 429 || status >= 500) return { kind: "retry" };
  if (status >= 400) return { kind: "rejected", error: data.error };
  return { kind: "retry" };
}

export interface QueueStorage {
  load(): Promise<QueuedOrder[]>;
  save(orders: QueuedOrder[]): Promise<void>;
}

const KEEP_SENT_MS = 7 * 24 * 60 * 60 * 1000;

export class OrderQueue {
  private lock: Promise<unknown> = Promise.resolve();
  private syncing = new Map<string, Promise<SyncSummary>>();

  constructor(private storage: QueueStorage, private now: () => number = Date.now) {}

  // Oku-değiştir-yaz işlemleri sıraya girer: eşitleme sürerken eklenen sipariş ezilmez.
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.lock.then(work, work);
    this.lock = next.catch(() => undefined);
    return next;
  }

  list(scope: string): Promise<QueuedOrder[]> {
    return this.exclusive(async () => (await this.storage.load()).filter((o) => o.scope === scope));
  }

  add(order: Omit<QueuedOrder, "state">): Promise<void> {
    return this.exclusive(async () => {
      const all = await this.storage.load();
      if (all.some((o) => o.key === order.key)) return; // çift dokunma
      await this.storage.save([...all, { ...order, state: "PENDING" }]);
    });
  }

  private patch(key: string, change: Partial<QueuedOrder>): Promise<void> {
    return this.exclusive(async () => {
      const all = await this.storage.load();
      await this.storage.save(all.map((o) => (o.key === key ? { ...o, ...change } : o)));
    });
  }

  /** Reddedilen siparişi satışçı gördükten sonra listeden kaldırır. Bekleyen sipariş silinemez. */
  dismiss(key: string): Promise<void> {
    return this.exclusive(async () => {
      const all = await this.storage.load();
      await this.storage.save(all.filter((o) => !(o.key === key && o.state === "FAILED")));
    });
  }

  /** Aynı anda tek eşitleme: bağlantı olayı ve düğme birlikte gelse de çift gönderim olmaz. */
  sync(scope: string, send: (order: QueuedOrder) => Promise<SendResult>): Promise<SyncSummary> {
    const running = this.syncing.get(scope);
    if (running) return running;
    const job = this.run(scope, send).finally(() => this.syncing.delete(scope));
    this.syncing.set(scope, job);
    return job;
  }

  private async run(scope: string, send: (order: QueuedOrder) => Promise<SendResult>): Promise<SyncSummary> {
    const summary: SyncSummary = { sent: 0, rejected: 0, waiting: 0, authRequired: false };
    const pending = (await this.list(scope)).filter((o) => o.state === "PENDING");
    for (const [index, order] of pending.entries()) {
      let result: SendResult;
      try {
        result = await send(order);
      } catch {
        result = { kind: "retry" }; // ağ hatası / zaman aşımı
      }
      if (result.kind === "sent") {
        await this.patch(order.key, { state: "SENT", number: result.number, serverStatus: result.status, sentAt: new Date(this.now()).toISOString(), error: undefined });
        summary.sent++;
      } else if (result.kind === "rejected") {
        await this.patch(order.key, { state: "FAILED", error: result.error });
        summary.rejected++;
      } else {
        // Sıra bozulmasın ve pil harcanmasın: ilk geçici hatada durulur, kalan bekler.
        summary.waiting = pending.length - index;
        summary.authRequired = result.kind === "auth";
        break;
      }
    }
    await this.exclusive(async () => {
      const all = await this.storage.load();
      const limit = this.now() - KEEP_SENT_MS;
      const kept = all.filter((o) => o.state !== "SENT" || Date.parse(o.createdAt) > limit);
      if (kept.length !== all.length) await this.storage.save(kept);
    });
    return summary;
  }
}

export type SyncSummary = { sent: number; rejected: number; waiting: number; authRequired: boolean };

/**
 * Sunucunun son bildirdiği riske eklenecek yerel tutar: henüz gönderilmemişler ve
 * son veri indirmesinden SONRA gönderilmiş olanlar. Satışçı çevrimdışıyken aynı
 * müşteriye üst üste sipariş girdiğinde limit aşımını görsün.
 */
export function ordersNotInSnapshot(orders: QueuedOrder[], partyId: string, syncedAt: string): QueuedOrder[] {
  return orders.filter(
    (o) => o.partyId === partyId && (o.state === "PENDING" || (o.state === "SENT" && Date.parse(o.sentAt ?? o.createdAt) > Date.parse(syncedAt))),
  );
}
