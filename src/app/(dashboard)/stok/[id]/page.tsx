import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePage } from "@/lib/auth/rbac";
import { UNIT_LABELS } from "@/components/ui";
import { ProductEdit } from "./product-edit";

export default async function UrunPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("/stok");
  const { id } = await params;
  const p = await db.product.findUnique({ where: { id } });
  if (!p) notFound();
  const base = UNIT_LABELS[p.baseUnit], sales = UNIT_LABELS[p.salesUnit];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/stok" className="text-sm text-slate-500 hover:underline">‹ Stok</Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">{p.name}</h1>
        <p className="mt-1 text-sm text-slate-500">
          <span className="font-mono">{p.code}</span>{p.category && ` · ${p.category}`} · Stok birimi {base} · Satış birimi {sales}
          {p.baseUnit !== p.salesUnit && ` (1 ${sales} = ${Number(p.unitsPerSalesUnit)} ${base})`}
          {p.purchaseUnit && ` · Alış birimi ${UNIT_LABELS[p.purchaseUnit]} (= ${Number(p.unitsPerPurchaseUnit)} ${base})`}
        </p>
      </div>
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <ProductEdit
          id={p.id}
          readOnly={session.role === "DEPO"}
          salesUnit={sales}
          baseUnit={base}
          initial={{ name: p.name, vatRate: p.vatRate, criticalStockLevel: p.criticalStockLevel.toString(), listPrice: p.listPrice.toString(), costPrice: p.costPrice.toString(), isActive: p.isActive }}
        />
        <p className="mt-3 text-xs text-slate-500">Birimler değiştirilemez: geçmiş stok hareketleri bu birimlerle yazıldı. KDV ve fiyat değişikliği kesilmiş faturaları etkilemez.</p>
      </section>
    </div>
  );
}
