import { DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, download, qs } from "../api";
import { useApp } from "../context";
import { fmtDateTime } from "../format";
import { BarList } from "../components/Charts";
import { SourceBadge } from "../components/DataBadges";
import Icon from "../components/Icon";
import Select from "../components/Select";
import { Confirm, Empty, ErrorState, Field, Loading, LoadingButton, Modal, useToast } from "../components/ui";
import "../intel.css";

const TABS = [
  { k: "visao", t: "Visão geral" }, { k: "importar", t: "Importar" }, { k: "lotes", t: "Lotes" }, { k: "dicionario", t: "Dicionário" },
  { k: "qualidade", t: "Qualidade" }, { k: "fontes", t: "Fontes e conectores" }, { k: "ml", t: "Preparação para ML" },
];
const ENTITIES = [
  { value: "precos", label: "Apresentações e preços (lista CMED ou planilha)" },
  { value: "produtos", label: "Catálogo de produtos registrados" },
  { value: "mercado", label: "Dados de mercado (unidades e valor por mês)" },
];
const STATUS_LABEL: Record<string, [string, string]> = {
  ativo: ["green", "Ativo"], pendente_licenca: ["amber", "Pendente de licença"], pendente_autorizacao: ["amber", "Pendente de autorização"],
  planejado: ["blue", "Planejado"], desativado: ["gray", "Desativado"],
};
const BATCH_STATUS: Record<string, [string, string]> = { em_validacao: ["amber", "Em validação"], aplicado: ["green", "Aplicado"], rejeitado: ["red", "Rejeitado"] };
const LEVEL: Record<string, [string, string]> = { ok: ["green", "Ok"], erro: ["red", "Erro"], ambiguo: ["amber", "Revisar"] };

export default function DataHub() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.k === params.get("aba")) ? params.get("aba")! : "visao";
  const [openBatch, setOpenBatch] = useState<number | null>(null);
  const go = (k: string) => setParams({ aba: k }, { replace: true });

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Central de Dados</h1>
            <p className="lead" style={{ margin: 0 }}>Recebe, padroniza e valida os dados de mercado. Nada entra nas análises sem fonte, data e validação de uma pessoa.</p>
          </div>
          <div className="actions"><button type="button" className="btn primary" onClick={() => go("importar")}><Icon name="upload" size={18} /> Importar dados</button></div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 22 }}>
          <div className="tabs" role="tablist">
            {TABS.map((t) => <button type="button" role="tab" key={t.k} aria-selected={tab === t.k} className={`tab ${tab === t.k ? "on" : ""}`} onClick={() => go(t.k)}>{t.t}</button>)}
          </div>
          <div key={tab} className="page">
            {tab === "visao" && <Overview go={go} />}
            {tab === "importar" && <ImportTab onCreated={(id) => { setOpenBatch(id); go("lotes"); }} />}
            {tab === "lotes" && <Batches openId={openBatch} setOpenId={setOpenBatch} />}
            {tab === "dicionario" && <Dictionary />}
            {tab === "qualidade" && <Quality />}
            {tab === "fontes" && <Sources />}
            {tab === "ml" && <MlTab />}
          </div>
        </div>
      </section>
    </>
  );
}

