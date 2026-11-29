"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BUTTON_CLASS, INPUT_CLASS, LABEL_CLASS } from "@/components/ui";
import { saveJson } from "@/components/save-json";

const ROLES = { PATRON: "Patron", MUHASEBE: "Muhasebe", DEPO: "Depo", SATISCI: "Satışçı" };
const RoleOptions = () => Object.entries(ROLES).map(([v, l]) => <option key={v} value={v}>{l}</option>);

export function NewUserForm() {
  const router = useRouter();
  const empty = { fullName: "", email: "", role: "SATISCI", password: "" };
  const [form, setForm] = useState(empty);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const error = await saveJson("/api/users", "POST", form);
    setBusy(false);
    setMessage(error ? { ok: false, text: error } : { ok: true, text: `${form.fullName} eklendi.` });
    if (!error) {
      setForm(empty);
      router.refresh();
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
      <div><label htmlFor="nu-name" className={LABEL_CLASS}>Ad soyad</label><input id="nu-name" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={INPUT_CLASS} /></div>
      <div><label htmlFor="nu-mail" className={LABEL_CLASS}>E-posta</label><input id="nu-mail" type="email" required autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={INPUT_CLASS} /></div>
      <div><label htmlFor="nu-role" className={LABEL_CLASS}>Rol</label><select id="nu-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={INPUT_CLASS}><RoleOptions /></select></div>
      <div><label htmlFor="nu-pass" className={LABEL_CLASS}>İlk parola</label><input id="nu-pass" type="password" required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={INPUT_CLASS} /></div>
      <button disabled={busy} className={BUTTON_CLASS}>{busy ? "Ekleniyor…" : "Kullanıcı ekle"}</button>
      {message && <p role="status" className={`text-sm sm:col-span-2 lg:col-span-5 ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
    </form>
  );
}

type User = { id: string; email: string; fullName: string; role: string; isActive: boolean };

export function UserRow({ user, isSelf }: { user: User; isSelf: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({ fullName: user.fullName, role: user.role, isActive: user.isActive });
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(action: Promise<string | null>, okText: string) {
    const error = await action;
    setMessage(error ? { ok: false, text: error } : { ok: true, text: okText });
    if (!error) router.refresh();
    return !error;
  }

  return (
    <tr className={user.isActive ? "align-top" : "bg-slate-50 align-top text-slate-400"}>
      <td className="px-4 py-2"><input aria-label="Ad soyad" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={INPUT_CLASS} /></td>
      <td className="px-4 py-3">{user.email}</td>
      <td className="px-4 py-2">
        <select aria-label="Rol" disabled={isSelf} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={INPUT_CLASS}><RoleOptions /></select>
      </td>
      <td className="px-4 py-3">
        <label className="flex items-center gap-2"><input type="checkbox" disabled={isSelf} checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />Aktif</label>
      </td>
      <td className="px-4 py-2">
        <button onClick={() => run(saveJson(`/api/users/${user.id}`, "PATCH", form), "Kaydedildi.")} className="rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white">Kaydet</button>
      </td>
      <td className="px-4 py-2">
        <div className="flex gap-2">
          <input aria-label="Yeni parola" type="password" autoComplete="new-password" placeholder="Yeni parola" value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT_CLASS} />
          <button
            disabled={!password}
            onClick={async () => (await run(saveJson(`/api/users/${user.id}/password`, "POST", { password }), "Parola değişti, açık oturumları kapatıldı.")) && setPassword("")}
            className="whitespace-nowrap rounded-md border border-slate-300 px-3 py-2 text-xs disabled:opacity-40"
          >
            Sıfırla
          </button>
        </div>
        {message && <p role="status" className={`mt-1 text-xs ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
      </td>
    </tr>
  );
}
