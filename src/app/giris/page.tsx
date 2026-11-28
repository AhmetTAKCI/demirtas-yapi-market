import { Suspense } from "react";
import { LoginForm } from "./login-form";

// Giriş sayfası sunucu bileşeni; gerçek form mantığı ayrı bir istemci
// bileşeninde (login-form.tsx) çünkü state (input değerleri, hata mesajı)
// ve olay dinleyicileri (onSubmit) tarayıcıda çalışmak zorunda.
// Suspense sınırı: LoginForm içindeki useSearchParams, Next.js'in sayfayı
// statik olarak ön-render edebilmesi için bir Suspense sınırı gerektirir.
export default function GirisPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          Demirtaş Yapı Market
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Ön muhasebe ve stok sistemine giriş yapın.
        </p>
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
