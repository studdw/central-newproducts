import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useApp } from "../context";
import { firstName, greeting, relTime } from "../format";
import Icon from "../components/Icon";
import { CountUp, Loading, PhaseBadge, PriorityBadge, Reveal } from "../components/ui";

const EXAMPLES = ["O que temos em pré-viabilidade?", "Quais projetos parecem atrasados?", "Gaps em Cardio", "Estratégia de SNC"];

export default function Home() {
  const { user, meta } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [data, setData] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);

  useEffect(() => {
    api.get("/api/home").then(setData).catch(() => {});
    api.get("/api/alerts").then(setAlerts).catch(() => {});
  }, []);

  const ask = (text: string) => text.trim().length >= 2 && nav(`/assistente?q=${encodeURIComponent(text.trim())}`);
  const submit = (e: FormEvent) => { e.preventDefault(); ask(q); };
  const t = data?.totals;

  return (
    <>
      <section className="hero">
        <div className="copy">
          <h1 className="display">{greeting()}, {firstName(user?.name)}. O que você precisa descobrir hoje?</h1>
          <p className="lead">Pergunte em linguagem natural. O Hub procura nos ativos, no one page de cada especialidade e nos documentos enviados pela equipe, sempre mostrando a fonte.</p>
          <form className="ask" onSubmit={submit}>
            <Icon name="spark" size={22} />
            <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Ex.: Quais produtos temos para obesidade?" aria-label="Pergunta" />
            <button className="btn primary">Perguntar</button>
          </form>
          <div className="chips">
            {EXAMPLES.map((e) => <button type="button" key={e} className="chip" onClick={() => ask(e)}>{e}</button>)}
          </div>
        </div>
        <div className="visual">
          <img src="/img/hero-molecule.webp" alt="" />
          <div className="float-card">
            <div className="num">{t ? <CountUp value={t.priority} /> : "0"}</div>
            <div className="small"><strong style={{ color: "var(--ink)" }}>Ativos P0 e P1</strong><br /><span className="muted">priorizados nas quatro especialidades</span></div>
          </div>
        </div>
      </section>

      <section className="section alt">
        <div className="wrap stack" style={{ gap: 24 }}>
          <Reveal className="page-head">
            <h2 className="h1">O portfólio em um olhar</h2>
            <div className="actions"><Link to="/pipeline" className="btn dark">Abrir pipeline <Icon name="arrow" size={18} /></Link></div>
          </Reveal>
          {!data ? <Loading /> : (
            <div className="bento">
              <Reveal className="card dark b-hero">
                <div className="stack" style={{ height: "100%", justifyContent: "space-between" }}>
                  <div>
                    <div className="num-xl"><CountUp value={t.assets} /></div>
                    <h3 className="h3" style={{ marginTop: 8 }}>ativos e oportunidades mapeados</h3>
                  </div>
                  <div className="stack" style={{ gap: 8 }}>
                    {meta?.specialties?.map((s: any) => (
                      <Link key={s.code} to={`/ativos?specialty=${s.code}`} className="row" style={{ color: "#EAEEF0", textDecoration: "none" }}>
                        <span style={{ fontWeight: 600 }}>{s.name}</span><span className="spacer" />
                        <strong style={{ color: "#fff", fontSize: "1.2rem" }}>{data.by_specialty[s.code] || 0}</strong>
                      </Link>
                    ))}
                  </div>
                </div>
              </Reveal>
              <Reveal className="card brand b-wide" delay={80}>
                <div className="row" style={{ alignItems: "flex-end" }}>
                  <div className="num-xl"><CountUp value={t.active} /></div>
                  <div style={{ paddingBottom: 6 }}><h3 className="h3">em fases ativas</h3><span className="small">Pré-Viabilidade até Execução</span></div>
                </div>
              </Reveal>
              <Reveal className="card b-mid" delay={140}>
                <div className="num"><CountUp value={t.documents} /></div>
                <h3 className="h3" style={{ marginTop: 6 }}>documentos pesquisáveis</h3>
                <Link to="/documentos" className="small">Enviar documento</Link>
              </Reveal>
              <Reveal className="card soft b-small" delay={200}>
                <div className="num"><CountUp value={t.week_changes} /></div>
                <p className="small" style={{ margin: "6px 0 0" }}>alterações nos últimos 7 dias</p>
              </Reveal>
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="wrap split-7-5">
          <Reveal className="stack">
            <div className="row"><h2 className="h2">Precisa da sua atenção</h2><span className="spacer" /><Link to="/alertas">Ver todos</Link></div>
            {alerts.length === 0 ? (
              <div className="card soft flat"><h3 className="h3">Nada pendente</h3><p className="muted" style={{ margin: 0 }}>Nenhuma revisão vencida ou gatilho próximo.</p></div>
            ) : (
              <div className="stack stagger" style={{ gap: 10 }}>
                {alerts.slice(0, 5).map((a) => (
                  <Link key={a.key} to={a.link || (a.asset_id ? `/ativos/${a.asset_id}` : `/estrategia?sp=${a.strategy}`)} className="card hover flat" style={{ padding: 16 }}>
                    <div className="row">
                      <span className="dot" style={{ background: a.level === "alta" ? "var(--danger)" : a.level === "media" ? "var(--warn)" : "var(--cinza-60, #8AA9B7)" }} />
                      <strong style={{ color: "var(--ink)" }}>{a.title}</strong>
                      <span className="badge gray">{a.kind}</span>
                    </div>
                    <div className="muted small" style={{ marginTop: 4 }}>{a.detail}</div>
                  </Link>
                ))}
              </div>
            )}
          </Reveal>
          <Reveal className="stack" delay={120}>
            <h2 className="h2">Atividade recente</h2>
            <div className="card flat stack" style={{ gap: 14 }}>
              {(data?.activity || []).length === 0 && <p className="muted" style={{ margin: 0 }}>Ainda sem atividade.</p>}
              {(data?.activity || []).map((h: any, i: number) => (
                <div key={i} className="small">
                  <strong style={{ color: "var(--ink)" }}>{h.user_name}</strong> {h.action}{h.field ? ` de ${h.field}` : ""} em{" "}
                  {h.entity === "asset" && h.entity_id ? <Link to={`/ativos/${h.entity_id}`}>{h.entity_label}</Link> : <span>{h.entity_label}</span>}
                  <div className="muted">{relTime(h.at)}</div>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      <section className="section deep">
        <div className="wrap stack" style={{ gap: 22 }}>
          <Reveal><h2 className="h1">Atualizados recentemente</h2></Reveal>
          <div className="bento">
            {(data?.recent_assets || []).map((a: any, i: number) => (
              <Reveal key={a.id} delay={i * 60} className={["b-wide", "b-mid", "b-small", "b-mid", "b-mid", "b-mid"][i] || "b-mid"}>
                <Link to={`/ativos/${a.id}`} className="card hover" style={{ height: "100%" }}>
                  <div className="row" style={{ gap: 6 }}><PhaseBadge phase={a.libbs_phase} /><PriorityBadge p={a.priority} /></div>
                  <h3 className={i === 0 ? "h2" : "h3"} style={{ marginTop: 10 }}>{a.name}</h3>
                  <p className="muted small" style={{ margin: "4px 0 0" }}>{[a.specialty, a.territory].filter(Boolean).join(" · ")}</p>
                  {i === 0 && a.molecule && <p className="small" style={{ margin: "8px 0 0" }}>{a.molecule}{a.company ? `, ${a.company}` : ""}</p>}
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
