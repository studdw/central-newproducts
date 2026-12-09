import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useApp } from "../context";
import { firstName, greeting } from "../format";
import Icon from "../components/Icon";
import { CountUp } from "../components/ui";
import { useFitScreen } from "../components/useFitScreen";
import "./home.css";

const EXAMPLES = ["O que temos em pré-viabilidade?", "Quais projetos parecem atrasados?", "Gaps em Cardio", "Estratégia de SNC"];

export default function Home() {
  useFitScreen("fit-home");
  const { user, meta } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [data, setData] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[] | null>(null);

  useEffect(() => {
    api.get("/api/home").then(setData).catch(() => {});
    api.get("/api/alerts").then(setAlerts).catch(() => setAlerts([]));
  }, []);

  const ask = (text: string) => text.trim().length >= 2 && nav(`/assistente?q=${encodeURIComponent(text.trim())}`);
  const submit = (e: FormEvent) => { e.preventDefault(); ask(q); };
  const t = data?.totals;
  const urgent = (alerts || []).filter((a) => a.level === "alta");
  const top = urgent[0] || (alerts || [])[0];

  return (
    <div className="hm">
      <section className="hm-hero">
        <div className="hm-copy">
          <h1 className="hm-title">{greeting()}, {firstName(user?.name)}. O que você precisa descobrir hoje?</h1>
          <p className="hm-lead">Pergunte em linguagem natural. O Hub procura nos ativos, no one page de cada especialidade e nos documentos da equipe, sempre mostrando a fonte.</p>
          <form className="ask" onSubmit={submit}>
            <Icon name="spark" size={22} />
            <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Ex.: Quais produtos temos para obesidade?" aria-label="Pergunta" />
            <button className="btn primary">Perguntar</button>
          </form>
          <div className="chips hm-chips">
            {EXAMPLES.map((e) => <button type="button" key={e} className="chip" onClick={() => ask(e)}>{e}</button>)}
          </div>
        </div>
        <div className="hm-visual">
          <img src="/img/hero-molecule.webp" alt="" />
          <div className="hm-float">
            <div className="num">{t ? <CountUp value={t.priority} /> : "0"}</div>
            <div className="small"><strong style={{ color: "var(--ink)" }}>Ativos P0 e P1</strong><br /><span className="muted">priorizados nas quatro especialidades</span></div>
          </div>
        </div>
      </section>

      <section className="hm-kpis" aria-label="Resumo do portfólio">
        <Link to="/ativos" className="hm-kpi dark" style={{ animationDelay: "0ms" }}>
          <div className="v">{t ? <CountUp value={t.assets} /> : "0"}</div>
          <div className="l">ativos e oportunidades</div>
          <div className="hm-sps">{meta?.specialties?.map((s: any) => <span key={s.code}>{s.name} {data?.by_specialty?.[s.code] || 0}</span>)}</div>
        </Link>
        <Link to="/pipeline" className="hm-kpi brand" style={{ animationDelay: "60ms" }}>
          <div className="v">{t ? <CountUp value={t.active} /> : "0"}</div>
          <div className="l">em fases ativas</div>
        </Link>
        <Link to="/documentos" className="hm-kpi" style={{ animationDelay: "120ms" }}>
          <div className="v">{t ? <CountUp value={t.documents} /> : "0"}</div>
          <div className="l">documentos pesquisáveis</div>
        </Link>
        <Link to="/historico" className="hm-kpi" style={{ animationDelay: "180ms" }}>
          <div className="v">{t ? <CountUp value={t.week_changes} /> : "0"}</div>
          <div className="l">alterações em 7 dias</div>
        </Link>
        <Link to="/alertas" className={`hm-kpi ${urgent.length ? "alert" : ""}`} style={{ animationDelay: "240ms" }}>
          <div className="row" style={{ gap: 10, alignItems: "baseline" }}>
            <div className="v">{alerts ? alerts.length : "0"}</div>
            <div className="l">{alerts && alerts.length === 1 ? "alerta" : "alertas"}{urgent.length ? `, ${urgent.length} urgente(s)` : ""}</div>
          </div>
          <div className="t">{alerts === null ? "Carregando" : top ? `${top.kind}: ${top.title}` : "Nada pendente"}</div>
        </Link>
      </section>
    </div>
  );
}
