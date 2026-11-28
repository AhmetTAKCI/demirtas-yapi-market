// Henüz tamamlanmamış modüller için geçici ekran. Brif "yarım kalanı nasıl
// raporladığınız bitirdiğiniz madde kadar önemlidir" diyor; bu yüzden
// sessizce boş bir sayfa göstermek yerine durumu açıkça yazıyoruz.
export function ModulePlaceholder({
  moduleCode,
  title,
  description,
}: {
  moduleCode: string;
  title: string;
  description: string;
}) {
  return (
    <div className="max-w-xl rounded-lg border border-dashed border-slate-300 bg-white p-6">
      <span className="text-xs font-mono font-semibold text-orange-600">
        {moduleCode}
      </span>
      <h1 className="mt-1 text-lg font-semibold text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-500">{description}</p>
      <p className="mt-4 text-xs text-slate-400">
        Durum: geliştirme sürüyor — ayrıntı için README.md içindeki ilerleme
        tablosuna bakın.
      </p>
    </div>
  );
}
