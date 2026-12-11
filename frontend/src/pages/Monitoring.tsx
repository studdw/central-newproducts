import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, qs } from "../api";
import { useApp } from "../context";
import { fmtDate, fmtDateTime } from "../format";
import { SourceBadge } from "../components/DataBadges";
import Icon from "../components/Icon";
import Select from "../components/Select";
import { Confirm, Empty, ErrorState, Loading, LoadingButton, Spinner, useToast } from "../components/ui";
import "../intel.css";

const RUN_STATUS: Record<string, [string, string]> = {
  executando: ["blue", "Executando"], sucesso: ["green", "Sucesso"], parcial: ["amber", "Concluída com avisos"], erro: ["red", "Erro"], interrompido: ["red", "Interrompida"],
};

export default function Monitoring() {
  const [params, setParams] = useSearchParams();
  const tab = ["automacoes", "eventos", "lista"].includes(params.get("aba") || "") ? params.get("aba")! : "automacoes";
  const go = (k: string) => setParams({ aba: k }, { replace: true });
  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Monitoramento Regulatório</h1>
            <p className="lead" style={{ margin: 0 }}>Rotinas que consultam fontes públicas autorizadas, detectam novos registros e mudanças de situação e geram alertas internos.</p>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 22 }}>
          <div className="tabs" role="tablist">
            {[["automacoes", "Automações"], ["eventos", "Eventos regulatórios"], ["lista", "Lista monitorada"]].map(([k, t]) =>
              <button type="button" role="tab" key={k} aria-selected={tab === k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => go(k)}>{t}</button>)}
          </div>
          <div key={tab} className="page">
            {tab === "automacoes" && <Jobs />}
            {tab === "eventos" && <Events />}
            {tab === "lista" && <Watchlist />}
          </div>
        </div>
      </section>
    </>
  );
}

function Jobs() {
  const { user } = useApp();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [runs, setRuns] = useState<any>(null);
  const [err, setErr] = useState("");
  const [starting, setStarting] = useState<string | null>(null);
  const timer = useRef<number | undefined>();
  const load = useCallback(() => {
    setErr("");
    api.get("/api/automations/jobs").then(setD).catch((e: any) => setErr(e.message));
    api.get("/api/automations/runs").then(setRuns).catch(() => {});
  }, []);
  useEffect(load, [load]);
  const running = (d?.jobs || []).some((j: any) => j.last_run?.status === "executando");
  useEffect(() => {
    window.clearInterval(timer.current);
    if (running) timer.current = window.setInterval(load, 3000);   // acompanha a execução em segundo plano
    return () => window.clearInterval(timer.current);
  }, [running, load]);
  const run = async (code: string) => {
    setStarting(code);
    try { await api.post(`/api/automations/jobs/${code}/run`); toast("Execução iniciada. Você pode continuar usando o Hub."); load(); }
    catch (e: any) { toast(e.message, "error"); } finally { setStarting(null); }
  };
  if (err) return <ErrorState text={err} onRetry={load} />;
  if (!d) return <Loading rows={3} />;
  return (
    <div className="stack" style={{ gap: 18 }}>
      {!d.agendamento_configurado && (
        <div className="notice small">Agendamento automático não configurado: as rotinas rodam quando um administrador clica em Executar agora. Para rodar todo dia, defina a variável CRON_TOKEN no servidor e aponte um agendador para POST /api/automations/cron/&lt;rotina&gt; com o cabeçalho X-Cron-Token.</div>
      )}
      <div className="ix-cards">
        {d.jobs.map((j: any) => {
          const lr = j.last_run;
          const [cls, label] = lr ? RUN_STATUS[lr.status] || ["gray", lr.status] : ["gray", "Nunca executada"];
          return (
            <div key={j.code} className="ix-card ix-job">
              <div className="head">
                <div style={{ minWidth: 0, flex: 1 }}><strong style={{ color: "var(--ink)" }}>{j.name}</strong><div className="small muted">{j.description}</div></div>
                <span className={`badge ${cls}`}>{lr?.status === "executando" && <Spinner size="sm" />} {label}</span>
              </div>
              {lr ? (
                <div className="small stack" style={{ gap: 4 }}>
                  <span>Última execução: {fmtDateTime(lr.started_at)} ({lr.trigger}){lr.duration_s != null ? `, ${lr.duration_s}s` : ""}</span>
                  <span>Processados: <strong>{lr.processed.toLocaleString("pt-BR")}</strong> · Criados: <strong>{lr.created}</strong> · Atualizados: <strong>{lr.updated}</strong> · Ignorados: <strong>{lr.skipped.toLocaleString("pt-BR")}</strong></span>
                  {lr.message && <span className="muted">{lr.message}</span>}
                  {lr.error_count > 0 && <details className="ix-details"><summary>{lr.error_count} erro(s)</summary>{lr.errors.map((e: string, i: number) => <div key={i} className="muted">{e}</div>)}</details>}
                </div>
              ) : <span className="small muted">Ainda não rodou.</span>}
              <span className="small muted">{j.schedule}{j.next_run ? ` · próxima: ${fmtDateTime(j.next_run)}` : ""}</span>
              {user?.role === "admin" && <LoadingButton className="btn ghost sm" icon="play" loading={starting === j.code} disabled={lr?.status === "executando"} onClick={() => run(j.code)}>Executar agora</LoadingButton>}
            </div>
          );
        })}
      </div>
      <h2 className="h2">Histórico de execuções</h2>
      {!runs ? <Loading /> : runs.items.length === 0 ? <Empty title="Nenhuma execução" text="As execuções ficam registradas aqui com status, quantidades e erros." /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Início</th><th>Rotina</th><th>Gatilho</th><th>Status</th><th>Processados</th><th>Criados</th><th>Atualizados</th><th>Erros</th><th>Duração</th></tr></thead>
          <tbody>{runs.items.map((r: any) => {
            const [cls, label] = RUN_STATUS[r.status] || ["gray", r.status];
            return <tr key={r.id}><td className="ix-mono small">{fmtDateTime(r.started_at)}</td><td>{d.jobs.find((j: any) => j.code === r.job)?.name || r.job}</td><td className="small">{r.trigger}{r.triggered_by ? ` · ${r.triggered_by}` : ""}</td>
              <td><span className={`badge ${cls}`}>{label}</span></td><td className="ix-mono">{r.processed.toLocaleString("pt-BR")}</td><td className="ix-mono">{r.created}</td><td className="ix-mono">{r.updated}</td>
              <td className="ix-mono">{r.error_count}</td><td className="ix-mono small">{r.duration_s != null ? `${r.duration_s}s` : "—"}</td></tr>;
          })}</tbody>
        </table></div>
      )}
    </div>
  );
}

