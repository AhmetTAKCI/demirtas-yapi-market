// Asistanın kullanabildiği TEK yetenek kümesi (Modül 09): yalnız okuyan sorgular.
// Model SQL yazmaz, sadece bu listeden araç seçip parametre verir; parametreler
// zod ile doğrulanır. Bütün hesaplar burada (Decimal) yapılır, modele bırakılmaz.
import "server-only";
import Decimal from "decimal.js";
import { z } from "zod";
import { db, runReadOnly } from "@/lib/db";
import { addDays } from "@/server/calc/order-calc";
import { changePercent, comparisonPeriods, type Period } from "@/server/calc/period-calc";
import { AGING_BUCKET_KEYS } from "@/server/calc/aging";
import { getAgingReport, listParties } from "@/server/cari/cari-service";
import { getCashForecast, getProductProfitability, getTodaySummary } from "@/server/dashboard/dashboard-service";
import { istanbulToday } from "@/server/fx/tcmb";
import { fold } from "@/server/import/parsers";
import { listChecks, orderTotal } from "@/server/sales/queries";
import { getStockOverview } from "@/server/stock/stock-service";

// Araç sonucu hem modele gider hem ekranda tablo olarak gösterilir (kaynak veri).
export type ToolResult = { baslik: string; satirlar: Record<string, string | number | null>[]; not?: string };
type Tool = { description: string; schema: z.ZodType; run: (args: never) => Promise<ToolResult> };

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().startsWith(v), "Geçersiz tarih");
const limit = z.number().int().min(1).max(50).default(10);
const toDate = (s: string) => new Date(s + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const range = (p: Period) => `${iso(p.from)} / ${iso(p.to)}`;
const tl = (v: Decimal | { toString(): string }) => new Decimal(v.toString()).toFixed(2);

async function salesLines(p: Period, productSearch?: string) {
  const lines = await db.invoiceLine.findMany({
    where: { invoice: { invoiceDate: { gte: p.from, lte: p.to } } },
    select: {
      quantity: true, lineNetAmount: true, lineVatAmount: true,
      product: { select: { code: true, name: true, category: true, salesUnit: true } },
      orderItem: { select: { order: { select: { salesperson: { select: { fullName: true } } } } } },
      invoice: { select: { party: { select: { name: true } } } },
    },
  });
  if (!productSearch) return lines;
  const needle = fold(productSearch);
  return lines.filter((l) => fold(`${l.product.code} ${l.product.name} ${l.product.category ?? ""}`).includes(needle));
}
type Lines = Awaited<ReturnType<typeof salesLines>>;
const net = (lines: Lines) => lines.reduce((s, l) => s.plus(l.lineNetAmount.toString()), new Decimal(0));
const gross = (lines: Lines) => lines.reduce((s, l) => s.plus(l.lineNetAmount.toString()).plus(l.lineVatAmount.toString()), new Decimal(0));
// Farklı birimler (torba + kg) toplanmaz; birim birim yazılır.
function quantities(lines: Lines): string {
  const byUnit = new Map<string, Decimal>();
  for (const l of lines) byUnit.set(l.product.salesUnit, (byUnit.get(l.product.salesUnit) ?? new Decimal(0)).plus(l.quantity.toString()));
  return [...byUnit].map(([u, q]) => `${q} ${u.toLowerCase()}`).join(", ") || "0";
}

function tool<S extends z.ZodType>(description: string, schema: S, run: (args: z.output<S>) => Promise<ToolResult>): Tool {
  return { description, schema, run: run as Tool["run"] };
}

export const TOOLS: Record<string, Tool> = {
  en_borclu_musteriler: tool(
    "Borcu en yüksek müşteriler, BUGÜNKÜ bakiyeye veya vadesi geçmiş tutara göre (TL).",
    z.object({ limit, siralama: z.enum(["bakiye", "vadesi_gecmis"]).default("bakiye") }),
    async (a) => {
      const { rows } = await listAllCustomers();
      const key = a.siralama === "bakiye" ? "balance" : "overdue";
      const top = rows.filter((r) => r[key].gt(0)).sort((x, y) => y[key].comparedTo(x[key])).slice(0, a.limit);
      return {
        baslik: `En borçlu müşteriler (${iso(istanbulToday())})`,
        satirlar: top.map((r) => ({ musteri: r.name, bakiye_tl: tl(r.balance), vadesi_gecmis_tl: tl(r.overdue), satisci: r.salesperson })),
        not: "Bakiye bugün itibarıyladır, aya özel değildir.",
      };
    },
  ),
  musteri_durumu: tool(
    "Adı, kodu veya vergi numarasıyla bulunan carilerin bakiyesi, vadesi geçen tutarı ve risk limiti.",
    z.object({ arama: z.string().min(2).max(100) }),
    async (a) => {
      const { rows } = await allParties({ q: a.arama });
      return {
        baslik: `Cari: ${a.arama}`,
        satirlar: rows.slice(0, 15).map((r) => ({
          ad: r.name, bakiye: tl(r.balance), para_birimi: r.currency, vadesi_gecmis: tl(r.overdue),
          risk_limiti: r.risk.limit === null ? "tanımsız" : tl(r.risk.limit), limit_asildi: r.risk.exceeded ? "evet" : "hayır", siparis_blokesi: r.isOrderBlocked ? "var" : "yok",
        })),
        not: rows.length > 15 ? `${rows.length} kayıttan ilk 15'i.` : "Artı bakiye: cari bize borçlu; eksi: biz borçluyuz.",
      };
    },
  ),
  alacak_yaslandirma: tool("Açık alacakların 0-30, 31-60, 61-90, 90+ gün dilimlerine dağılımı ve vadesi geçen toplam.", z.object({}), async () => {
    const r = await getAgingReport();
    return { baslik: "Alacak yaşlandırma (TL)", satirlar: [...AGING_BUCKET_KEYS.map((k) => ({ dilim: `${k} gün`, tutar_tl: tl(r.totals[k]) })), { dilim: "toplam", tutar_tl: tl(r.grandTotal) }, { dilim: "vadesi geçmiş", tutar_tl: tl(r.overdueTotal) }] };
  }),
  satis_karsilastir: tool(
    "Bu hafta/ay faturalanan satışı önceki hafta/ayla karşılaştırır. 'Geçen haftaya göre çimento' gibi sorular için. urun: ürün adı/kategori araması, boşsa tüm ürünler.",
    z.object({ donem: z.enum(["hafta", "ay"]), urun: z.string().max(60).optional() }),
    async (a) => {
      const p = comparisonPeriods(istanbulToday(), a.donem);
      const cur = await salesLines(p.current, a.urun);
      const same = await salesLines(p.previousSame, a.urun);
      const full = await salesLines(p.previousFull, a.urun);
      const row = (label: string, period: Period, lines: Lines, change: boolean) => ({
        donem: label, tarih: range(period), miktar: quantities(lines), net_tl: tl(net(lines)),
        bu_doneme_gore_degisim_yuzde: change ? (changePercent(net(cur), net(lines)) ?? "önceki dönemde satış yok") : "",
      });
      return {
        baslik: `Satış karşılaştırma: ${a.urun || "tüm ürünler"}`,
        satirlar: [row(`bu ${a.donem} (bugüne kadar)`, p.current, cur, false), row(`önceki ${a.donem}, aynı günler`, p.previousSame, same, true), row(`önceki ${a.donem}, tamamı`, p.previousFull, full, true)],
        not: "Yüzde: bu dönemin cirosu o satırdaki döneme göre ne kadar değişti. Tutarlar faturalanmış ve KDV hariç.",
      };
    },
  ),
  satis_dagilimi: tool(
    "Tarih aralığında faturalanan satışın ürün, müşteri veya satışçı kırılımı, büyükten küçüğe.",
    z.object({ baslangic: day, bitis: day, kirilim: z.enum(["urun", "musteri", "satisci"]), urun: z.string().max(60).optional(), limit }),
    async (a) => {
      const lines = await salesLines({ from: toDate(a.baslangic), to: toDate(a.bitis) }, a.urun);
      const groups = new Map<string, Lines>();
      for (const l of lines) {
        const k = a.kirilim === "urun" ? l.product.name : a.kirilim === "musteri" ? l.invoice.party.name : (l.orderItem?.order.salesperson.fullName ?? "belirsiz");
        groups.set(k, [...(groups.get(k) ?? []), l]);
      }
      const sorted = [...groups].sort((x, y) => net(y[1]).comparedTo(net(x[1])));
      return {
        baslik: `Satış dağılımı ${a.baslangic} / ${a.bitis}`,
        satirlar: [...sorted.slice(0, a.limit).map(([ad, l]) => ({ ad, miktar: quantities(l), net_tl: tl(net(l)), kdv_dahil_tl: tl(gross(l)) })), { ad: "GENEL TOPLAM", miktar: quantities(lines), net_tl: tl(net(lines)), kdv_dahil_tl: tl(gross(lines)) }],
      };
    },
  ),
  tahsilat_ozeti: tool("Tarih aralığında yapılan tahsilatlar, ödeme şekline göre.", z.object({ baslangic: day, bitis: day }), async (a) => {
    const rows = await db.payment.groupBy({ by: ["method"], where: { paidAt: { gte: toDate(a.baslangic), lte: toDate(a.bitis) } }, _sum: { amount: true }, _count: true });
    const label: Record<string, string> = { CASH: "nakit", BANK_TRANSFER: "havale/EFT", CREDIT_CARD: "kredi kartı", CHECK: "çek" };
    const total = rows.reduce((s, r) => s.plus(r._sum.amount?.toString() ?? 0), new Decimal(0));
    return { baslik: `Tahsilat ${a.baslangic} / ${a.bitis}`, satirlar: [...rows.map((r) => ({ sekil: label[r.method], adet: r._count, tutar_tl: tl(r._sum.amount ?? 0) })), { sekil: "toplam", adet: rows.reduce((s, r) => s + r._count, 0), tutar_tl: tl(total) }] };
  }),
  gunun_ozeti: tool("Bugünün satış, tahsilat, sipariş ve onay bekleyen özeti.", z.object({}), async () => {
    const t = await getTodaySummary(istanbulToday());
    return { baslik: `Bugün (${iso(istanbulToday())})`, satirlar: [{ fatura_adedi: t.invoiceCount, satis_kdv_dahil_tl: tl(t.salesGross), satis_net_tl: tl(t.salesNet), tahsilat_tl: tl(t.collections), siparis: t.ordersToday, onay_bekleyen: t.pendingApprovals, yedi_gunde_vadesi_gelen_veya_gecmis_cek: t.checksDueThisWeek }] };
  }),
  onay_bekleyen_siparisler: tool("Risk limiti aşıldığı için patron onayı bekleyen siparişler.", z.object({}), async () => {
    const orders = await db.order.findMany({ where: { status: "PENDING_RISK_APPROVAL" }, include: { items: true, party: { select: { name: true } }, salesperson: { select: { fullName: true } } }, orderBy: { createdAt: "asc" }, take: 50 });
    return { baslik: "Onay bekleyen siparişler", satirlar: orders.map((o) => ({ no: o.number, musteri: o.party.name, satisci: o.salesperson.fullName, tutar_tl: tl(orderTotal(o).grandTotal) })) };
  }),
  stok_durumu: tool("Ürün stokları (temel birim). urun: arama; sadece_kritik: kritik seviyenin altındakiler.", z.object({ urun: z.string().max(60).optional(), sadece_kritik: z.boolean().default(false), limit: limit.default(30) }), async (a) => {
    const needle = fold(a.urun ?? "");
    const rows = (await getStockOverview()).filter((r) => fold(`${r.code} ${r.name}`).includes(needle) && (!a.sadece_kritik || r.isCritical));
    return { baslik: "Stok durumu", satirlar: rows.slice(0, a.limit).map((r) => ({ kod: r.code, urun: r.name, miktar: r.total, birim: r.baseUnit.toLowerCase(), kritik: r.isCritical ? "evet" : "hayır" })), not: rows.length > a.limit ? `Toplam ${rows.length} ürün bulundu, yalnız ilk ${a.limit} tanesi listelendi.` : `${rows.length} ürün bulundu.` };
  }),
  nakit_tahmini: tool("Önümüzdeki 30 günde kasaya girmesi beklenen para (açık alacak vadeleri ve çekler).", z.object({}), async () => {
    const f = await getCashForecast(istanbulToday());
    return {
      baslik: "30 günlük nakit girişi tahmini",
      satirlar: [
        ...f.weeks.map((w) => ({ donem: `${iso(w.start)} / ${iso(w.end)}`, cek_tl: tl(w.check), acik_alacak_tl: tl(w.receivable), toplam_tl: tl(w.check.plus(w.receivable)) })),
        { donem: "30 GÜN TOPLAM", cek_tl: tl(f.totalCheck), acik_alacak_tl: tl(f.totalReceivable), toplam_tl: tl(f.totalCheck.plus(f.totalReceivable)) },
        { donem: "vadesi geçmiş (tahmine dahil değil)", cek_tl: tl(f.overdueCheck), acik_alacak_tl: tl(f.overdueReceivable), toplam_tl: tl(f.overdueCheck.plus(f.overdueReceivable)) },
      ],
    };
  }),
  cek_portfoyu: tool("Portföyde bekleyen çekler, vadeye göre.", z.object({ limit }), async (a) => {
    const pending = (await listChecks()).filter((c) => c.status === "PENDING").sort((x, y) => x.dueDate.getTime() - y.dueDate.getTime());
    const total = pending.reduce((s, c) => s.plus(c.payment.amount.toString()), new Decimal(0));
    return { baslik: "Bekleyen çekler", satirlar: pending.slice(0, a.limit).map((c) => ({ vade: iso(c.dueDate), banka: c.bankName, cek_no: c.checkNumber, tutar_tl: tl(c.payment.amount) })), not: `${pending.length} çek, toplam ${tl(total)} TL.` };
  }),
  urun_karliligi: tool("Tarih aralığında ürün bazında kâr, en kârlıdan veya en kârsızdan başlayarak.", z.object({ baslangic: day, bitis: day, sira: z.enum(["en_karli", "en_karsiz"]).default("en_karli"), limit }), async (a) => {
    const rows = [...(await getProductProfitability(toDate(a.baslangic), toDate(a.bitis)))].sort((x, y) => y.profit.comparedTo(x.profit));
    if (a.sira === "en_karsiz") rows.reverse();
    return { baslik: `Ürün kârlılığı ${a.baslangic} / ${a.bitis}`, satirlar: rows.slice(0, a.limit).map((r) => ({ kod: r.code, urun: r.name, miktar: r.quantity.toString(), birim: r.salesUnit.toLowerCase(), ciro_tl: tl(r.revenue), maliyet_tl: tl(r.cost), kar_tl: tl(r.profit), kar_yuzde: r.marginPercent })) };
  }),
};

async function allParties(filters: Parameters<typeof listParties>[0]) {
  // listParties sayfalıdır; asistan tüm kayıtlar üzerinden sıralamalı.
  const rows: Awaited<ReturnType<typeof listParties>>["rows"] = [];
  for (let page = 1; page <= 100; page++) {
    const result = await listParties({ ...filters, page });
    rows.push(...result.rows);
    if (rows.length >= result.total || result.rows.length === 0) break;
  }
  return { rows };
}
async function listAllCustomers() {
  const { rows } = await allParties({ type: "CUSTOMER" });
  return { rows: rows.filter((r) => r.currency === "TRY") };
}

/** Aracı salt okunur veritabanı işleminde çalıştırır. Geçersiz istek modele metin hata olarak döner. */
export async function runTool(name: string, rawArgs: string): Promise<ToolResult | { hata: string }> {
  if (!Object.hasOwn(TOOLS, name)) return { hata: `Böyle bir araç yok: ${name}` };
  let args: unknown;
  try {
    args = TOOLS[name].schema.parse(JSON.parse(rawArgs || "{}"));
  } catch (e) {
    return { hata: `Parametre geçersiz: ${(e as Error).message.slice(0, 300)}` };
  }
  return runReadOnly(() => TOOLS[name].run(args as never));
}

export const toolDefinitions = () =>
  Object.entries(TOOLS).map(([name, t]) => {
    const { $schema: _omit, ...parameters } = z.toJSONSchema(t.schema, { io: "input" }) as Record<string, unknown>;
    void _omit;
    return { type: "function" as const, function: { name, description: t.description, parameters } };
  });

export const todayContext = () => {
  const t = istanbulToday();
  return `${iso(t)} (${new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" }).format(t)}), dün ${iso(addDays(t, -1))}`;
};
