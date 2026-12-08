import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, qs } from "../api";
import { useApp } from "../context";
import { DECISION_COLOR, Empty, ErrorState, Loading, PhaseBadge, PriorityBadge, Reveal, STATUS_COLOR } from "../components/ui";
import { AssetSummary } from "../types";

const norm = (s?: string | null) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const DECISIONS = ["Atacar", "Expandir", "Defender", "Diferir", "Despriorizar"];
const STATUS_WEIGHT: Record<string, number> = { Forte: 1, "Em construção": 0.66, Parcial: 0.33, Ausente: 0 };
const SOFT: Record<string, string> = { Ausente: "#fdecea", Parcial: "#fdf3dc", "Em construção": "#e8f0fb", Forte: "#e7f7e8" };
const ACTIVE = ["Pré-Viabilidade", "Viabilidade", "Planejamento", "Execução"];

/* Geometria do alvo: anéis no centro, rótulos em colunas laterais (nunca se sobrepõem). */
const W = 900, H = 540, CX = 450, CY = 270;
const RING_R = [72, 118, 162, 202, 238];
const RING_FILL = ["url(#rdxCore)", "#e6f6e8", "#eef8f0", "#f4faf5", "#f9fcfa"];
const LABEL_GAP = 34;
const LABEL_X = RING_R[4] + 34;
const ELBOW_X = RING_R[4] + 16;

type Terr = { name: string; decision: string; note?: string | null };
type Placed = Terr & { x: number; y: number; r: number; assets: AssetSummary[]; gap: boolean; ring: number; side: 1 | -1; ly: number };

function layout(st: any, match: (t: string) => AssetSummary[]): Placed[] {
  const out: Placed[] = [];
  DECISIONS.forEach((d, ri) => {
    const list: Terr[] = (st.territories || []).filter((t: Terr) => t.decision === d);
    if (!list.length) return;
    const inner = ri === 0 ? 0 : RING_R[ri - 1];
    const band = RING_R[ri] - inner;
    const single = ri === 0 && list.length === 1;
    const mid = single ? 0 : ri === 0 ? (list.length > 4 ? 44 : 38) : inner + band / 2;
    const free = ri === 0 ? 110 : 44;                 // topo livre para o nome do anel
    const spanDeg = 360 - free;
    const arcLen = (mid * spanDeg * Math.PI) / 180;
    const cap = single ? 30 : arcLen / list.length / 2 - 3;
    const maxR = ri === 0 ? 28 : band / 2 - 3;
    list.forEach((t, i) => {
      const ang = ((-90 + free / 2 + (spanDeg / list.length) * (i + 0.5) + ri * 17) * Math.PI) / 180;
      const m = match(t.name);
      const x = CX + mid * Math.cos(ang);
      const y = CY + mid * Math.sin(ang);
      out.push({ ...t, ring: ri, assets: m, gap: m.length === 0 && ri <= 1,
        r: Math.max(9, Math.min(maxR, cap, 12 + 4 * Math.sqrt(m.length))),
        x, y, side: x >= CX ? 1 : -1, ly: y });
    });
  });
  // rótulos: cada lado ordenado por altura, com espaçamento mínimo e limites do quadro
  for (const side of [1, -1] as const) {
    const items = out.filter((p) => p.side === side).sort((a, b) => a.y - b.y);
    let prev = -Infinity;
    items.forEach((p) => { p.ly = Math.max(p.y, prev + LABEL_GAP, 22); prev = p.ly; });
    for (let i = items.length - 1; i >= 0; i--) {
      const limit = i === items.length - 1 ? H - 26 : items[i + 1].ly - LABEL_GAP;
      items[i].ly = Math.max(22, Math.min(items[i].ly, limit));
    }
  }
  return out;
}

