import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { formatBalance, formatDate, formatMoney } from "@/components/ui";
import { AGING_BUCKET_KEYS } from "@/server/calc/aging";
import { getPartyDetail, kindLabel } from "@/server/cari/cari-service";
import { PartyForm, type PartyFormValues } from "../party-form";
import { RefreshRateButton } from "./refresh-rate-button";
import { PaymentForm } from "@/components/payment-form";
import { istanbulToday } from "@/server/fx/tcmb";

const TYPE_LABELS: Record<string, string> = { CUSTOMER: "Müşteri", SUPPLIER: "Tedarikçi", BOTH: "Müşteri ve tedarikçi" };

export default async function CariDetayPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("/cari");
  const { id } = await params;
  const [detail, session, salespeople] = await Promise.all([
    getPartyDetail(id),
    getSession(),
    db.user.findMany({ where: { role: "SATISCI", isActive: true }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
  ]);
  if (!detail) notFound();

  const { party, balance, statement, risk, aging, overdue, fx, openOrdersTotal } = detail;
  const currency = party.currency;
  const symbol = currency === "EUR" ? "€" : "₺";

  const formValues: PartyFormValues = {
    code: party.code,
    name: party.name,
    type: party.type,
    currency: party.currency,
    taxId: party.taxId ?? "",
    taxOffice: party.taxOffice ?? "",
    phone: party.phone ?? "",
    email: party.email ?? "",
    city: party.city ?? "",
    district: party.district ?? "",
    note: party.note ?? "",
    riskLimit: party.riskLimit?.toString() ?? "",
    isOrderBlocked: party.isOrderBlocked,
    isActive: party.isActive,
    salespersonId: party.salespersonId ?? "",
  };

  // Risk çubuğu: %100'ü geçse de çubuk taşmasın; yüzde metni gerçeği söyler.
  const usage = risk.usagePercent === null ? 0 : Math.min(risk.usagePercent, 100);
  const barColor = risk.exceeded ? "bg-red-500" : usage >= 80 ? "bg-amber-500" : "bg-green-500";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/cari" className="text-sm text-slate-500 hover:underline">‹ Cari hesaplar</Link>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{party.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="font-mono">{party.code}</span>
            <span>· {TYPE_LABELS[party.type]}</span>
            {party.city && <span>· {[party.district, party.city].filter(Boolean).join(" / ")}</span>}
            {party.salesperson && <span>· Satışçı: {party.salesperson.fullName}</span>}
            {party.isOrderBlocked && <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">Sipariş blokeli</span>}
            {!party.isActive && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs font-medium text-slate-600">Pasif</span>}
            {currency === "EUR" && <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-xs font-medium text-indigo-700">Euro cari</span>}
          </p>
          {party.note && <p className="mt-2 rounded-md bg-amber-50 px-3 py-1.5 text-sm text-amber-900">Not: {party.note}</p>}
        </div>
      </div>

      {/* Özet kartları */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Bakiye</div>
          <div className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{formatBalance(balance, currency)}</div>
          <div className="text-xs text-slate-400">(B) bize borçlu · (A) alacaklı</div>
        </div>
        <div className={`rounded-lg border p-4 ${overdue.gt(0) ? "border-red-200 bg-red-50" : "border-slate-200 bg-white"}`}>
          <div className={`text-xs ${overdue.gt(0) ? "text-red-700" : "text-slate-500"}`}>Vadesi geçen alacak</div>
          <div className={`mt-1 text-lg font-semibold tabular-nums ${overdue.gt(0) ? "text-red-800" : "text-slate-900"}`}>
            {formatMoney(overdue)} {symbol}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-2">
          <div className="flex items-baseline justify-between text-xs text-slate-500">
            <span>Risk limiti kullanımı</span>
            <span>
              {risk.limit === null
                ? "Limit tanımsız (kontrol yok)"
                : risk.limit.isZero()
                  ? "Peşin çalışılır (limit 0)"
                  : `${formatMoney(risk.exposure)} / ${formatMoney(risk.limit)} ₺ · %${risk.usagePercent}`}
            </span>
          </div>
          {risk.limit !== null && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full ${barColor}`} style={{ width: `${usage}%` }} />
            </div>
          )}
          <div className="mt-2 text-xs text-slate-500">
            Riske giren: bakiye + faturalanmamış açık siparişler ({formatMoney(openOrdersTotal)} ₺).
            {risk.exceeded && <span className="font-medium text-red-700"> Limit aşıldı — yeni siparişler patron onayına düşer.</span>}
          </div>
        </div>
      </div>

      {/* Dövizli cari: kur farkı */}
      {currency === "EUR" && (
        <section className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Kur farkı (TCMB döviz alış kuru)</h2>
              {fx ? (
                <p className="mt-1 text-xs text-slate-600">
                  Güncel kur: 1 € = {fx.current?.rate.replace(".", ",")} ₺ ({formatDate(fx.current?.date)} TCMB)
                  {fx.current?.stale && <span className="ml-1 font-medium text-amber-700">— TCMB&apos;ye ulaşılamadı, son bilinen kur</span>}
                </p>
              ) : (
                <p className="mt-1 text-xs text-amber-700">Kur bilgisi alınamadı; TCMB servisine ulaşılamıyor.</p>
              )}
            </div>
            <RefreshRateButton />
          </div>
          {fx && (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <div className="text-xs text-slate-500">Kayıt tarihlerindeki kurlarla TL karşılığı</div>
                <div className="font-semibold tabular-nums">{formatBalance(fx.revaluation.bookedTry, "TRY")}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Bugünkü kurla TL karşılığı</div>
                <div className="font-semibold tabular-nums">{formatBalance(fx.revaluation.currentTry, "TRY")}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Kur farkı</div>
                <div className={`font-semibold tabular-nums ${fx.meaning === "GIDER" ? "text-red-700" : fx.meaning === "GELIR" ? "text-green-700" : ""}`}>
                  {formatMoney(fx.revaluation.difference.abs())} ₺{" "}
                  {fx.meaning === "GIDER" ? "aleyhimize (kur farkı gideri)" : fx.meaning === "GELIR" ? "lehimize (kur farkı geliri)" : ""}
                </div>
              </div>
            </div>
          )}
          {fx && fx.missingRates > 0 && (
            <p className="mt-2 text-xs text-amber-700">{fx.missingRates} hareketin tarihine ait kur bulunamadı; hesaba katılmadı.</p>
          )}
        </section>
      )}

      {/* Yaşlandırma (bu cari) */}
      {aging && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Açık alacakların yaşlandırması</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {AGING_BUCKET_KEYS.map((k) => (
              <div key={k} className={`rounded-md p-3 ${k === "90+" && aging[k].gt(0) ? "bg-red-50" : "bg-slate-50"}`}>
                <div className="text-xs text-slate-500">{k} gün</div>
                <div className="font-semibold tabular-nums">{formatMoney(aging[k])} {symbol}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Ekstre */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-4">
          <h2 className="text-sm font-semibold text-slate-900">Cari hareketler</h2>
          {/* PDF için doğrudan API'ye GET: tarayıcı dosyayı indirir. */}
          <form action={`/api/parties/${party.id}/statement`} method="get" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="from" className="mb-1 block text-xs text-slate-500">Başlangıç</label>
              <input id="from" name="from" type="date" className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900" />
            </div>
            <div>
              <label htmlFor="to" className="mb-1 block text-xs text-slate-500">Bitiş</label>
              <input id="to" name="to" type="date" className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900" />
            </div>
            <button className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">Ekstre PDF indir</button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Tarih</th>
                <th className="px-4 py-2">Vade</th>
                <th className="px-4 py-2">Açıklama</th>
                <th className="px-4 py-2 text-right">Borç</th>
                <th className="px-4 py-2 text-right">Alacak</th>
                <th className="px-4 py-2 text-right">Bakiye</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {statement.lines.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Henüz hareket yok.</td></tr>
              )}
              {statement.lines.map((line) => (
                <tr key={line.id}>
                  <td className="whitespace-nowrap px-4 py-2">{formatDate(line.transactionDate)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-500">{formatDate(line.dueDate)}</td>
                  <td className="px-4 py-2">{kindLabel(line.kind)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{line.debit.isZero() ? "" : formatMoney(line.debit)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{line.credit.isZero() ? "" : formatMoney(line.credit)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{formatBalance(line.runningBalance, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tahsilat (TL cariler) */}
      {currency === "TRY" && (
        <details className="rounded-lg border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">Tahsilat gir</summary>
          <div className="mt-4">
            <PaymentForm partyId={party.id} today={istanbulToday().toISOString().slice(0, 10)} />
          </div>
        </details>
      )}

      {/* Düzenleme */}
      <details className="rounded-lg border border-slate-200 bg-white p-5">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">Cari kartını düzenle</summary>
        <div className="mt-4">
          <PartyForm mode="edit" partyId={party.id} initial={formValues} salespeople={salespeople} isPatron={session?.role === "PATRON"} />
        </div>
      </details>
    </div>
  );
}
