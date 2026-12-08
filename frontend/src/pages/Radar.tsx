import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, qs } from "../api";
import { useApp } from "../context";
import { DECISION_COLOR, Empty, ErrorState, Loading, PhaseBadge, PriorityBadge, Reveal, STATUS_COLOR } from "../components/ui";
import { AssetSummary } from "../types";

const norm = (s?: string | null) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const DECISIONS = ["Atacar", "Expandir", "Defender", "Diferir", "Despriorizar"];
const RING_R = [74, 128, 180, 228, 272];          // raio externo de cada anel, do centro para fora
const RING_FILL = ["#23c12e", "#7fd986", "#cfe4f8", "#fbe7bd", "#eceeed"];
const STATUS_WEIGHT: Record<string, number> = { Forte: 1, "Em construção": 0.66, Parcial: 0.33, Ausente: 0 };
const SOFT: Record<string, string> = { Ausente: "#fdecea", Parcial: "#fdf3dc", "Em construção": "#e8f0fb", Forte: "#e7f7e8" };
const ACTIVE = ["Pré-Viabilidade", "Viabilidade", "Planejamento", "Execução"];
const C = 280;

type Terr = { name: string; decision: string; note?: string | null };
type Placed = Terr & { x: number; y: number; r: number; assets: AssetSummary[]; gap: boolean; ring: number };

