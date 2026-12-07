import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, qs } from "../api";
import { useApp } from "../context";
import { DECISION_COLOR, Empty, Loading, PhaseBadge, PriorityBadge, Reveal, STATUS_COLOR } from "../components/ui";
import { AssetSummary } from "../types";

const norm = (s?: string | null) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function Radar() {
  const { meta } = useApp();
  const [params, setParams] = useSearchParams();
  const sp = params.get("sp") || "CARDIO";
  const [st, setSt] = useState<any>(null);
  const [assets, setAssets] = useState<AssetSummary[] | null>(null);

  useEffect(() => {
    setSt(null); setAssets(null);
    api.get(`/api/strategy/${sp}`).then(setSt).catch(() => setSt({ territories: [], journey: [] }));
    api.get(`/api/assets${qs({ specialty: sp, size: 500 })}`).then((r) => setAssets(r.items)).catch(() => setAssets([]));
  }, [sp]);

  const match = (terr: string) => {
    const tokens = norm(terr).split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
    return (assets || []).filter((a) => a.libbs_phase !== "Descontinuado" && tokens.some((t) => norm(`${a.territory} ${a.name} ${a.molecule}`).includes(t)));
  };
  const decided = new Set((st?.territories || []).map((t: any) => norm(t.name)));
  const loose: Record<string, AssetSummary[]> = {};
  (assets || []).forEach((a) => {
    if (a.territory && !decided.has(norm(a.territory))) (loose[a.territory] ||= []).push(a);
  });

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Radar de oportunidades</h1>
            <p className="lead" style={{ margin: 0 }}>Cruza a decisão por território do one page com os ativos cadastrados. Território para atacar sem ativo é lacuna.</p>
          </div>
          <div className="actions"><Link to={`/estrategia?sp=${sp}`} className="btn dark">Editar estratégia</Link></div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 28 }}>
          <div className="seg">{meta?.specialties.map((s) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => setParams({ sp: s.code })}>{s.name}</button>)}</div>
          {!st || !assets ? <Loading rows={5} /> : (
            <>
              <Reveal className="stack">
                <h2 className="h2">Jornada do paciente</h2>
                <div className="journey">
                  {(st.journey || []).map((j: any, i: number) => (
                    <div key={j.phase} className="jstep" style={{ animationDelay: `${i * 60}ms` }}>
                      <div className="bar" style={{ background: STATUS_COLOR[j.status] }} />
                      <div className="small muted">Fase {i + 1}</div>
                      <strong style={{ color: "var(--ink)", display: "block", lineHeight: 1.3 }}>{j.phase}</strong>
                      <span className="small" style={{ color: STATUS_COLOR[j.status], fontWeight: 700 }}>{j.status}</span>
                    </div>
                  ))}
                </div>
              </Reveal>
              <Reveal className="stack" delay={100}>
                <h2 className="h2">Decisão por território</h2>
                {(st.territories || []).length === 0 ? (
                  <Empty title="Nenhum território decidido" text="Defina na página Estratégia quais territórios atacar, expandir, defender, diferir ou despriorizar." action={<Link to={`/estrategia?sp=${sp}`} className="btn primary">Definir agora</Link>} />
                ) : (
                  <div className="decision-board">
                    {meta?.decisions.map((d) => {
                      const ts = st.territories.filter((t: any) => t.decision === d);
                      return (
                        <div key={d} className="dcol" style={{ background: d === "Atacar" ? "var(--brand-soft)" : undefined }}>
                          <h3 className="h3"><span className="dot" style={{ background: DECISION_COLOR[d] }} />{d}<span className="badge" style={{ marginLeft: "auto" }}>{ts.length}</span></h3>
                          {ts.map((t: any) => {
                            const m = match(t.name);
                            const gap = m.length === 0 && ["Atacar", "Expandir"].includes(d);
                            return (
                              <div key={t.name} className="terr" style={gap ? { boxShadow: "inset 0 0 0 2px #f1b8b2", background: "#fff" } : undefined}>
                                <strong style={{ color: "var(--ink)" }}>{t.name}</strong>
                                <div className="small muted">{m.length} ativo(s){gap ? ", lacuna" : ""}{t.note ? ` · ${t.note}` : ""}</div>
                                {m.slice(0, 4).map((a) => <Link key={a.id} to={`/ativos/${a.id}`} className="small" style={{ display: "block" }}>{a.name}</Link>)}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Reveal>
              {Object.keys(loose).length > 0 && (
                <Reveal className="stack" delay={160}>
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
