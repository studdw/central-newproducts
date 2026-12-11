import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useApp } from "../context";
import { Empty, Loading, useToast } from "../components/ui";

const LEVELS = [
  { k: "alta", t: "Urgente", c: "var(--danger)" },
  { k: "media", t: "Atenção", c: "#F46B06" },
  { k: "baixa", t: "Organização", c: "#8AA9B7" },
];

export default function Alerts() {
  const toast = useToast();
  const { refreshAlerts } = useApp();
  const [list, setList] = useState<any[] | null>(null);
  const load = () => api.get<any[]>("/api/alerts").then(setList).catch((e) => toast(e.message, "error"));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const dismiss = async (key: string) => {
    try { await api.post("/api/alerts/dismiss", { key, days: 7 }); setList((l) => (l || []).filter((a) => a.key !== key)); refreshAlerts(); toast("Alerta adiado por 7 dias"); }
    catch (e: any) { toast(e.message, "error"); }
  };

  return (
    <section className="section">
      <div className="wrap split-5-7" style={{ alignItems: "start" }}>
        <div className="stack" style={{ position: "sticky", top: 96 }}>
          <h1 className="h1">Alertas</h1>
          <p className="lead">Gerados automaticamente a partir das datas e do histórico. Adiar esconde o alerta só para você.</p>
          <div className="card soft flat small stack" style={{ gap: 4 }}>
            <span>Revisão vencida ou nos próximos 7 dias</span>
            <span>Ativo em fase ativa sem edição há 90 dias</span>
            <span>Ativo P0 ou P1 sem responsável</span>
            <span>One page sem revisão trimestral</span>
            <span>Gatilho estratégico nos próximos 30 dias</span>
          </div>
        </div>
        <div className="stack" style={{ gap: 26 }}>
          {!list ? <Loading /> : list.length === 0 ? <Empty title="Nenhum alerta" text="Está tudo em dia." /> : LEVELS.map((lv) => {
            const items = list.filter((a) => a.level === lv.k);
            if (!items.length) return null;
            return (
              <div key={lv.k} className="stack" style={{ gap: 10 }}>
                <h2 className="h2 row"><span className="dot" style={{ background: lv.c, width: 12, height: 12 }} />{lv.t} <span className="badge">{items.length}</span></h2>
                <div className="stack stagger" style={{ gap: 10 }}>
                  {items.map((a) => (
                    <div key={a.key} className="card hover row" style={{ alignItems: "flex-start" }}>
                      <div style={{ flex: 1 }}>
                        <div className="row" style={{ gap: 8 }}><strong style={{ color: "var(--ink)" }}>{a.title}</strong><span className="badge gray">{a.kind}</span><span className="badge">{a.specialty}</span></div>
                        <div className="muted small" style={{ marginTop: 4 }}>{a.detail}{a.owner ? ` Responsável: ${a.owner}.` : ""}</div>
                      </div>
                      <Link to={a.link || (a.asset_id ? `/ativos/${a.asset_id}` : `/estrategia?sp=${a.strategy}`)} className="btn ghost sm">Abrir</Link>
                      <button type="button" className="btn link small" onClick={() => dismiss(a.key)}>Adiar</button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
