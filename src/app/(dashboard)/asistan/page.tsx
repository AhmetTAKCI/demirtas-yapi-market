import { requirePage } from "@/lib/auth/rbac";
import { Chat } from "./chat";

export default async function AsistanPage() {
  await requirePage("/asistan");
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Yapay Zekâ Asistanı</h1>
        <p className="mt-1 text-sm text-slate-500">Sorunuzu yazın; yanıt sistemdeki veriden gelir. Asistan salt okunurdur, hiçbir kaydı değiştiremez.</p>
      </div>
      <Chat />
    </div>
  );
}