export default function Radar() {
  const { meta } = useApp();
  const [params, setParams] = useSearchParams();
  const sp = params.get("sp") || "CARDIO";
  const view = params.get("v") === "quadro" ? "quadro" : "alvo";
  const [st, setSt] = useState<any>(null);
  const [assets, setAssets] = useState<AssetSummary[] | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const load = () => {
    setSt(null); setAssets(null); setErr(""); setSel(null);
    Promise.all([api.get(`/api/strategy/${sp}`), api.get(`/api/assets${qs({ specialty: sp, size: 500 })}`)])
      .then(([s, a]: any[]) => { setSt(s); setAssets(a.items); })
      .catch((e: any) => setErr(e.message));
  };
  useEffect(load, [sp]); // eslint-disable-line react-hooks/exhaustive-deps

  const setParam = (k: string, v: string) => { const p = new URLSearchParams(params); p.set(k, v); setParams(p, { replace: true }); };

  const match = (terr: string) => {
    const tokens = norm(terr).split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
    return (assets || []).filter((a) => a.libbs_phase !== "Descontinuado" && tokens.some((t) => norm(`${a.territory} ${a.name} ${a.molecule}`).includes(t)));
  };

  const placed: Placed[] = useMemo(() => (st && assets ? layout(st, match) : []), [st, assets]); // eslint-disable-line react-hooks/exhaustive-deps

  const journey = st?.journey || [];
  const coverage = journey.length ? Math.round(100 * journey.reduce((s: number, j: any) => s + (STATUS_WEIGHT[j.status] ?? 0), 0) / journey.length) : 0;
  const gaps = placed.filter((p) => p.gap);
  const decided = new Set(placed.map((t) => norm(t.name)));
  const loose: Record<string, AssetSummary[]> = {};
  (assets || []).forEach((a) => { if (a.territory && !decided.has(norm(a.territory))) (loose[a.territory] ||= []).push(a); });
  const current = placed.find((p) => p.name === sel) || null;
  const focus = hover || sel;
  const toggle = (name: string) => setSel(sel === name ? null : name);

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Radar estratégico</h1>
            <p className="lead" style={{ margin: 0 }}>Quanto mais perto do centro, maior a prioridade. O tamanho da bolha é o número de ativos. Contorno vermelho tracejado indica lacuna.</p>
          </div>
          <div className="actions"><Link to={`/estrategia?sp=${sp}`} className="btn dark">Editar estratégia</Link></div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 28 }}>
          <div className="row">
            <div className="seg">{meta?.specialties?.map((s: any) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => setParam("sp", s.code)}>{s.name}</button>)}</div>
            <span className="spacer" />
            <div className="view-toggle" role="group" aria-label="Visualização">
              <button type="button" className={view === "alvo" ? "on" : ""} onClick={() => setParam("v", "alvo")}>Alvo</button>
              <button type="button" className={view === "quadro" ? "on" : ""} onClick={() => setParam("v", "quadro")}>Quadro</button>
            </div>
          </div>

          {err ? <ErrorState text={err} onRetry={load} /> : !st || !assets ? <Loading rows={5} /> : (
            <>
              <div className="rd-kpis stagger">
                <div className="rd-kpi dark">
                  <div className="v">{coverage}%</div>
                  <div className="l">da jornada do paciente coberta</div>
                  <div className="cov-bar"><span style={{ width: `${coverage}%` }} /></div>
                </div>
                <div className="rd-kpi"><div className="v">{placed.filter((p) => p.ring === 0).length}</div><div className="l">territórios para atacar</div></div>
                <div className={`rd-kpi ${gaps.length ? "alert" : ""}`}><div className="v">{gaps.length}</div><div className="l">lacunas sem nenhum ativo</div></div>
                <div className="rd-kpi"><div className="v">{assets.filter((a) => ACTIVE.includes(a.libbs_phase)).length}</div><div className="l">ativos em fase ativa</div></div>
              </div>

              <Reveal className="card stack">
                <div className="row"><h2 className="h2">Jornada do paciente</h2><span className="spacer" />
                  <div className="target-legend" style={{ padding: 0 }}>{Object.keys(STATUS_COLOR).map((k) => <span key={k}><span className="dot" style={{ background: STATUS_COLOR[k] }} />{k}</span>)}</div></div>
                {journey.length === 0 ? <p className="muted" style={{ margin: 0 }}>Defina as fases da jornada na página Estratégia.</p> : (
                  <div className="metro">
                    {journey.map((j: any, i: number) => (
                      <div key={i} className="metro-step" title={j.note || undefined}
                        style={{ ["--c" as any]: STATUS_COLOR[j.status], ["--seg" as any]: STATUS_COLOR[j.status], ["--soft" as any]: SOFT[j.status], ["--d" as any]: `${i * 90}ms` }}>
                        <div className={`metro-node ${j.status === "Ausente" ? "absent" : ""}`}>{i + 1}</div>
                        <div className="metro-label">{j.phase}</div>
                        <span className="metro-status">{j.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Reveal>

              {(st.territories || []).length === 0 ? (
                <Empty title="Nenhum território decidido" text="Defina na página Estratégia quais territórios atacar, expandir, defender, diferir ou despriorizar."
                  action={<Link to={`/estrategia?sp=${sp}`} className="btn primary">Definir agora</Link>} />
              ) : view === "alvo" ? (
                <Reveal className="rdx-wrap">
                  <div className="rdx-card">
                    <svg className="rdx-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Alvo de decisão por território">
                      <defs>
                        <radialGradient id="rdxCore" cx="50%" cy="40%" r="65%">
                          <stop offset="0%" stopColor="#dcf6df" />
                          <stop offset="100%" stopColor="#b3e8b8" />
                        </radialGradient>
                        <filter id="rdxShadow" x="-50%" y="-50%" width="200%" height="200%">
                          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#0f2a1c" floodOpacity="0.22" />
                        </filter>
                      </defs>

                      {/* anéis */}
                      {[...DECISIONS].map((_, k) => DECISIONS.length - 1 - k).map((ri) => (
                        <circle key={ri} cx={CX} cy={CY} r={RING_R[ri]} fill={RING_FILL[ri]}
                          stroke={ri === 0 ? "none" : "#d6e8da"} strokeWidth={1.2} strokeDasharray={ri === 0 ? undefined : "3 5"}
                          className={`rdx-ring ${current && current.ring !== ri ? "dim" : ""}`} />
                      ))}
                      {/* eixos discretos */}
                      <line x1={CX - RING_R[4]} y1={CY} x2={CX + RING_R[4]} y2={CY} className="rdx-axis" />
                      <line x1={CX} y1={CY - RING_R[4]} x2={CX} y2={CY + RING_R[4]} className="rdx-axis" />
                      {/* nomes dos anéis, em pílulas no topo de cada faixa */}
                      {DECISIONS.map((d, ri) => {
                        const inner = ri === 0 ? 0 : RING_R[ri - 1];
                        const y = ri === 0 ? CY - RING_R[0] + 20 : CY - (inner + RING_R[ri]) / 2;
                        const w = d.length * 7.4 + 18;
                        return (
                          <g key={d} className="rdx-ringlabel">
                            {ri > 0 && <rect x={CX - w / 2} y={y - 10} width={w} height={20} rx={10} fill="#fff" stroke="#d6e8da" />}
                            <text x={CX} y={y + 4} textAnchor="middle" className={ri === 0 ? "core" : ""}>{d.toUpperCase()}</text>
                          </g>
                        );
                      })}

                      {/* linhas de chamada (abaixo das bolhas) */}
                      {placed.map((t) => {
                        const ex = CX + t.side * ELBOW_X;
                        const lx = CX + t.side * (LABEL_X - 6);
                        const sx = t.x + t.side * t.r;
                        return (
                          <path key={"l" + t.name} d={`M ${sx} ${t.y} L ${ex} ${t.ly} L ${lx} ${t.ly}`}
                            className={`rdx-leader ${focus && focus !== t.name ? "dim" : ""} ${focus === t.name ? "on" : ""}`}
                            style={{ stroke: t.gap ? "#e08a82" : undefined }} />
                        );
                      })}

                      {/* bolhas */}
                      {placed.map((t, i) => {
                        const color = t.gap ? "#fff" : DECISION_COLOR[t.decision];
                        return (
                          <g key={"b" + t.name} className={`rdx-bubble ${focus && focus !== t.name ? "dim" : ""} ${sel === t.name ? "on" : ""}`}
                            style={{ animationDelay: `${120 + i * 55}ms` }} tabIndex={0} role="button"
                            aria-label={`${t.name}: ${t.decision}, ${t.assets.length} ativo(s)${t.gap ? ", lacuna" : ""}`}
                            onMouseEnter={() => setHover(t.name)} onMouseLeave={() => setHover(null)}
                            onFocus={() => setHover(t.name)} onBlur={() => setHover(null)}
                            onClick={() => toggle(t.name)}
                            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(t.name); } }}>
                            {t.gap && <circle className="rdx-gapring" cx={t.x} cy={t.y} r={t.r + 5} />}
                            <circle className="rdx-dot" cx={t.x} cy={t.y} r={t.r} fill={color}
                              stroke={t.gap ? "#d9483b" : "#fff"} strokeWidth={t.gap ? 2 : 3} filter="url(#rdxShadow)" />
                            <text x={t.x} y={t.y + 4.5} textAnchor="middle" className="rdx-num" style={{ fill: t.gap ? "#c8372b" : "#fff", fontSize: t.r < 13 ? 11 : 13 }}>
                              {t.assets.length}
                            </text>
                          </g>
                        );
                      })}

                      {/* rótulos laterais */}
                      {placed.map((t) => {
                        const lx = CX + t.side * LABEL_X;
                        const anchor = t.side === 1 ? "start" : "end";
                        const name = t.name.length > 26 ? t.name.slice(0, 25) + "…" : t.name;
                        return (
                          <g key={"t" + t.name} className={`rdx-label ${focus && focus !== t.name ? "dim" : ""} ${focus === t.name ? "on" : ""}`}
                            onMouseEnter={() => setHover(t.name)} onMouseLeave={() => setHover(null)} onClick={() => toggle(t.name)}>
                            <title>{t.name}</title>
                            <text x={lx} y={t.ly - 2} textAnchor={anchor} className="rdx-name">{name}</text>
                            <text x={lx} y={t.ly + 13} textAnchor={anchor} className={`rdx-sub ${t.gap ? "gap" : ""}`}>
                              {t.gap ? "Lacuna, sem ativos" : `${t.decision} · ${t.assets.length} ativo${t.assets.length === 1 ? "" : "s"}`}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                    <div className="target-legend">
                      {DECISIONS.map((d) => <span key={d}><span className="dot" style={{ background: DECISION_COLOR[d] }} />{d}</span>)}
                      <span><span className="dot" style={{ background: "#fff", border: "2px dashed #d9483b" }} />Lacuna</span>
                    </div>
                  </div>

                  <aside className="rd-panel" aria-live="polite">
                    {!current ? (
                      <>
                        <h2 className="h2">Clique em um território</h2>
                        <p className="muted" style={{ margin: 0 }}>Veja os ativos de cada território, a fase em que estão e onde faltam opções.</p>
                        {DECISIONS.map((d, ri) => {
                          const list = placed.filter((p) => p.ring === ri);
                          if (!list.length) return null;
                          return (
                            <div key={d} className="stack" style={{ gap: 6 }}>
                              <strong className="row" style={{ gap: 8, color: "var(--ink)" }}><span className="dot" style={{ background: DECISION_COLOR[d] }} />{d}</strong>
                              <div className="chips">{list.map((t) => (
                                <button type="button" key={t.name} className="chip" onClick={() => setSel(t.name)}
                                  onMouseEnter={() => setHover(t.name)} onMouseLeave={() => setHover(null)}
                                  style={t.gap ? { borderColor: "#f1b8b2", color: "var(--danger)" } : undefined}>
                                  {t.name} · {t.assets.length}
                                </button>))}</div>
                            </div>
                          );
                        })}
                      </>
                    ) : (
                      <>
                        <div className="row">
                          <span className="badge" style={{ background: DECISION_COLOR[current.decision], color: current.ring <= 1 ? "#06210c" : "#fff", borderColor: "transparent" }}>{current.decision}</span>
                          <span className="spacer" />
                          <button type="button" className="btn link small" onClick={() => setSel(null)}>Ver todos</button>
                        </div>
                        <h2 className="h1" style={{ fontSize: "1.9rem" }}>{current.name}</h2>
                        {current.note && <p className="muted" style={{ margin: 0 }}>{current.note}</p>}
                        <div className="rdx-stats">
                          <div><strong>{current.assets.length}</strong><span>ativos</span></div>
                          <div><strong>{current.assets.filter((a) => ACTIVE.includes(a.libbs_phase)).length}</strong><span>em fase ativa</span></div>
                          <div><strong>{current.assets.filter((a) => /^P[01]/.test(a.priority || "")).length}</strong><span>P0 e P1</span></div>
                        </div>
                        {current.gap && <div className="notice small">Lacuna: a estratégia diz {current.decision.toLowerCase()}, mas não há nenhum ativo neste território. Vale buscar oportunidades.</div>}
                        <div className="stack" style={{ gap: 8 }}>
                          {current.assets.map((a, i) => (
                            <Link key={a.id} to={`/ativos/${a.id}`} className="asset-row" style={{ animationDelay: `${i * 40}ms`, color: "inherit" }}>
                              <strong style={{ color: "var(--ink)", flex: 1 }}>{a.name}</strong><PhaseBadge phase={a.libbs_phase} /><PriorityBadge p={a.priority} />
                            </Link>
                          ))}
                        </div>
                        <div className="row">
                          <Link to="/ativos/novo" className="btn primary sm">Cadastrar ativo</Link>
                          <Link to={`/assistente?q=${encodeURIComponent(`o que temos para ${current.name}`)}`} className="btn ghost sm">Perguntar ao assistente</Link>
                        </div>
                      </>
                    )}
                  </aside>
                </Reveal>
              ) : (
                <Reveal className="decision-board">
                  {DECISIONS.map((d, ri) => {
                    const ts = placed.filter((t) => t.ring === ri);
                    return (
                      <div key={d} className="dcol" style={{ background: d === "Atacar" ? "var(--brand-soft)" : undefined }}>
                        <h3 className="h3"><span className="dot" style={{ background: DECISION_COLOR[d] }} />{d}<span className="badge" style={{ marginLeft: "auto" }}>{ts.length}</span></h3>
                        {ts.map((t) => (
                          <div key={t.name} className="terr" style={t.gap ? { boxShadow: "inset 0 0 0 2px #f1b8b2", background: "#fff" } : undefined}>
                            <strong style={{ color: "var(--ink)" }}>{t.name}</strong>
                            <div className="small muted">{t.assets.length} ativo(s){t.gap ? ", lacuna" : ""}</div>
                            {t.assets.slice(0, 4).map((a) => <Link key={a.id} to={`/ativos/${a.id}`} className="small" style={{ display: "block" }}>{a.name}</Link>)}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </Reveal>
              )}

              {Object.keys(loose).length > 0 && (
                <Reveal className="stack">
                  <h2 className="h2">Territórios com ativos e sem decisão</h2>
                  <p className="muted" style={{ marginTop: -8 }}>Aparecem nos ativos, mas não estão no one page. Vale decidir se entram na estratégia.</p>
                  <div className="grid-3 stagger">
                    {Object.entries(loose).sort((x, y) => y[1].length - x[1].length).slice(0, 18).map(([t, list]) => (
                      <div key={t} className="card flat">
                        <div className="row"><h3 className="h3">{t}</h3><span className="spacer" /><span className="badge">{list.length}</span></div>
                        <div className="stack" style={{ gap: 6, marginTop: 10 }}>
                          {list.slice(0, 4).map((a) => <Link key={a.id} to={`/ativos/${a.id}`} className="row small" style={{ gap: 6 }}>{a.name}<PhaseBadge phase={a.libbs_phase} /><PriorityBadge p={a.priority} /></Link>)}
                        </div>
                      </div>
                    ))}
                  </div>
                </Reveal>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}
