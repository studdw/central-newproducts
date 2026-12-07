import { DragEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, qs } from "../api";
import { useApp } from "../context";
import Icon from "../components/Icon";
import { Loading, PriorityBadge, useToast } from "../components/ui";
import { AssetSummary } from "../types";

const HINT: Record<string, string> = {
  "Wish list": "Ideias e ativos de interesse", Mapeamento: "Em levantamento de informação", "Pré-Viabilidade": "Primeiros pareceres",
  Viabilidade: "FV em andamento", Planejamento: "Aprovado, planejando execução", "Execução": "Em desenvolvimento",
  "Lançado": "No mercado", Descontinuado: "Não seguir",
};

export default function Pipeline() {
  const { meta } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const [sp, setSp] = useState("");
  const [prio, setPrio] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ phases: string[]; columns: Record<string, AssetSummary[]> } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [hideEnds, setHideEnds] = useState(false);

  const load = useCallback(() => {
    api.get(`/api/assets/pipeline${qs({ specialty: sp, priority: prio, q })}`).then(setData).catch((e) => toast(e.message, "error"));
  }, [sp, prio, q, toast]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const move = async (id: number, phase: string) => {
    if (!data) return;
    const from = Object.keys(data.columns).find((k) => data.columns[k].some((a) => a.id === id));
    if (!from || from === phase) return;
    const card = data.columns[from].find((a) => a.id === id)!;
    setData({ ...data, columns: { ...data.columns, [from]: data.columns[from].filter((a) => a.id !== id), [phase]: [{ ...card, libbs_phase: phase }, ...data.columns[phase]] } });
    try {
      const full = await api.get(`/api/assets/${id}`);
      await api.patch(`/api/assets/${id}`, { version: full.version, libbs_phase: phase });
      toast(`${card.name} movido para ${phase}`);
    } catch (e: any) {
      toast(e.message, "error");
      load();
    }
  };

  const onDrop = (e: DragEvent, phase: string) => {
    e.preventDefault();
    setOver(null);
    const id = Number(e.dataTransfer.getData("text/plain"));
    if (id) move(id, phase);
  };

  const phases = (data?.phases || []).filter((p) => !hideEnds || !["Lançado", "Descontinuado"].includes(p));

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Pipeline</h1>
            <p className="lead" style={{ margin: 0 }}>Arraste um card para mudar a fase. A mudança fica registrada no histórico do ativo.</p>
          </div>
          <div className="actions"><Link to="/ativos/novo" className="btn primary"><Icon name="plus" size={18} /> Novo ativo</Link></div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack">
          <div className="row">
            <div className="seg">
              <button type="button" className={!sp ? "on" : ""} onClick={() => setSp("")}>Todas</button>
              {meta?.specialties.map((s) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => setSp(s.code)}>{s.name}</button>)}
            </div>
            <select value={prio} onChange={(e) => setPrio(e.target.value)} style={{ width: 170 }} aria-label="Prioridade">
              <option value="">Todas prioridades</option>
              {meta?.priorities.map((p) => <option key={p}>{p}</option>)}
            </select>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar por nome, molécula, empresa" style={{ width: 280 }} maxLength={200} />
            <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={hideEnds} onChange={(e) => setHideEnds(e.target.checked)} /> Ocultar lançados e descontinuados</label>
          </div>
          {!data ? <Loading /> : (
            <div className="kanban">
              {phases.map((p) => (
                <div key={p} className={`kcol ${over === p ? "over" : ""} ${["Viabilidade", "Pré-Viabilidade"].includes(p) ? "wide" : ""}`}
                  onDragOver={(e) => { e.preventDefault(); setOver(p); }} onDragLeave={() => setOver(null)} onDrop={(e) => onDrop(e, p)}>
                  <div className="kcol-head">
                    <div><h3>{p}</h3><span className="muted small">{HINT[p]}</span></div>
                    <span className="badge">{data.columns[p]?.length || 0}</span>
                  </div>
                  {(data.columns[p] || []).slice(0, 150).map((a, i) => (
                    <div key={a.id} className={`kcard ${dragId === a.id ? "dragging" : ""}`} draggable style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(a.id)); setDragId(a.id); }}
                      onDragEnd={() => setDragId(null)} onClick={() => nav(`/ativos/${a.id}`)}
                      onKeyDown={(e) => e.key === "Enter" && nav(`/ativos/${a.id}`)} tabIndex={0} role="button" aria-label={`Abrir ${a.name}`}>
                      <div className="row" style={{ gap: 6, marginBottom: 6 }}>
                        <span className="badge gray">{a.specialty}</span><PriorityBadge p={a.priority} />
                      </div>
                      <div className="t">{a.name}</div>
                      <div className="muted small">{[a.territory, a.company].filter(Boolean).join(" · ")}</div>
                      <select className="small" value={a.libbs_phase} aria-label="Mover para fase" onClick={(e) => e.stopPropagation()}
                        onChange={(e) => move(a.id, e.target.value)} style={{ height: 30, marginTop: 8, fontSize: "0.8rem" }}>
                        {data.phases.map((ph) => <option key={ph}>{ph}</option>)}
                      </select>
                    </div>
                  ))}
                  {(data.columns[p]?.length || 0) > 150 && <Link to={`/ativos?phase=${encodeURIComponent(p)}`} className="small">Ver todos os {data.columns[p].length}</Link>}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
