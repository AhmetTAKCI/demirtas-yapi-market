import { requirePage } from "@/lib/auth/rbac";
import Link from "next/link";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { EMPTY_PARTY, PartyForm } from "../party-form";

export default async function YeniCariPage() {
  await requirePage("/cari");
  const [session, salespeople] = await Promise.all([
    getSession(),
    db.user.findMany({ where: { role: "SATISCI", isActive: true }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/cari" className="text-sm text-slate-500 hover:underline">‹ Cari hesaplar</Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">Yeni cari</h1>
      </div>
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <PartyForm mode="create" initial={EMPTY_PARTY} salespeople={salespeople} isPatron={session?.role === "PATRON"} />
      </section>
    </div>
  );
}
