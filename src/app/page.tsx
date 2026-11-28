import Link from "next/link";

export default function HomePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 text-center">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Demirtaş Yapı Market
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Ön muhasebe, stok ve saha satış sistemi.
        </p>
        <Link
          href="/giris"
          className="mt-6 inline-block rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Giriş yap
        </Link>
      </div>
    </main>
  );
}
