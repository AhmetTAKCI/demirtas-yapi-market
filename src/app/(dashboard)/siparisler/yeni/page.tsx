import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePage } from "@/lib/auth/rbac";
import { customerOptions, productOptions } from "@/server/sales/queries";
import { OrderForm } from "./order-form";

export default async function YeniSiparisPage() {
  const session = await requirePage("/siparisler");
  // Depo sipariş giremez (API de reddeder; burada sadece boş form göstermiyoruz).
  if (session.role === "DEPO") redirect("/siparisler");
  const [customers, products] = await Promise.all([customerOptions(session), productOptions()]);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/siparisler" className="text-sm text-slate-500 hover:underline">‹ Siparişler</Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">Yeni sipariş</h1>
      </div>
      <OrderForm customers={customers} products={products} isSalesperson={session.role === "SATISCI"} />
    </div>
  );
}
