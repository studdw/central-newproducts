import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, download, qs } from "../api";
import { useApp } from "../context";
import { fmtDate, relTime } from "../format";
import Icon from "../components/Icon";
import { Empty, ErrorState, Loading, LoadingButton, PhaseBadge, PriorityBadge, Spinner, useToast } from "../components/ui";
import { AssetSummary } from "../types";

export default function Assets() {
  const { meta } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const f = {
    specialty: params.get("specialty") || "", phase: params.get("phase") || "", priority: params.get("priority") || "",
    q: params.get("q") || "", sort: params.get("sort") || "updated", page: Number(params.get("page") || 1),
  };
  const [qText, setQText] = useState(f.q);
  const [data, setData] = useState<{ total: number; items: AssetSummary[] } | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    v ? p.set(k, v) : p.delete(k);
    if (k !== "page") p.delete("page");
    setParams(p, { replace: true });
  };

  useEffect(() => {
    const t = setTimeout(() => qText !== f.q && set("q", qText), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qText]);

  /* Mantém a lista antiga na tela (esmaecida) enquanto busca a nova, em vez de piscar o skeleton. */
  const load = useCallback(() => {
    setRefreshing(true);
    setLoadErr("");
    api.get(`/api/assets${qs({ ...f, size: 50 })}`)
      .then(setData)
      .catch((e) => setLoadErr(e.message))
      .finally(() => setRefreshing(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.toString()]);
  useEffect(load, [load]);

  const exportXlsx = async () => {
    setExporting(true);
    try {
      await download(`/api/io/export${qs({ specialty: f.specialty, phase: f.phase, priority: f.priority, q: f.q })}`, "ativos.xlsx");
      toast("Planilha exportada");
    } catch (e: any) { toast(e.message, "error"); } finally { setExporting(false); }
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Ativos e oportunidades</h1>
            <p className="lead" style={{ margin: 0 }}>{data ? `${data.total.toLocaleString("pt-BR")} registros encontrados com os filtros atuais.` : "Carregando registros."}</p>
          </div>
          <div className="actions">
            <LoadingButton className="btn ghost" icon="download" loading={exporting} loadingText="Exportando" onClick={exportXlsx}>Exportar Excel</LoadingButton>
            <Link to="/ativos/novo" className="btn primary"><Icon name="plus" size={18} /> Novo ativo</Link>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack">
          <div className="row">
            <input type="search" value={qText} onChange={(e) => setQText(e.target.value)} placeholder="Buscar por nome, molécula, empresa, indicação" style={{ maxWidth: 340 }} maxLength={200} aria-label="Buscar" />
            <select value={f.specialty} onChange={(e) => set("specialty", e.target.value)} style={{ width: 170 }} aria-label="Especialidade">
              <option value="">Todas especialidades</option>
              {meta?.specialties.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
            </select>
            <select value={f.phase} onChange={(e) => set("phase", e.target.value)} style={{ width: 180 }} aria-label="Fase">
              <option value="">Todas as fases</option>
              {meta?.phases.map((p) => <option key={p}>{p}</option>)}
            </select>
            <select value={f.priority} onChange={(e) => set("priority", e.target.value)} style={{ width: 160 }} aria-label="Prioridade">
              <option value="">Todas prioridades</option>
              {meta?.priorities.map((p) => <option key={p}>{p}</option>)}
            </select>
            <select value={f.sort} onChange={(e) => set("sort", e.target.value)} style={{ width: 190 }} aria-label="Ordenar">
              <option value="updated">Mais recentes</option><option value="name">Nome A a Z</option>
              <option value="phase">Fase</option><option value="priority">Prioridade</option>
            </select>
            {(f.specialty || f.phase || f.priority || f.q) && <button type="button" className="btn link" onClick={() => { setQText(""); setParams({}); }}>Limpar filtros</button>}
            {refreshing && data && <Spinner size="sm" label="Atualizando" />}
          </div>
          {loadErr && !data ? <ErrorState text={loadErr} onRetry={load} /> : !data ? <Loading rows={6} /> : data.items.length === 0 ? (
            <Empty title="Nenhum ativo encontrado" text="Ajuste os filtros, cadastre um novo ativo ou importe uma planilha da área."
              action={<div className="row"><Link to="/ativos/novo" className="btn primary">Cadastrar ativo</Link><Link to="/importar" className="btn ghost">Importar planilha</Link></div>} />
          ) : (
            <div className={`table-wrap ${refreshing ? "is-refreshing" : ""}`} aria-busy={refreshing}>
              <table>
                <thead><tr><th>Ativo</th><th>Especialidade</th><th>Território</th><th>Empresa</th><th>Fase Libbs</th><th>Prioridade</th><th>Próx. revisão</th><th>Atualizado</th></tr></thead>
                <tbody>
                  {data.items.map((a) => (
                    <tr key={a.id} className="click" onClick={() => nav(`/ativos/${a.id}`)}>
                      <td><Link to={`/ativos/${a.id}`} onClick={(e) => e.stopPropagation()}><strong>{a.name}</strong></Link>{a.molecule && a.molecule !== a.name && <div className="muted small">{a.molecule}</div>}</td>
                      <td>{a.specialty}</td><td>{a.territory}</td><td>{a.company}</td>
                      <td><PhaseBadge phase={a.libbs_phase} /></td><td><PriorityBadge p={a.priority} /></td>
                      <td>{fmtDate(a.next_review)}</td><td className="muted small">{relTime(a.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {loadErr && data && <ErrorState text={loadErr} onRetry={load} />}
          {data && pages > 1 && (
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost sm" disabled={f.page <= 1 || refreshing} onClick={() => set("page", String(f.page - 1))}>Anterior</button>
              <span className="small muted">Página {f.page} de {pages}</span>
              <button type="button" className="btn ghost sm" disabled={f.page >= pages || refreshing} onClick={() => set("page", String(f.page + 1))}>Próxima</button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
