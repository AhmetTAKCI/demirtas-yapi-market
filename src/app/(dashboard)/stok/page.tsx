import Link from "next/link";
import { requirePage } from "@/lib/auth/rbac";
import { Role } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { formatQuantity, UNIT_LABELS } from "@/components/ui";
import { getRecentMovements, getStockOverview } from "@/server/stock/stock-service";
import { StockActions } from "./stock-actions";
import { ProductForm } from "./product-form";

const MOVEMENT_LABELS: Record<string, string> = {
  PURCHASE_IN: "Mal girişi",
  SALE_OUT: "Satış çıkışı",
  TRANSFER_OUT: "Transfer çıkışı",
  TRANSFER_IN: "Transfer girişi",
  ADJUSTMENT: "Sayım düzeltmesi",
  OPENING: "Açılış stoğu",
};

// "YYYY-MM-DD" -> o günün SONU (23:59:59.999). Kullanıcı "15 Mart'taki stok"
// dediğinde 15 Mart boyunca yapılan hareketler de dahil olmalı.
function parseAsOf(value: string | undefined): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T23:59:59.999+03:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export default async function StokPage({
  searchParams,
}: {
  searchParams: Promise<{ tarih?: string }>;
}) {
  await requirePage("/stok");
  const { tarih } = await searchParams;
  const asOf = parseAsOf(tarih);

  const [session, warehouses, overview, movements, products] = await Promise.all([
    getSession(),
    db.warehouse.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    getStockOverview(asOf),
    getRecentMovements(20),
    db.product.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, baseUnit: true, salesUnit: true, purchaseUnit: true },
    }),
  ]);

  // Formları göstermek SADECE kullanıcı deneyimi içindir; asıl yetki kontrolü
  // API rotalarındaki withApi([...]) çağrısındadır.
  const role = session?.role;
  const canMoveStock = role === Role.DEPO || role === Role.PATRON;
  const canCreateProduct = role === Role.PATRON || role === Role.MUHASEBE;
  const criticalCount = overview.filter((row) => row.isCritical).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Stok ve Depolar</h1>
          <p className="mt-1 text-sm text-slate-500">
            {asOf
              ? `${asOf.toLocaleDateString("tr-TR")} günü sonundaki stok durumu`
              : "Güncel stok durumu"}
            {criticalCount > 0 && (
              <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                {criticalCount} üründe kritik stok
              </span>
            )}
          </p>
        </div>

        {/* Basit bir GET formu: seçilen tarih URL'e ?tarih=... olarak yazılır,
            sayfa sunucuda o tarihe göre yeniden hesaplanır. */}
        <form className="flex items-end gap-2">
          <div>
            <label htmlFor="tarih" className="block text-xs font-medium text-slate-600 mb-1">
              Geçmiş bir günün stoğu
            </label>
            <input
              id="tarih"
              name="tarih"
              type="date"
              defaultValue={tarih ?? ""}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
            />
          </div>
          <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100">
            Göster
          </button>
          {asOf && (
            <Link href="/stok" className="px-2 py-1.5 text-sm text-orange-700 hover:underline">
              Bugüne dön
            </Link>
          )}
        </form>
      </div>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Kod</th>
              <th className="px-4 py-2">Ürün</th>
              {warehouses.map((w) => (
                <th key={w.id} className="px-4 py-2 text-right">{w.name}</th>
              ))}
              <th className="px-4 py-2 text-right">Toplam</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {overview.length === 0 && (
              <tr>
                <td colSpan={warehouses.length + 3} className="px-4 py-6 text-center text-slate-500">
                  Henüz ürün yok. Ürünler Excel aktarımıyla (Modül 06) veya aşağıdaki
                  formla eklenebilir.
                </td>
              </tr>
            )}
            {overview.map((row) => {
              const base = UNIT_LABELS[row.baseUnit] ?? row.baseUnit;
              const sales = UNIT_LABELS[row.salesUnit] ?? row.salesUnit;
              const showSalesEquivalent = row.salesUnit !== row.baseUnit;
              return (
                <tr key={row.productId} className={row.isCritical ? "bg-red-50" : undefined}>
                  <td className="px-4 py-2 font-mono text-xs text-slate-500">{row.code}</td>
                  <td className="px-4 py-2">
                    <Link href={`/stok/${row.productId}`} className="hover:underline">{row.name}</Link>
                    {row.isCritical && (
                      <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">
                        Kritik
                      </span>
                    )}
                  </td>
                  {warehouses.map((w) => (
                    <td key={w.id} className="px-4 py-2 text-right tabular-nums">
                      {formatQuantity(row.byWarehouse[w.id])} {base}
                    </td>
                  ))}
                  <td className="px-4 py-2 text-right tabular-nums font-medium">
                    {formatQuantity(row.total)} {base}
                    {showSalesEquivalent && (
                      <div className="text-xs font-normal text-slate-500">
                        ≈ {formatQuantity(Number(row.total) / Number(row.unitsPerSalesUnit), 2)} {sales}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {canMoveStock && products.length > 0 && (
        <StockActions
          products={products}
          warehouses={warehouses.map((w) => ({ id: w.id, name: w.name }))}
        />
      )}

      {canCreateProduct && <ProductForm />}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Son stok hareketleri</h2>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Tarih</th>
                <th className="px-4 py-2">İşlem</th>
                <th className="px-4 py-2">Ürün</th>
                <th className="px-4 py-2">Çıkan depo</th>
                <th className="px-4 py-2">Giren depo</th>
                <th className="px-4 py-2 text-right">Miktar</th>
                <th className="px-4 py-2">Kullanıcı</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {movements.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    Henüz hareket yok.
                  </td>
                </tr>
              )}
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-2 whitespace-nowrap text-slate-500">
                    {m.createdAt.toLocaleString("tr-TR")}
                  </td>
                  <td className="px-4 py-2">{MOVEMENT_LABELS[m.type] ?? m.type}</td>
                  <td className="px-4 py-2">{m.product.name}</td>
                  <td className="px-4 py-2">{m.sourceWarehouse?.name ?? "—"}</td>
                  <td className="px-4 py-2">{m.targetWarehouse?.name ?? "—"}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatQuantity(m.quantity.toString())}{" "}
                    {UNIT_LABELS[m.product.baseUnit] ?? m.product.baseUnit}
                  </td>
                  <td className="px-4 py-2 text-slate-500">{m.createdBy.fullName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