export default function Radar() {
  const { meta } = useApp();
  const [params, setParams] = useSearchParams();
  const sp = params.get("sp") || "CARDIO";
  const view = params.get("v") === "quadro" ? "quadro" : "alvo";
  const [st, setSt] = useState<any>(null);
  const [assets, setAssets] = useState<AssetSummary[] | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<string | null>(null);

  const load = () => {
    setSt(null); setAssets(null); setErr(""); setSel(null);
    Promise.all([api.get(`/api/strategy/${sp}`), api.get(`/api/assets${qs({ specialty: sp, size: 500 })}`)])
      .then(([s, a]) => { setSt(s); setAssets(a.items); })
      .catch((e) => setErr(e.message));
  };
  useEffect(load, [sp]); // eslint-disable-line react-hooks/exhaustive-deps

  const setParam = (k: string, v: string) => { const p = new URLSearchParams(params); p.set(k, v); setParams(p, { replace: true }); };

  const match = (terr: string) => {
    const tokens = norm(terr).split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
    return (assets || []).filter((a) => a.libbs_phase !== "Descontinuado" && tokens.some((t) => norm(`${a.territory} ${a.name} ${a.molecule}`).includes(t)));
  };

  const placed: Placed[] = useMemo(() => {
    if (!st || !assets) return [];
    const out: Placed[] = [];
    DECISIONS.forEach((d, ri) => {
      const list: Terr[] = (st.territories || []).filter((t: Terr) => t.decision === d);
      const inner = ri === 0 ? 0 : RING_R[ri - 1];
      const mid = ri === 0 ? (list.length === 1 ? 0 : 40) : (inner + RING_R[ri]) / 2;
      list.forEach((t, i) => {
        const free = ri === 0 ? 120 : 50;                       // deixa o topo livre para o nome do anel
        const span = 360 - free;
        const ang = (-90 + free / 2 + (span / Math.max(list.length, 1)) * (i + 0.5) + (ri === 0 ? 0 : ri * 11)) * (Math.PI / 180);
        const m = match(t.name);
        const maxR = ri === 0 ? 30 : Math.min(26, (RING_R[ri] - inner) / 2 - 2);
        out.push({ ...t, ring: ri, assets: m, gap: m.length === 0 && ri <= 1,
          r: Math.max(13, Math.min(maxR, 12 + 5 * Math.sqrt(m.length))),
          x: C + mid * Math.cos(ang), y: C + mid * Math.sin(ang) });
      });
    });
    return out;
  }, [st, assets]); // eslint-disable-line react-hooks/exhaustive-deps

  const journey = st?.journey || [];
  const coverage = journey.length ? Math.round(100 * journey.reduce((s: number, j: any) => s + (STATUS_WEIGHT[j.status] ?? 0), 0) / journey.length) : 0;
  const gaps = placed.filter((p) => p.gap);
  const decided = new Set(placed.map((t) => norm(t.name)));
  const loose: Record<string, AssetSummary[]> = {};
  (assets || []).forEach((a) => { if (a.territory && !decided.has(norm(a.territory))) (loose[a.territory] ||= []).push(a); });
  const current = placed.find((p) => p.name === sel) || null;

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Radar estratégico</h1>
            <p className="lead" style={{ margin: 0 }}>Quanto mais perto do centro, maior a prioridade. O tamanho da bolha é o número de ativos. Bolha tracejada em vermelho é lacuna.</p>
          </div>
          <div className="actions"><Link to={`/estrategia?sp=${sp}`} className="btn dark">Editar estratégia</Link></div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 28 }}>
          <div className="row">
            <div className="seg">{meta?.specialties.map((s) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => setParam("sp", s.code)}>{s.name}</button>)}</div>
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
                <Reveal className="target-wrap">
                  <div className="target-card">
                    <svg className="target-svg" viewBox="0 0 560 560" role="img" aria-label="Alvo de decisão por território">
                      {[...DECISIONS].reverse().map((d, k) => {
                        const ri = DECISIONS.length - 1 - k;
                        return <circle key={d} className="ring" cx={C} cy={C} r={RING_R[ri]} fill={RING_FILL[ri]} stroke="#fff" strokeWidth={3}
                          opacity={current && current.ring !== ri ? 0.55 : 1} />;
                      })}
                      {DECISIONS.map((d, ri) => {
                        const inner = ri === 0 ? 0 : RING_R[ri - 1];
                        const y = ri === 0 ? C - RING_R[0] + 22 : C - (inner + RING_R[ri]) / 2 + 5;
                        return <text key={d} x={C} y={y} textAnchor="middle" className={`ring-label ${ri === 0 ? "light" : ""}`}>{d.toUpperCase()}</text>;
                      })}
                      {placed.map((t, i) => (
                        <g key={t.name + i} className={`bubble ${sel === t.name ? "on" : ""}`} style={{ animationDelay: `${150 + i * 60}ms` }}
                          tabIndex={0} role="button" aria-label={`${t.name}: ${t.decision}, ${t.assets.length} ativo(s)${t.gap ? ", lacuna" : ""}`}
                          onClick={() => setSel(sel === t.name ? null : t.name)}
                          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSel(sel === t.name ? null : t.name))}>
                          <title>{`${t.name} · ${t.assets.length} ativo(s)`}</title>
                          {t.gap && <circle className="gap-ring" cx={t.x} cy={t.y} r={t.r + 6} />}
                          <circle className="main" cx={t.x} cy={t.y} r={t.r} fill={t.gap ? "#fff" : DECISION_COLOR[t.decision]}
                            stroke={t.gap ? "#d9483b" : "#fff"} strokeWidth={2.5} />
                          <text x={t.x} y={t.y + 5} textAnchor="middle" fontSize={14} fill={t.gap ? "#c8372b" : "#fff"}>{t.assets.length}</text>
                          <text x={t.x} y={t.y + t.r + 15} textAnchor="middle" fontSize={11.5} fill="#14201a" stroke="#fff" strokeWidth={3} paintOrder="stroke">
                            {t.name.length > 18 ? t.name.slice(0, 17) + "…" : t.name}
                          </text>
                        </g>
                      ))}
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
                                <button type="button" key={t.name} className="chip" onClick={() => setSel(t.name)} style={t.gap ? { borderColor: "#f1b8b2", color: "var(--danger)" } : undefined}>
                                  {t.name} · {t.assets.length}
                                </button>))}</div>
                            </div>
                          );
                        })}
                      </>
                    ) : (
                      <>
                        <div className="row">
                          <span className="badge" style={{ background: DECISION_COLOR[current.decision], color: current.ring <= 1 ? "#06210c" : "var(--ink)", borderColor: "transparent" }}>{current.decision}</span>
                          <span className="spacer" />
                          <button type="button" className="btn link small" onClick={() => setSel(null)}>Ver todos</button>
                        </div>
                        <h2 className="h1" style={{ fontSize: "1.9rem" }}>{current.name}</h2>
                        {current.note && <p className="muted" style={{ margin: 0 }}>{current.note}</p>}
                        <div className="stat-row">
                          <div className="stat-pill" style={{ background: "#fff" }}><strong>{current.assets.length}</strong><span className="small muted">ativos</span></div>
                          <div className="stat-pill" style={{ background: "#fff" }}><strong>{current.assets.filter((a) => ACTIVE.includes(a.libbs_phase)).length}</strong><span className="small muted">em fase ativa</span></div>
                          <div className="stat-pill" style={{ background: "#fff" }}><strong>{current.assets.filter((a) => (a.priority || "").match(/^P[01]/)).length}</strong><span className="small muted">P0 e P1</span></div>
                        </div>
                        {current.gap && <div className="notice">Lacuna: a estratégia diz {current.decision.toLowerCase()}, mas não há nenhum ativo neste território. Vale buscar oportunidades.</div>}
                        <div className="stack" style={{ gap: 8 }}>
                          {current.assets.map((a, i) => (
                            <Link key={a.id} to={`/ativos/${a.id}`} className="asset-row" style={{ animationDelay: `${i * 40}ms`, color: "inherit" }}>
                              <strong style={{ color: "var(--ink)", flex: 1 }}>{a.name}</strong><PhaseBadge phase={a.libbs_phase} /><PriorityBadge p={a.priority} />
                            </Link>
                          ))}
                        </div>
                        <div className="row">
                          <Link to={`/ativos/novo`} className="btn primary sm">Cadastrar ativo</Link>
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
