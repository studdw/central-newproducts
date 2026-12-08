import { DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, qs } from "../api";
import { useApp } from "../context";
import Icon from "../components/Icon";
import { ErrorState, Loading, PriorityBadge, Spinner, useToast } from "../components/ui";
import { AssetSummary } from "../types";

const HINT: Record<string, string> = {
  "Wish list": "Ideias e ativos de interesse", Mapeamento: "Em levantamento de informação", "Pré-Viabilidade": "Primeiros pareceres",
  Viabilidade: "FV em andamento", Planejamento: "Aprovado, planejando execução", "Execução": "Em desenvolvimento",
  "Lançado": "No mercado", Descontinuado: "Não seguir",
};

type Board = { phases: string[]; columns: Record<string, AssetSummary[]> };

export default function Pipeline() {
  const { meta } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const [sp, setSp] = useState("");
  const [prio, setPrio] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<Board | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [hideEnds, setHideEnds] = useState(false);
  const [saving, setSaving] = useState<Set<number>>(new Set());
  const dataRef = useRef<Board | null>(null);
  dataRef.current = data;
  const savingRef = useRef<Set<number>>(new Set());

  const load = useCallback(() => {
    setRefreshing(true);
    setLoadErr("");
    api.get<Board>(`/api/assets/pipeline${qs({ specialty: sp, priority: prio, q })}`)
      .then(setData)
      .catch((e) => (dataRef.current ? toast(e.message, "error") : setLoadErr(e.message)))
      .finally(() => setRefreshing(false));
  }, [sp, prio, q, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const markSaving = (id: number, on: boolean) => {
    on ? savingRef.current.add(id) : savingRef.current.delete(id);
    setSaving(new Set(savingRef.current));
  };

  /* Atualização otimista: o card muda na hora; se o servidor recusar, volta para onde estava. */
  const move = useCallback(async (id: number, phase: string, isUndo = false) => {
    const cur = dataRef.current;
    if (!cur || savingRef.current.has(id)) return;
    const from = Object.keys(cur.columns).find((k) => cur.columns[k].some((a) => a.id === id));
    if (!from || from === phase) return;
    const card = cur.columns[from].find((a) => a.id === id)!;
    const snapshot = cur;
    setData({
      ...cur,
      columns: { ...cur.columns, [from]: cur.columns[from].filter((a) => a.id !== id), [phase]: [{ ...card, libbs_phase: phase }, ...(cur.columns[phase] || [])] },
    });
    markSaving(id, true);
    try {
      const version = card.version ?? (await api.get(`/api/assets/${id}`)).version;
      const updated = await api.patch(`/api/assets/${id}`, { version, libbs_phase: phase });
      setData((b) => b && ({
        ...b,
        columns: Object.fromEntries(Object.entries(b.columns).map(([k, list]) => [k, list.map((a) => (a.id === id ? { ...a, version: updated.version } : a))])),
      }));
      if (isUndo) toast(`${card.name} voltou para ${from}`);
      else toast(`${card.name} movido para ${phase}`, "ok", { action: { label: "Desfazer", onClick: () => move(id, from, true) } });
    } catch (e: any) {
      setData(snapshot);
      toast(`Não foi possível mover ${card.name}. ${e.message}`, "error");
      if (e.status === 409) load();
    } finally {
      markSaving(id, false);
    }
  }, [toast, load]);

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
            <p className="lead" style={{ margin: 0 }}>Arraste um card para mudar a fase. A mudança fica registrada no histórico do ativo e pode ser desfeita no aviso.</p>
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
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar por nome, molécula, empresa" style={{ width: 280 }} maxLength={200} aria-label="Filtrar" />
            <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={hideEnds} onChange={(e) => setHideEnds(e.target.checked)} /> Ocultar lançados e descontinuados</label>
            {refreshing && data && <Spinner size="sm" label="Atualizando" />}
          </div>
          {loadErr && !data ? <ErrorState text={loadErr} onRetry={load} /> : !data ? <Loading /> : (
            <div className={`kanban ${refreshing ? "is-refreshing" : ""}`} aria-busy={refreshing}>
              {phases.map((p) => (
                <div key={p} className={`kcol ${over === p ? "over" : ""} ${["Viabilidade", "Pré-Viabilidade"].includes(p) ? "wide" : ""}`}
                  onDragOver={(e) => { e.preventDefault(); setOver(p); }} onDragLeave={() => setOver(null)} onDrop={(e) => onDrop(e, p)}>
                  <div className="kcol-head">
                    <div><h3>{p}</h3><span className="muted small">{HINT[p]}</span></div>
                    <span className="badge">{data.columns[p]?.length || 0}</span>
                  </div>
                  {(data.columns[p] || []).slice(0, 150).map((a, i) => {
                    const isSaving = saving.has(a.id);
                    return (
                      <div key={a.id} className={`kcard ${dragId === a.id ? "dragging" : ""} ${isSaving ? "saving" : ""}`} draggable={!isSaving}
                        style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }} aria-busy={isSaving || undefined}
                        onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(a.id)); setDragId(a.id); }}
                        onDragEnd={() => setDragId(null)} onClick={() => !isSaving && nav(`/ativos/${a.id}`)}
                        onKeyDown={(e) => e.key === "Enter" && nav(`/ativos/${a.id}`)} tabIndex={0} role="button" aria-label={`Abrir ${a.name}`}>
                        <div className="row" style={{ gap: 6, marginBottom: 6 }}>
                          <span className="badge gray">{a.specialty}</span><PriorityBadge p={a.priority} />
                          {isSaving && <span className="k-status"><Spinner size="sm" label="Salvando" /></span>}
                        </div>
                        <div className="t">{a.name}</div>
                        <div className="muted small">{[a.territory, a.company].filter(Boolean).join(" · ")}</div>
                        <select className="small" value={a.libbs_phase} aria-label="Mover para fase" disabled={isSaving} onClick={(e) => e.stopPropagation()}
                          onChange={(e) => move(a.id, e.target.value)} style={{ height: 30, marginTop: 8, fontSize: "0.8rem" }}>
                          {data.phases.map((ph) => <option key={ph}>{ph}</option>)}
                        </select>
                      </div>
                    );
                  })}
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