function Events() {
  const toast = useToast();
  const nav = useNavigate();
  const [f, setF] = useState({ kind: "", pending: true, days: "90", source: "" });
  const [page, setPage] = useState(1);
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setErr("");
    api.get(`/api/automations/events${qs({ kind: f.kind || undefined, pending: f.pending ? "true" : undefined, days: Number(f.days), source: f.source || undefined, page })}`).then(setD).catch((e: any) => setErr(e.message));
  }, [f, page]);
  useEffect(load, [load]);
  const ack = async () => {
    setBusy(true);
    try { const r = await api.post("/api/automations/events/ack", { ids: sel }); toast(`Ciência registrada em ${r.updated} evento(s)`); setSel([]); load(); }
    catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const pages = d ? Math.max(1, Math.ceil(d.total / 50)) : 1;
  return (
    <div className="stack">
      <div className="ix-filters">
        <Select value={f.kind} onChange={(v) => { setF({ ...f, kind: v }); setPage(1); }} options={Object.entries(d?.tipos || {}).map(([k, l]) => ({ value: k, label: l as string }))} placeholder="Todos os tipos" ariaLabel="Tipo" style={{ width: 200 }} />
        <Select value={f.days} onChange={(v) => { setF({ ...f, days: v }); setPage(1); }} allowEmpty={false} ariaLabel="Período" options={[{ value: "7", label: "7 dias" }, { value: "30", label: "30 dias" }, { value: "90", label: "90 dias" }, { value: "365", label: "12 meses" }]} style={{ width: 130 }} />
        <Select value={f.source} onChange={(v) => { setF({ ...f, source: v }); setPage(1); }} options={[{ value: "ANVISA_MED", label: "Anvisa" }, { value: "DEMO", label: "Fictícios (demo)" }]} placeholder="Todas as fontes" ariaLabel="Fonte" style={{ width: 170 }} />
        <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={f.pending} onChange={(e) => { setF({ ...f, pending: e.target.checked }); setPage(1); }} /> Só sem ciência</label>
        <span className="spacer" />
        <LoadingButton className="btn primary" icon="check" loading={busy} disabled={!sel.length} onClick={ack}>Registrar ciência ({sel.length})</LoadingButton>
      </div>
      {err ? <ErrorState text={err} onRetry={load} /> : !d ? <Loading rows={5} /> : d.items.length === 0 ? <Empty title="Nenhum evento" text="Execute a automação da Anvisa ou amplie o período." /> : (
        <>
          <div className="table-wrap"><table>
            <thead><tr><th><input type="checkbox" aria-label="Selecionar todos" checked={sel.length > 0 && d.items.filter((e: any) => !e.acknowledged).every((e: any) => sel.includes(e.id))}
              onChange={(e) => setSel(e.target.checked ? d.items.filter((x: any) => !x.acknowledged).map((x: any) => x.id) : [])} /></th><th>Detectado</th><th>Tipo</th><th>Evento</th><th>Antes → depois</th><th>Fonte</th><th>Ciência</th></tr></thead>
            <tbody>{d.items.map((e: any) => (
              <tr key={e.id} className={e.product_id ? "click" : ""} onClick={() => e.product_id && nav(`/inteligencia?produto=${e.product_id}`)}>
                <td onClick={(x) => x.stopPropagation()}>{!e.acknowledged && <input type="checkbox" aria-label="Selecionar" checked={sel.includes(e.id)} onChange={(x) => setSel(x.target.checked ? [...sel, e.id] : sel.filter((i) => i !== e.id))} />}</td>
                <td className="ix-mono small">{fmtDate(e.detected_at)}</td><td><span className={`badge ${e.kind === "cancelamento" ? "red" : e.kind === "novo_registro" ? "green" : "amber"}`}>{e.kind_label}</span></td>
                <td className="small"><strong>{e.title}</strong></td><td className="small">{e.old_value || "—"} → {e.new_value || "—"}</td><td><SourceBadge code={e.source} /></td>
                <td>{e.acknowledged ? <span className="badge gray">Ciente</span> : <span className="badge amber">Pendente</span>}</td></tr>
            ))}</tbody>
          </table></div>
          {pages > 1 && <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
            <span className="small muted">Página {page} de {pages}</span>
            <button type="button" className="btn ghost sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button></div>}
        </>
      )}
    </div>
  );
}

function Watchlist() {
  const toast = useToast();
  const [items, setItems] = useState<any[] | null>(null);
  const [form, setForm] = useState({ substancia: "", empresa: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [del, setDel] = useState<any>(null);
  const load = useCallback(() => { api.get("/api/automations/watchlist").then(setItems).catch((e: any) => toast(e.message, "error")); }, [toast]);
  useEffect(load, [load]);
  const add = async (e: FormEvent, kind: "substancia" | "empresa") => {
    e.preventDefault();
    setBusy(kind);
    try { await api.post("/api/automations/watchlist", { kind, value: form[kind] }); toast("Incluído na lista monitorada"); setForm({ ...form, [kind]: "" }); load(); }
    catch (x: any) { toast(x.message, "error"); } finally { setBusy(null); }
  };
  const remove = async (w: any) => { try { await api.del(`/api/automations/watchlist/${w.id}`); toast("Removido"); load(); } catch (x: any) { toast(x.message, "error"); } };
  if (!items) return <Loading />;
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>A automação da Anvisa guarda só os registros destas substâncias e empresas. Isso mantém a base leve e evita armazenar o cadastro inteiro da Anvisa.</p>
      <div className="ix-grid-2">
        {(["substancia", "empresa"] as const).map((kind) => (
          <div key={kind} className="ix-panel">
            <h3><Icon name={kind === "substancia" ? "pill" : "users"} size={18} /> {kind === "substancia" ? "Princípios ativos" : "Empresas"}</h3>
            <form className="row" onSubmit={(e) => add(e, kind)}>
              <input type="text" maxLength={200} value={form[kind]} onChange={(e) => setForm({ ...form, [kind]: e.target.value })} placeholder={kind === "substancia" ? "Ex.: semaglutida" : "Ex.: nome do laboratório"} style={{ flex: 1 }} aria-label="Novo item" />
              <LoadingButton type="submit" className="btn primary" icon="plus" loading={busy === kind} disabled={form[kind].trim().length < 2}>Incluir</LoadingButton>
            </form>
            {items.filter((w) => w.kind === kind).length === 0 ? <span className="small muted">Nenhum item.</span> : (
              <div className="chips">{items.filter((w) => w.kind === kind).map((w) => (
                <span key={w.id} className="ix-chip-x" title={`Incluído por ${w.created_by || "sistema"} em ${fmtDate(w.created_at)}`}>{w.value}<button type="button" aria-label={`Remover ${w.value}`} onClick={() => setDel(w)}><Icon name="x" size={14} /></button></span>))}</div>
            )}
          </div>
        ))}
      </div>
      {del && <Confirm title="Remover da lista monitorada" text={`Parar de monitorar "${del.value}"? Os registros já coletados continuam na base.`} confirmLabel="Remover" onYes={() => remove(del)} onClose={() => setDel(null)} />}
    </div>
  );
}