/* ---------------------------------------------------------------- visão geral */
function Overview({ go }: { go: (k: string) => void }) {
  const { user } = useApp();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"load" | "remove" | null>(null);
  const load = useCallback(() => { setErr(""); api.get("/api/data/overview").then(setD).catch((e: any) => setErr(e.message)); }, []);
  useEffect(load, [load]);
  if (err) return <ErrorState text={err} onRetry={load} />;
  if (!d) return <Loading rows={3} />;
  const t = d.totais;
  const demo = async (kind: "load" | "remove") => {
    setBusy(true);
    try {
      const r = kind === "load" ? await api.post("/api/data/demo") : await api.del("/api/data/demo");
      toast(kind === "load" ? `Demonstração carregada: ${r.produtos} produtos, ${r.precos} preços` : `Demonstração removida: ${r.produtos} produtos`);
      load();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const vp = d.validacao_produtos || {};
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="ix-kpis">
        <div className="ix-kpi dark"><strong>{t.produtos}</strong><span>produtos de mercado</span></div>
        <div className="ix-kpi"><strong>{t.apresentacoes}</strong><span>apresentações</span></div>
        <div className="ix-kpi"><strong>{t.precos.toLocaleString("pt-BR")}</strong><span>preços observados</span></div>
        <div className="ix-kpi"><strong>{t.mercado.toLocaleString("pt-BR")}</strong><span>registros de mercado</span></div>
        <div className="ix-kpi"><strong>{t.substancias}</strong><span>substâncias no dicionário</span></div>
        <div className="ix-kpi"><strong>{t.empresas}</strong><span>empresas no dicionário</span></div>
        <div className={`ix-kpi ${t.aliases_pendentes ? "alert" : ""}`}><strong>{t.aliases_pendentes}</strong><span>correspondências para validar</span></div>
        <div className={`ix-kpi ${t.lotes_em_validacao ? "alert" : ""}`}><strong>{t.lotes_em_validacao}</strong><span>lotes aguardando aprovação</span></div>
      </div>
      <div className="ix-grid-2">
        <div className="ix-panel">
          <h3><Icon name="database" size={18} /> Produtos por fonte</h3>
          <BarList data={(d.por_fonte || []).filter((x: any) => x.produtos).map((x: any) => ({ label: x.fonte, value: x.produtos }))} />
        </div>
        <div className="ix-panel">
          <h3><Icon name="shield" size={18} /> Status de validação dos produtos</h3>
          <BarList data={[{ label: "Validados", value: vp.validado || 0 }, { label: "Pendentes", value: vp.pendente || 0 }, { label: "Rejeitados", value: vp.rejeitado || 0 }]} />
          <p className="small muted" style={{ margin: 0 }}>Todo registro guarda fonte, data de coleta, data de atualização, responsável e histórico de alterações.</p>
        </div>
      </div>
      <div className="ix-grid-3">
        <button type="button" className="card hover flat" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => go("importar")}>
          <h3 className="h3">1. Importar</h3><p className="small muted" style={{ margin: "6px 0 0" }}>Excel ou CSV. O lote fica em validação, sem mexer na base.</p></button>
        <button type="button" className="card hover flat" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => go("dicionario")}>
          <h3 className="h3">2. Validar nomes</h3><p className="small muted" style={{ margin: "6px 0 0" }}>Confirme as correspondências que o sistema sugeriu e não teve certeza.</p></button>
        <button type="button" className="card hover flat" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => go("lotes")}>
          <h3 className="h3">3. Aprovar</h3><p className="small muted" style={{ margin: "6px 0 0" }}>Um administrador aprova o lote e só então os dados entram nas análises.</p></button>
      </div>
      {user?.role === "admin" && (
        <div className="ix-panel">
          <h3><Icon name="flask" size={18} /> Dados de demonstração</h3>
          <p className="small muted" style={{ margin: 0 }}>Carrega uma base fictícia (marcas, empresas, preços, vendas e eventos inventados) para apresentar o MVP. Tudo fica com o selo Fictício e pode ser removido em bloco sem afetar dados reais.</p>
          <div className="row">
            {!d.tem_demo ? (
              <LoadingButton icon="play" loading={busy} loadingText="Carregando" disabled={!d.demo_permitido} onClick={() => setConfirm("load")}>Carregar demonstração</LoadingButton>
            ) : (
              <LoadingButton className="btn danger" icon="trash" loading={busy} loadingText="Removendo" onClick={() => setConfirm("remove")}>Remover demonstração</LoadingButton>
            )}
            {!d.demo_permitido && !d.tem_demo && <span className="small muted">Disponível só com DEMO_MODE=true no servidor.</span>}
          </div>
        </div>
      )}
      {confirm && <Confirm title={confirm === "load" ? "Carregar demonstração" : "Remover demonstração"} danger={confirm === "remove"}
        text={confirm === "load" ? "Serão criados cerca de 230 produtos fictícios, com preços, vendas e eventos. Continuar?" : "Todos os registros com fonte DEMO serão apagados. Dados reais não são afetados. Continuar?"}
        confirmLabel={confirm === "load" ? "Carregar" : "Remover"} onYes={() => demo(confirm)} onClose={() => setConfirm(null)} />}
    </div>
  );
}

