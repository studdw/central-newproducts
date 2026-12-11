/** Gráficos leves em SVG/HTML, sem dependências externas. Mostram mensagem quando não há dados. */
type Pt = { label: string; value: number };

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }));

export function NoData({ text = "Sem dados suficientes para este gráfico." }: { text?: string }) {
  return <div className="ch-empty">{text}</div>;
}

/** Barras horizontais: bom para rankings (empresas, especialidades). */
export function BarList({ data, color = "var(--brand)", max = 12, suffix = "" }: { data: Pt[]; color?: string; max?: number; suffix?: string }) {
  const rows = (data || []).filter((d) => Number.isFinite(d.value)).slice(0, max);
  if (!rows.length) return <NoData />;
  const top = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="ch-bars" role="list">
      {rows.map((r, i) => (
        <div key={r.label + i} className="ch-bar" role="listitem" title={`${r.label}: ${fmt(r.value)}${suffix}`}>
          <span className="ch-bar-label">{r.label}</span>
          <span className="ch-bar-track"><span className="ch-bar-fill" style={{ width: `${Math.max(2, (100 * r.value) / top)}%`, background: color, animationDelay: `${i * 40}ms` }} /></span>
          <span className="ch-bar-value">{fmt(r.value)}{suffix}</span>
        </div>
      ))}
    </div>
  );
}

/** Colunas verticais: séries curtas por período (registros por ano, eventos por mês). */
export function Columns({ data, color = "var(--brand)", height = 180 }: { data: Pt[]; color?: string; height?: number }) {
  const rows = (data || []).filter((d) => Number.isFinite(d.value));
  if (!rows.length) return <NoData />;
  const W = Math.max(320, rows.length * 44), H = height, pad = 26;
  const top = Math.max(...rows.map((r) => r.value), 1);
  const bw = (W - pad) / rows.length;
  return (
    <svg className="ch-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gráfico de colunas">
      <line x1={pad} y1={H - 22} x2={W} y2={H - 22} className="ch-axis" />
      {rows.map((r, i) => {
        const h = ((H - 50) * r.value) / top;
        const x = pad + i * bw + bw * 0.18;
        return (
          <g key={r.label + i}>
            <title>{`${r.label}: ${fmt(r.value)}`}</title>
            <rect x={x} y={H - 22 - h} width={bw * 0.64} height={h} rx={4} fill={color} className="ch-col" style={{ animationDelay: `${i * 30}ms` }} />
            <text x={x + bw * 0.32} y={H - 26 - h} textAnchor="middle" className="ch-val">{fmt(r.value)}</text>
            <text x={x + bw * 0.32} y={H - 6} textAnchor="middle" className="ch-lbl">{r.label.length > 7 ? r.label.slice(2) : r.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** Linha: evolução de uma série (mediana de preço, unidades vendidas). */
export function Line({ data, color = "var(--brand-strong, #0049FF)", height = 200, prefix = "" }: { data: Pt[]; color?: string; height?: number; prefix?: string }) {
  const rows = (data || []).filter((d) => Number.isFinite(d.value));
  if (rows.length < 2) return <NoData text="São necessários pelo menos dois períodos para mostrar a evolução." />;
  const W = 640, H = height, l = 56, r = 12, t = 14, b = 26;
  const vals = rows.map((d) => d.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo = lo * 0.9; hi = hi * 1.1 || 1; }
  const x = (i: number) => l + ((W - l - r) * i) / (rows.length - 1);
  const y = (v: number) => t + (H - t - b) * (1 - (v - lo) / (hi - lo));
  const pts = rows.map((d, i) => `${x(i)},${y(d.value)}`).join(" ");
  const step = Math.max(1, Math.ceil(rows.length / 8));
  return (
    <svg className="ch-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gráfico de linha">
      {[lo, (lo + hi) / 2, hi].map((v, i) => (
        <g key={i}><line x1={l} x2={W - r} y1={y(v)} y2={y(v)} className="ch-grid" /><text x={l - 6} y={y(v) + 4} textAnchor="end" className="ch-lbl">{prefix}{fmt(v)}</text></g>
      ))}
      <polyline points={`${l},${H - b} ${pts} ${W - r},${H - b}`} fill={color} opacity={0.08} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" className="ch-line" />
      {rows.map((d, i) => (
        <g key={d.label}>
          <circle cx={x(i)} cy={y(d.value)} r={3.5} fill="#fff" stroke={color} strokeWidth={2}><title>{`${d.label}: ${prefix}${fmt(d.value)}`}</title></circle>
          {i % step === 0 && <text x={x(i)} y={H - 6} textAnchor="middle" className="ch-lbl">{d.label}</text>}
        </g>
      ))}
    </svg>
  );
}
