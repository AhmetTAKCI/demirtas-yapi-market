"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { INPUT_CLASS } from "@/components/ui";

// Rol -> girişten sonra yönlendirilecek varsayılan sayfa. Kullanıcı belirli
// bir sayfaya gitmeye çalışıp login'e düştüyse (redirectTo parametresi) o
// sayfa önceliklidir; yoksa rolüne göre en anlamlı ekrana yönlendiririz.
const DEFAULT_ROUTE_BY_ROLE: Record<string, string> = {
  PATRON: "/panel",
  MUHASEBE: "/cari",
  DEPO: "/stok",
  SATISCI: "/siparisler",
};

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data.error ?? "Giriş başarısız.");
        return;
      }

      // Yalnız site içi yol kabul edilir: "//kotu.site" veya "https://..." gibi
      // değerler giriş sonrası kullanıcıyı başka siteye götüremesin.
      const requested = searchParams.get("redirectTo");
      const isInternal = requested !== null && /^\/(?![/\\])/.test(requested);
      router.push(isInternal ? requested : (DEFAULT_ROUTE_BY_ROLE[data.role] ?? "/"));
      router.refresh();
    } catch {
      setError("Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4">
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-slate-700">
          E-posta
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="username"
          // Telefon klavyelerinin ilk harfi büyütmesini ve otomatik düzeltmeyi kapatır.
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={`mt-1 ${INPUT_CLASS}`}
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-slate-700">
          Parola
        </label>
        {/* "Göster" düğmesi: parola büyük/küçük harfe duyarlıdır; kullanıcı ne
            yazdığını görebilirse "Demo" yerine "demo" yazdığını fark eder. */}
        <div className="relative mt-1">
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${INPUT_CLASS} pr-20`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {showPassword ? "Gizle" : "Göster"}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {isSubmitting ? "Giriş yapılıyor…" : "Giriş yap"}
      </button>
    </form>
  );
}
