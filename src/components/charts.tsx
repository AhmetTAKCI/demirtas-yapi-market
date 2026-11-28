// Panel grafikleri: sunucuda çizilen SVG (harici grafik kütüphanesi yok).
// Tasarım kuralları: tek y ekseni, ince çubuklar, üst köşesi yuvarlatılmış
// ve tabana oturan çubuk uçları, segmentler arası 2px boşluk, silik ızgara,
// her çubukta üzerine gelince değeri gösteren ipucu (<title>), iki seride
// açıklama kutusu. Renkler: kategorik palette 1. mavi, 2. turuncu.
const SERIES_1 = "#257de0";
const SERIES_2 = "#f47230";
const GRID = "#e2e8f0";
const TEXT = "#64748b";

const W = 640;
const H = 220;
const PAD = { top: 22, right: 8, bottom: 26, left: 52 };

/** Ekseni okunur kılan "yuvarlak" üst sınır: 1, 2, 2,5 veya 5 × 10^n. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * exp) return step * exp;
  return 10 * exp;
}

const compact = (n: number) =>
  `${new Intl.NumberFormat("tr-TR", { notation: "compact", maximumFractionDigits: 1 }).format(n)} ₺`;
const full = (n: number) =>
  `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺`;

/** Üstü 4px yuvarlatılmış, altı düz çubuk yolu (taban çizgisine oturur). */
function barPath(x: number, y: number, w: number, h: number, r = 4) {
  if (h <= 0) return "";
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

function Axis({ max }: { max: number }) {
  const plotH = H - PAD.top - PAD.bottom;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <g>
      {ticks.map((t) => {
        const y = PAD.top + plotH * (1 - t);
        return (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke={GRID} strokeWidth={1} />
            <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize={10} fill={TEXT}>{compact(max * t)}</text>
          </g>
        );
      })}
    </g>
  );
}

/** Tek seri günlük çubuk grafik (son 14 günün satışı). */
export function DailyBars({ data, label }: { data: Array<{ label: string; value: number; detail: string }>; label: string }) {
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / data.length;
  const barW = Math.min(28, slot - 4);
  const peak = data.reduce((best, d, i) => (d.value > data[best].value ? i : best), 0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      <Axis max={max} />
      {data.map((d, i) => {
        const h = (d.value / max) * plotH;
        const x = PAD.left + slot * i + (slot - barW) / 2;
        const y = PAD.top + plotH - h;
        return (
          <g key={i}>
            {/* Görünmez geniş alan: üzerine gelmeyi kolaylaştırır (çubuktan büyük hedef). */}
            <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={plotH} fill="transparent">
              <title>{d.detail}</title>
            </rect>
            <path d={barPath(x, y, barW, h)} fill={SERIES_1} pointerEvents="none" />
            {/* Seçici etiket: yalnız en yüksek gün (her çubuğa sayı yazılmaz). */}
            {i === peak && d.value > 0 && (
              <text x={x + barW / 2} y={y - 5} textAnchor="middle" fontSize={10} fill="#0f172a">{compact(d.value)}</text>
            )}
            {(i % 2 === 0 || i === data.length - 1) && (
              <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize={10} fill={TEXT}>{d.label}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** İki seri yığılmış haftalık çubuk grafik (nakit akışı tahmini). */
export function StackedWeeks({
  data,
  seriesNames,
  label,
}: {
  data: Array<{ label: string; a: number; b: number }>;
  seriesNames: [string, string];
  label: string;
}) {
  const max = niceMax(Math.max(...data.map((d) => d.a + d.b), 0));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / data.length;
  const barW = Math.min(56, slot - 24);
  const GAP = 2; // segmentler arası yüzey boşluğu

  return (
    <div>
      {/* Açıklama kutusu (2 seri) — renk tek başına kimlik taşımasın diye adlarıyla. */}
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SERIES_1 }} />{seriesNames[0]}</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SERIES_2 }} />{seriesNames[1]}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
        <Axis max={max} />
        {data.map((d, i) => {
          const x = PAD.left + slot * i + (slot - barW) / 2;
          const hA = (d.a / max) * plotH;
          const hB = (d.b / max) * plotH;
          const base = PAD.top + plotH;
          // Alttaki segment (a) tabana oturur; üstteki (b) 2px boşlukla üstüne biner
          // ve yalnız en üstteki segmentin köşeleri yuvarlatılır.
          const topIsB = hB > 0;
          return (
            <g key={i}>
              {hA > 0 && (
                <path d={topIsB ? `M${x},${base}V${base - hA}H${x + barW}V${base}Z` : barPath(x, base - hA, barW, hA)} fill={SERIES_1}>
                  <title>{`${d.label} · ${seriesNames[0]}: ${full(d.a)}`}</title>
                </path>
              )}
              {hB > 0 && (
                <path d={barPath(x, base - hA - (hA > 0 ? GAP : 0) - hB, barW, hB)} fill={SERIES_2}>
                  <title>{`${d.label} · ${seriesNames[1]}: ${full(d.b)}`}</title>
                </path>
              )}
              {d.a + d.b > 0 && (
                <text x={x + barW / 2} y={base - hA - hB - (hA > 0 && hB > 0 ? GAP : 0) - 5} textAnchor="middle" fontSize={10} fill="#0f172a">
                  {compact(d.a + d.b)}
                </text>
              )}
              <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize={10} fill={TEXT}>{d.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