/* ---------------------------------------------------------------- importar */
function ImportTab({ onCreated }: { onCreated: (id: number) => void }) {
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [sources, setSources] = useState<any[]>([]);
  const [entity, setEntity] = useState("precos");
  const [source, setSource] = useState("CMED");
  const [date, setDate] = useState("");
  const [onlyWatch, setOnlyWatch] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/api/data/sources").then(setSources).catch(() => {}); }, []);
  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/\.(xlsx|xlsm|csv)$/i.test(f.name)) { toast("Use .xlsx, .xlsm ou .csv. Se a lista CMED vier em .xls, abra no Excel e salve como .xlsx.", "error"); return; }
    setFile(f);
  };
  const submit = async () => {
    if (!file) return;
    if (entity === "precos" && !date) { toast("Informe a data da lista de preços.", "error"); return; }
    const fd = new FormData();
    fd.append("file", file);
    fd.append("entity", entity);
    fd.append("source_code", source);
    if (date) fd.append("observed_on", date);
    fd.append("only_watchlist", String(onlyWatch));
    setBusy(true);
    try {
      const b = await api.upload("/api/data/imports", fd);
      toast(`Lote #${b.id} criado com ${b.rows_total} linha(s). Revise antes de aprovar.`);
      setFile(null);
      if (ref.current) ref.current.value = "";
      onCreated(b.id);
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const srcOpts = sources.filter((s) => s.kind !== "demo" && s.status !== "desativado").map((s) => ({ value: s.code, label: `${s.name}${s.status !== "ativo" ? " (extração autorizada por arquivo)" : ""}` }));
  return (
    <div className="split-7-5">
      <div className="card stack">
        <Field label="Tipo de dado"><Select value={entity} onChange={setEntity} options={ENTITIES} allowEmpty={false} ariaLabel="Tipo de dado" /></Field>
        <div className="form-grid">
          <Field label="Fonte" className="c-8" hint="Fontes licenciadas entram apenas por extração autorizada."><Select value={source} onChange={setSource} options={srcOpts} allowEmpty={false} ariaLabel="Fonte" /></Field>
          <Field label={entity === "precos" ? "Data da lista *" : "Data de coleta"} className="c-4"><input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={onlyWatch} onChange={(e) => setOnlyWatch(e.target.checked)} /> Importar só substâncias e empresas da lista monitorada (recomendado para a lista CMED completa)</label>
        <div className={`dropzone ${over ? "over" : ""}`} onClick={() => ref.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e: DragEvent) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && ref.current?.click()}>
          <Icon name="upload" size={30} />
          <div><strong style={{ color: "var(--ink)" }}>{file ? file.name : "Arraste o arquivo ou clique para escolher"}</strong>
            <div className="muted small">{file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : ".xlsx, .xlsm ou .csv. Até 25 mil linhas por lote."}</div></div>
        </div>
        <input ref={ref} type="file" hidden accept=".xlsx,.xlsm,.csv" onChange={(e) => pick(e.target.files?.[0])} />
        <LoadingButton loading={busy} loadingText="Lendo e padronizando" disabled={!file} onClick={submit} icon="upload">Criar lote para validação</LoadingButton>
      </div>
      <div className="stack">
        <div className="card soft flat stack" style={{ gap: 8 }}>
          <h3 className="h3">O que acontece depois</h3>
          <span className="small">1. O sistema encontra o cabeçalho, mesmo com linhas de título antes (como na lista CMED).</span>
          <span className="small">2. Padroniza princípio ativo, empresa, forma farmacêutica, concentração e embalagem.</span>
          <span className="small">3. Nomes parecidos, mas não idênticos, viram sugestão no Dicionário. Ninguém é ligado automaticamente sem certeza.</span>
          <span className="small">4. Um administrador aprova o lote. Antes disso, nada muda na base.</span>
        </div>
        <div className="card flat stack" style={{ gap: 6 }}>
          <h3 className="h3">Colunas reconhecidas</h3>
          <span className="small muted">Preços: Substância, Laboratório, Produto, Apresentação, Registro, EAN, Código GGREM, Classe terapêutica, Tipo de produto, PF x%, PMC x%, PMVG x%.</span>
          <span className="small muted">Produtos: Produto, Substância, Empresa, Registro, Situação, Data do registro, Vencimento, Categoria, Especialidade.</span>
          <span className="small muted">Mercado: Produto, Empresa, Período (mm/aaaa), Unidades, Valor, Canal.</span>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- lotes */
function Batches({ openId, setOpenId }: { openId: number | null; setOpenId: (v: number | null) => void }) {
  const [list, setList] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { setErr(""); api.get("/api/data/imports").then(setList).catch((e: any) => setErr(e.message)); }, []);
  useEffect(load, [load]);
  if (err) return <ErrorState text={err} onRetry={load} />;
  if (!list) return <Loading />;
  return (
    <div className="stack">
      {list.length === 0 ? <Empty title="Nenhum lote ainda" text="Importe uma planilha para criar o primeiro lote." /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>#</th><th>Arquivo</th><th>Tipo</th><th>Linhas</th><th>Ok</th><th>Revisar</th><th>Erro</th><th>Status</th><th>Criado</th></tr></thead>
          <tbody>{list.map((b) => {
            const [cls, label] = BATCH_STATUS[b.status] || ["gray", b.status];
            return (
              <tr key={b.id} className="click" onClick={() => setOpenId(b.id)}>
                <td className="ix-mono">{b.id}</td><td><strong style={{ color: "var(--ink)" }}>{b.filename}</strong></td>
                <td>{ENTITIES.find((e) => e.value === b.entity)?.label.split(" (")[0]}</td>
                <td className="ix-mono">{b.rows_total}</td><td className="ix-mono">{b.rows_valid}</td><td className="ix-mono">{b.rows_ambiguous}</td><td className="ix-mono">{b.rows_error}</td>
                <td><span className={`badge ${cls}`}>{label}</span></td><td className="small">{fmtDateTime(b.created_at)}<div className="muted">{b.created_by}</div></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      {openId !== null && <BatchModal id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}

function BatchModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const { user } = useApp();
  const toast = useToast();
  const [b, setB] = useState<any>(null);
  const [level, setLevel] = useState("");
  const [skip, setSkip] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => { api.get(`/api/data/imports/${id}${qs({ level: level || undefined })}`).then(setB).catch((e: any) => toast(e.message, "error")); }, [id, level, toast]);
  useEffect(load, [load]);
  const act = async (kind: "rematch" | "approve" | "reject") => {
    setBusy(kind);
    try {
      if (kind === "rematch") { await api.post(`/api/data/imports/${id}/rematch`); toast("Correspondências refeitas com o dicionário atual"); }
      if (kind === "approve") { const r = await api.post(`/api/data/imports/${id}/approve`, { skip_ambiguous: skip, note }); toast(`Aplicado: ${r.created} criados, ${r.updated} atualizados, ${r.skipped} ignorados`); }
      if (kind === "reject") { await api.post(`/api/data/imports/${id}/reject`, { note }); toast("Lote rejeitado"); }
      load(); onChanged();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(null); }
  };
  return (
    <Modal title={`Lote #${id}`} size="lg" onClose={onClose}>
      {!b ? <Loading rows={3} /> : (
        <div className="stack">
          <div className="row" style={{ gap: 8 }}>
            <strong style={{ color: "var(--ink)" }}>{b.filename}</strong>
            <span className={`badge ${(BATCH_STATUS[b.status] || ["gray"])[0]}`}>{(BATCH_STATUS[b.status] || ["", b.status])[1]}</span>
            {b.observed_on && <span className="badge gray">Lista de {b.observed_on.split("-").reverse().join("/")}</span>}
            <span className="small muted">Cabeçalho na linha {b.columns?.linha_cabecalho}</span>
          </div>
          <div className="ix-kpis">
            <div className="ix-kpi"><strong>{b.rows_total}</strong><span>linhas</span></div>
            <div className="ix-kpi"><strong>{b.rows_valid}</strong><span>prontas</span></div>
            <div className={`ix-kpi ${b.rows_ambiguous ? "alert" : ""}`}><strong>{b.rows_ambiguous}</strong><span>com nome a validar</span></div>
            <div className={`ix-kpi ${b.rows_error ? "alert" : ""}`}><strong>{b.rows_error}</strong><span>com erro</span></div>
            {b.status === "aplicado" && <div className="ix-kpi dark"><strong>{b.rows_created}/{b.rows_updated}</strong><span>criados / atualizados</span></div>}
          </div>
          {b.options?.filtered_out > 0 && <p className="small muted" style={{ margin: 0 }}>{b.options.filtered_out} linha(s) fora da lista monitorada foram ignoradas.</p>}
          <div className="seg" role="group" aria-label="Filtrar linhas">
            {[["", "Todas"], ["ok", "Prontas"], ["ambiguo", "Revisar"], ["erro", "Erro"]].map(([k, t]) => <button type="button" key={k} className={level === k ? "on" : ""} onClick={() => setLevel(k)}>{t}</button>)}
          </div>
          <div className="table-wrap" style={{ maxHeight: "42vh", overflowY: "auto" }}><table>
            <thead><tr><th>Linha</th><th>Status</th><th>Substância</th><th>Empresa</th><th>Produto / apresentação</th><th>Problemas</th></tr></thead>
            <tbody>{(b.rows || []).map((r: any) => {
              const [cls, label] = LEVEL[r.nivel] || ["gray", r.nivel];
              const d = r.dados || {};
              return (
                <tr key={r.n} className={`ix-row-${r.nivel}`}>
                  <td className="ix-mono">{r.n}</td><td><span className={`badge ${cls}`}>{label}</span></td>
                  <td className="small"><strong>{r.substancia?.label || r.bruto?.substance || "—"}</strong><div className="muted">{r.substancia?.status}</div></td>
                  <td className="small"><strong>{r.empresa?.label || r.bruto?.company || "—"}</strong><div className="muted">{r.empresa?.status}</div></td>
                  <td className="small">{d.brand}{d.presentation && <div className="muted">{d.presentation} · {d.form || "forma?"} · {d.strength_text || "?"} · x{d.pack_size || "?"}</div>}
                    {d.prices && <div className="muted">{d.prices.map((p: any) => `${p.tipo} ${p.aliquota}: ${p.valor}`).join(" · ")}</div>}</td>
                  <td className="small">{(r.problemas || []).map((p: any, i: number) => <div key={i}>{p.msg}</div>)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
          {b.rows_filtered > (b.rows || []).length && <p className="small muted" style={{ margin: 0 }}>Mostrando as primeiras 100 de {b.rows_filtered} linhas.</p>}
          {b.status === "em_validacao" && (
            <div className="stack" style={{ gap: 10 }}>
              {b.rows_ambiguous > 0 && <div className="notice small">Há nomes parecidos com registros existentes. Valide em Dicionário e clique em Reprocessar, ou aprove ignorando essas linhas.</div>}
              <Field label="Observação (opcional)"><input type="text" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <div className="ix-sticky-actions">
                <LoadingButton className="btn ghost" icon="refresh" loading={busy === "rematch"} onClick={() => act("rematch")}>Reprocessar</LoadingButton>
                {user?.role === "admin" ? (
                  <>
                    <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> Ignorar linhas a revisar</label>
                    <LoadingButton className="btn danger" loading={busy === "reject"} onClick={() => act("reject")}>Rejeitar</LoadingButton>
                    <LoadingButton icon="check" loading={busy === "approve"} loadingText="Aplicando" onClick={() => act("approve")}>Aprovar e aplicar</LoadingButton>
                  </>
                ) : <span className="small muted">Aguardando aprovação de um administrador.</span>}
              </div>
            </div>
          )}
          {b.decided_by && <p className="small muted" style={{ margin: 0 }}>Decidido por {b.decided_by} em {fmtDateTime(b.decided_at)}{b.note ? `: ${b.note}` : ""}</p>}
        </div>
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------------- dicionário */
function Dictionary() {
  const { user } = useApp();
  const toast = useToast();
  const [status, setStatus] = useState("sugerido");
  const [entity, setEntity] = useState("");
  const [items, setItems] = useState<any[] | null>(null);
  const [choice, setChoice] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [view, setView] = useState<"aliases" | "substancia" | "empresa">("aliases");
  const load = useCallback(() => {
    setItems(null);
    api.get(`/api/data/dictionary/aliases${qs({ status, entity: entity || undefined })}`).then(setItems).catch((e: any) => toast(e.message, "error"));
  }, [status, entity, toast]);
  useEffect(() => { if (view === "aliases") load(); }, [load, view]);
  const decide = async (a: any, action: "aprovar" | "rejeitar") => {
    const target = choice[a.id] ?? a.candidates?.[0]?.id;
    setBusy(a.id);
    try {
      await api.post(`/api/data/dictionary/aliases/${a.id}`, { action, target_id: action === "aprovar" ? target : null });
      toast(action === "aprovar" ? `"${a.raw}" agora equivale ao registro escolhido` : `"${a.raw}" será tratado como registro novo`);
      setItems((l) => (l || []).filter((x) => x.id !== a.id));
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(null); }
  };
  return (
    <div className="stack">
      <div className="view-toggle" role="tablist" aria-label="Dicionário" style={{ alignSelf: "flex-start" }}>
        <button type="button" className={view === "aliases" ? "on" : ""} onClick={() => setView("aliases")}>De-para</button>
        <button type="button" className={view === "substancia" ? "on" : ""} onClick={() => setView("substancia")}>Substâncias</button>
        <button type="button" className={view === "empresa" ? "on" : ""} onClick={() => setView("empresa")}>Empresas</button>
      </div>
      {view !== "aliases" ? <DictList entity={view} /> : (
        <>
          <div className="ix-filters">
            <div className="seg">{[["sugerido", "Para validar"], ["aprovado", "Aprovados"], ["rejeitado", "Rejeitados"]].map(([k, t]) => <button type="button" key={k} className={status === k ? "on" : ""} onClick={() => setStatus(k)}>{t}</button>)}</div>
            <Select value={entity} onChange={setEntity} options={[{ value: "substancia", label: "Substâncias" }, { value: "empresa", label: "Empresas" }]} placeholder="Substâncias e empresas" ariaLabel="Tipo" style={{ width: 230 }} />
          </div>
          <p className="small muted" style={{ margin: 0 }}>Quando um nome é parecido, mas não idêntico, o sistema não liga sozinho: a equipe confirma. Aprovar cria um de-para usado em todas as importações seguintes.</p>
          {!items ? <Loading /> : items.length === 0 ? <Empty title="Nada por aqui" text={status === "sugerido" ? "Nenhuma correspondência aguardando validação." : "Nenhum registro neste filtro."} /> : (
            <div className="stack" style={{ gap: 10 }}>
              {items.map((a) => (
                <div key={a.id} className="train-q">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="badge gray">{a.entity === "substancia" ? "Substância" : "Empresa"}</span>
                      <strong style={{ color: "var(--ink)" }}>{a.raw}</strong>
                      <span className="small muted">{a.occurrences} ocorrência(s)</span>
                      {a.status === "aprovado" && <span className="small">equivale a <strong>{a.target_label}</strong></span>}
                    </div>
                    {a.status === "sugerido" && (
                      <div className="ix-candidates" style={{ marginTop: 8 }} role="radiogroup" aria-label="Correspondência">
                        {(a.candidates || []).map((c: any) => {
                          const on = (choice[a.id] ?? a.candidates[0].id) === c.id;
                          return <label key={c.id} className={on ? "on" : ""}><input type="radio" name={`al-${a.id}`} checked={on} onChange={() => setChoice({ ...choice, [a.id]: c.id })} />{c.label} <span className="muted">{c.score}%</span></label>;
                        })}
                      </div>
                    )}
                    {a.decided_by && <div className="small muted" style={{ marginTop: 4 }}>{a.decided_by} · {fmtDateTime(a.decided_at)}</div>}
                  </div>
                  {a.status === "sugerido" && (user?.role === "admin" ? (
                    <div className="row">
                      <LoadingButton className="btn primary sm" icon="check" loading={busy === a.id} onClick={() => decide(a, "aprovar")}>É o mesmo</LoadingButton>
                      <button type="button" className="btn ghost sm" disabled={busy === a.id} onClick={() => decide(a, "rejeitar")}>É outro</button>
                    </div>
                  ) : <span className="small muted">Validação por administrador</span>)}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function DictList({ entity }: { entity: "substancia" | "empresa" }) {
  const { user } = useApp();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<any[] | null>(null);
  const [merge, setMerge] = useState<any>(null);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.get(`/api/data/dictionary/${entity}${qs({ q: q.trim() || undefined })}`).then(setItems).catch((e: any) => toast(e.message, "error")); }, [entity, q, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const doMerge = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/api/data/dictionary/${entity}/merge`, { keep_id: Number(target), remove_id: merge.id });
      toast(`Registros unidos. ${r.moved} produto(s) movidos.`);
      setMerge(null); setTarget(""); load();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar ${entity === "substancia" ? "substância" : "empresa"}`} style={{ maxWidth: 320 }} maxLength={100} aria-label="Buscar" />
      {!items ? <Loading /> : items.length === 0 ? <Empty title="Nada encontrado" text="Os registros aparecem aqui depois da primeira importação aprovada." /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Nome</th><th>{entity === "substancia" ? "Classe terapêutica" : "CNPJ"}</th><th>Produtos</th><th>De-para</th><th>Fonte</th><th></th></tr></thead>
          <tbody>{items.map((o) => (
            <tr key={o.id}><td><strong style={{ color: "var(--ink)" }}>{o.name}</strong></td><td className="small">{o.extra || "—"}</td>
              <td className="ix-mono">{o.produtos}</td><td className="ix-mono">{o.aliases}</td><td><SourceBadge code={o.fonte} /></td>
              <td>{user?.role === "admin" && <button type="button" className="btn ghost sm" onClick={() => setMerge(o)}>Unir com...</button>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {merge && (
        <Modal title="Unir registros duplicados" onClose={() => !busy && setMerge(null)}>
          <div className="stack">
            <p className="muted" style={{ margin: 0 }}>Os produtos de <strong>{merge.name}</strong> passam para o registro escolhido, e "{merge.name}" vira um de-para aprovado. A ação fica no histórico.</p>
            <Field label="Manter o registro"><Select value={target} onChange={setTarget} ariaLabel="Registro mantido" placeholder="Escolha" options={(items || []).filter((x) => x.id !== merge.id).map((x) => ({ value: String(x.id), label: x.name }))} /></Field>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setMerge(null)}>Cancelar</button>
              <LoadingButton loading={busy} disabled={!target} onClick={doMerge}>Unir</LoadingButton>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- qualidade */
function Quality() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [sev, setSev] = useState("");
  const load = useCallback(() => { setErr(""); setD(null); api.get("/api/data/quality").then(setD).catch((e: any) => setErr(e.message)); }, []);
  useEffect(load, [load]);
  if (err) return <ErrorState text={err} onRetry={load} />;
  if (!d) return <Loading />;
  const items = d.itens.filter((i: any) => !sev || i.severidade === sev);
  const SEV: Record<string, string> = { alta: "red", media: "amber", baixa: "gray" };
  return (
    <div className="stack">
      <div className="ix-filters">
        <div className="seg">{[["", `Todos (${d.total})`], ["alta", `Alta (${d.por_severidade.alta})`], ["media", `Média (${d.por_severidade.media})`], ["baixa", `Baixa (${d.por_severidade.baixa})`]].map(([k, t]) =>
          <button type="button" key={k} className={sev === k ? "on" : ""} onClick={() => setSev(k)}>{t}</button>)}</div>
        <span className="spacer" />
        <button type="button" className="btn ghost sm" onClick={load}><Icon name="refresh" size={15} /> Verificar de novo</button>
      </div>
      {items.length === 0 ? <Empty title="Nenhum problema encontrado" text="Duplicidades, inconsistências e lacunas aparecem aqui." /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Severidade</th><th>Registro</th><th>Problema</th><th>Sugestão</th></tr></thead>
          <tbody>{items.map((i: any, n: number) => (
            <tr key={n}><td><span className={`badge ${SEV[i.severidade]}`}>{i.severidade}</span></td>
              <td>{i.entidade === "produto" ? <Link to={`/inteligencia?produto=${i.id}`}>{i.registro}</Link> : <strong style={{ color: "var(--ink)" }}>{i.registro}</strong>}<div className="small muted">{i.entidade}</div></td>
              <td className="small">{i.problema}</td><td className="small muted">{i.sugestao || "—"}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- fontes */
function Sources() {
  const { user } = useApp();
  const toast = useToast();
  const [list, setList] = useState<any[] | null>(null);
  const load = useCallback(() => { api.get("/api/data/sources").then(setList).catch((e: any) => toast(e.message, "error")); }, [toast]);
  useEffect(load, [load]);
  const change = async (s: any, status: string) => {
    try { await api.patch(`/api/data/sources/${s.id}`, { status, notes: s.notes }); toast("Status da fonte atualizado"); load(); } catch (e: any) { toast(e.message, "error"); }
  };
  if (!list) return <Loading />;
  return (
    <div className="stack">
      <div className="notice small">Só fontes públicas e abertas têm conector automático. Bases licenciadas (IQVIA, GlobalData) e sistemas que exigem credencial ficam como pendentes até haver contrato e autorização da TI. Nenhuma conexão simulada é usada.</div>
      <div className="ix-cards">
        {list.map((s) => {
          const [cls, label] = STATUS_LABEL[s.status] || ["gray", s.status];
          return (
            <div key={s.id} className="ix-card ix-src">
              <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                <div style={{ minWidth: 0 }}><strong style={{ color: "var(--ink)" }}>{s.name}</strong><div className="small muted">{s.code} · {s.kind}</div></div>
                <span className={`badge ${cls} st`}>{label}</span>
              </div>
              {s.requires && <p className="small" style={{ margin: 0 }}>{s.requires}</p>}
              {s.notes && <p className="small muted" style={{ margin: 0 }}>{s.notes}</p>}
              {s.url && <a className="small" href={s.url} target="_blank" rel="noopener noreferrer">Abrir página oficial</a>}
              <span className="small muted">Última sincronização: {s.last_sync_at ? fmtDateTime(s.last_sync_at) : "nunca"}</span>
              {user?.role === "admin" && s.kind !== "demo" && (
                <Select size="sm" value={s.status} onChange={(v) => change(s, v)} allowEmpty={false} ariaLabel="Status da fonte"
                  options={Object.entries(STATUS_LABEL).map(([k, [, l]]) => ({ value: k, label: l }))} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- preparação para ML */
function MlTab() {
  const { user } = useApp();
  const toast = useToast();
  const [rd, setRd] = useState<any>(null);
  const [ds, setDs] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [form, setForm] = useState({ name: "", entity: "precos", purpose: "treino", include_demo: false });
  const [busy, setBusy] = useState(false);
  const [mOpen, setMOpen] = useState(false);
  const load = useCallback(() => {
    api.get("/api/ml/readiness").then(setRd).catch((e: any) => toast(e.message, "error"));
    api.get("/api/ml/datasets").then(setDs).catch(() => {});
    api.get("/api/ml/models").then(setModels).catch(() => {});
  }, [toast]);
  useEffect(load, [load]);
  const create = async () => {
    setBusy(true);
    try { const r = await api.post("/api/ml/datasets", form); toast(`Versão congelada com ${r.row_count} linhas`); setForm({ ...form, name: "" }); load(); }
    catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const status = async (m: any, s: string) => {
    try { await api.post(`/api/ml/models/${m.id}/status`, { status: s }); toast("Status do modelo atualizado"); load(); } catch (e: any) { toast(e.message, "error"); }
  };
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="notice small">Nenhum modelo é treinado pela aplicação. Esta área organiza os dados históricos, congela versões para treino e validação e registra modelos treinados fora, com suas métricas. Dados de demonstração não contam para a prontidão.</div>
      <h2 className="h2">Prontidão dos dados</h2>
      {!rd ? <Loading rows={2} /> : (
        <div className="ix-cards">
          {rd.casos.map((c: any) => (
            <div key={c.code} className="ix-card">
              <div className="row"><strong style={{ color: "var(--ink)" }}>{c.name}</strong><span className="spacer" /><span className={`badge ${c.ready ? "green" : "amber"}`}>{c.ready ? "Pronto" : "Dados insuficientes"}</span></div>
              <div className="ix-progress" aria-label={`${c.progress}%`}><span style={{ width: `${c.progress}%` }} /></div>
              <span className="small">{c.detail}</span>
              <span className="small muted">Mínimo: {c.need}</span>
            </div>
          ))}
        </div>
      )}
      <div className="split-5-7">
        <div className="card stack">
          <h3 className="h3">Congelar versão de dataset</h3>
          <Field label="Nome"><input type="text" maxLength={160} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Preços CMED 2025-2026" /></Field>
          <div className="form-grid">
            <Field label="Conjunto" className="c-6"><Select value={form.entity} onChange={(v) => setForm({ ...form, entity: v })} allowEmpty={false} ariaLabel="Conjunto" options={[{ value: "precos", label: "Preços" }, { value: "mercado", label: "Mercado" }, { value: "oportunidades", label: "Oportunidades" }]} /></Field>
            <Field label="Uso" className="c-6"><Select value={form.purpose} onChange={(v) => setForm({ ...form, purpose: v })} allowEmpty={false} ariaLabel="Uso" options={[{ value: "treino", label: "Treino" }, { value: "validacao", label: "Validação" }, { value: "inferencia", label: "Inferência" }]} /></Field>
          </div>
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={form.include_demo} onChange={(e) => setForm({ ...form, include_demo: e.target.checked })} /> Incluir dados fictícios (só para testar o fluxo; não podem gerar modelo)</label>
          {user?.role === "admin" ? <LoadingButton loading={busy} disabled={form.name.trim().length < 2} onClick={create}>Congelar versão</LoadingButton> : <span className="small muted">Somente administradores.</span>}
        </div>
        <div className="stack">
          <h3 className="h3">Versões de datasets</h3>
          {ds.length === 0 ? <Empty title="Nenhuma versão" text="Congele uma versão para registrar de onde vieram os dados de cada modelo." /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>#</th><th>Nome</th><th>Uso</th><th>Linhas</th><th>Hash</th><th></th></tr></thead>
              <tbody>{ds.map((d) => (
                <tr key={d.id}><td className="ix-mono">{d.id}</td><td><strong style={{ color: "var(--ink)" }}>{d.name}</strong>{d.includes_demo && <> <span className="badge red">Fictício</span></>}<div className="small muted">{d.entity} · {fmtDateTime(d.created_at)}</div></td>
                  <td>{d.purpose}</td><td className="ix-mono">{d.row_count.toLocaleString("pt-BR")}</td><td className="ix-mono small">{d.sha256}</td>
                  <td><button type="button" className="btn ghost sm" onClick={() => download(`/api/ml/datasets/${d.id}/csv`, `dataset_${d.id}.csv`).catch((e: any) => toast(e.message, "error"))}><Icon name="download" size={15} /></button></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </div>
      <div className="stack">
        <div className="row"><h3 className="h3">Registro de modelos</h3><span className="spacer" />{user?.role === "admin" && <button type="button" className="btn ghost sm" onClick={() => setMOpen(true)}><Icon name="plus" size={15} /> Registrar modelo</button>}</div>
        {models.length === 0 ? <Empty title="Nenhum modelo registrado" text="Quando houver dados reais suficientes, os modelos treinados e validados ficam registrados aqui com dataset, versão e métricas." /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Modelo</th><th>Tarefa</th><th>Datasets</th><th>Métricas</th><th>Status</th><th></th></tr></thead>
            <tbody>{models.map((m) => (
              <tr key={m.id}><td><strong style={{ color: "var(--ink)" }}>{m.name}</strong> <span className="muted">v{m.version}</span></td><td>{m.task}</td>
                <td className="small">treino #{m.train_dataset_id}{m.validation_dataset_id ? ` · validação #${m.validation_dataset_id}` : ""}</td>
                <td className="small">{Object.entries(m.metrics || {}).map(([k, v]) => `${k}: ${v}`).join(" · ") || "—"}</td>
                <td><span className={`badge ${m.status === "validado" ? "green" : m.status === "rejeitado" ? "red" : "gray"}`}>{m.status}</span></td>
                <td>{user?.role === "admin" && m.status === "registrado" && <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn ghost sm" onClick={() => status(m, "validado")}>Validar</button>
                  <button type="button" className="btn danger sm" onClick={() => status(m, "rejeitado")}>Rejeitar</button></div>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {mOpen && <ModelModal datasets={ds} onClose={() => setMOpen(false)} onSaved={() => { setMOpen(false); load(); }} />}
    </div>
  );
}

function ModelModal({ datasets, onClose, onSaved }: { datasets: any[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: "", version: "1.0", task: "", train: "", valid: "", metrics: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const metrics: Record<string, number> = {};
    for (const part of f.metrics.split(/[;\n]/)) {
      const [k, v] = part.split("=").map((x) => x.trim());
      if (!k) continue;
      const n = Number((v || "").replace(",", "."));
      if (!Number.isFinite(n)) { toast(`Métrica inválida: ${part}`, "error"); return; }
      metrics[k] = n;
    }
    setBusy(true);
    try {
      await api.post("/api/ml/models", { name: f.name, version: f.version, task: f.task, train_dataset_id: Number(f.train), validation_dataset_id: f.valid ? Number(f.valid) : null, metrics, notes: f.notes || null });
      toast("Modelo registrado"); onSaved();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const opt = (p: string) => datasets.filter((d) => d.purpose === p).map((d) => ({ value: String(d.id), label: `#${d.id} ${d.name}${d.includes_demo ? " (fictício)" : ""}` }));
  return (
    <Modal title="Registrar modelo" onClose={() => !busy && onClose()}>
      <div className="form-grid">
        <Field label="Nome" className="c-8"><input type="text" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Versão" className="c-4"><input type="text" maxLength={30} value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} /></Field>
        <Field label="Tarefa" className="c-12" hint="Ex.: projeção de mercado, padrão de preço"><input type="text" maxLength={40} value={f.task} onChange={(e) => setF({ ...f, task: e.target.value })} /></Field>
        <Field label="Dataset de treino" className="c-6"><Select value={f.train} onChange={(v) => setF({ ...f, train: v })} options={opt("treino")} placeholder="Escolha" ariaLabel="Treino" /></Field>
        <Field label="Dataset de validação" className="c-6"><Select value={f.valid} onChange={(v) => setF({ ...f, valid: v })} options={opt("validacao")} placeholder="Nenhum" ariaLabel="Validação" /></Field>
        <Field label="Métricas" className="c-12" hint="Uma por linha ou separadas por ponto e vírgula. Ex.: MAPE=12,5; R2=0,81"><textarea rows={3} value={f.metrics} onChange={(e) => setF({ ...f, metrics: e.target.value })} /></Field>
        <Field label="Notas" className="c-12"><textarea rows={2} maxLength={4000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}>
        <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
        <LoadingButton loading={busy} disabled={!f.name || !f.task || !f.train} onClick={save}>Registrar</LoadingButton>
      </div>
    </Modal>
  );
}
