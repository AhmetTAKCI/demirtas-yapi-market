import { db } from "@/lib/db";
import { requirePage } from "@/lib/auth/rbac";
import { NewUserForm, UserRow } from "./user-forms";

export default async function KullanicilarPage() {
  const session = await requirePage("/kullanicilar");
  const users = await db.user.findMany({
    orderBy: [{ isActive: "desc" }, { role: "asc" }, { fullName: "asc" }],
    // Parola özeti sayfaya hiç taşınmaz.
    select: { id: true, email: true, fullName: true, role: true, isActive: true },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Kullanıcılar</h1>
        <p className="mt-1 text-sm text-slate-500">
          Kullanıcı silinmez, pasifleştirilir; geçmiş kayıtların sahibi kaybolmaz. Pasifleştirme ve parola sıfırlama açık oturumları anında kapatır.
        </p>
      </div>
      <section className="rounded-lg border border-slate-200 bg-white p-5"><NewUserForm /></section>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">Ad soyad</th><th className="px-4 py-2">E-posta</th><th className="px-4 py-2">Rol</th><th className="px-4 py-2">Durum</th><th className="px-4 py-2" /><th className="px-4 py-2">Parola sıfırla</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-800">
            {users.map((u) => <UserRow key={u.id} user={u} isSelf={u.id === session.userId} />)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
