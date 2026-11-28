export default function YetkisizPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 text-center">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Yetkiniz yok</h1>
        <p className="mt-2 text-sm text-slate-500">
          Bu sayfayı görüntülemek için gereken role sahip değilsiniz.
        </p>
      </div>
    </main>
  );
}
