import { FormEvent, Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, download } from "../api";
import { useApp } from "../context";
import { fmtDate, fmtDateTime, fmtSize, relTime } from "../format";
import Icon from "../components/Icon";
import { Confirm, Empty, ErrorState, Field, Loading, LoadingButton, Modal, PhaseBadge, PriorityBadge, Reveal, Spinner, useToast, useUnsavedWarning } from "../components/ui";
import AssetForm from "./AssetForm";

const TABS = ["Visão geral", "Competitivo", "Viabilidade", "Documentos", "Histórico"];

export default function AssetDetail() {
  const { id } = useParams();
  const { meta, user } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const [a, setA] = useState<any>(null);
  const [err, setErr] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [tab, setTab] = useState(0);
  const [editing, setEditing] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [pptBusy, setPptBusy] = useState(false);

  const load = useCallback(() => {
    setErr("");
    api.get(`/api/assets/${id}`).then(setA).catch((e) => { setErr(e.message); setNotFound(e.status === 404); });
  }, [id]);
  useEffect(load, [load]);

  if (err && !a) {
    return (
      <section className="section"><div className="wrap">
        {notFound
          ? <Empty title="Ativo não encontrado" text="Ele pode ter sido excluído." action={<Link to="/ativos" className="btn ghost">Voltar para ativos</Link>} />
          : <ErrorState text={err} onRetry={load} />}
      </div></section>
    );
  }
  if (!a || !meta) return <section className="section"><div className="wrap"><Loading rows={6} /></div></section>;

  const ppt = async () => {
    setPptBusy(true);
    try { await download(`/api/io/asset/${a.id}/ppt`, "ficha.pptx"); toast("Ficha gerada e baixada"); }
    catch (e: any) { toast(e.message, "error"); } finally { setPptBusy(false); }
  };
  const del = async () => {
    try { await api.del(`/api/assets/${a.id}`); toast("Ativo excluído"); nav("/ativos"); } catch (e: any) { toast(e.message, "error"); }
  };
  const switchTab = (i: number) => {
    if (editing && !window.confirm("Sair da edição? Alterações não salvas serão perdidas.")) return;
    setTab(i);
    setEditing(false);
  };

  return (
    <>
      <section className="section tight deep">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 12 }}>
            <button type="button" className="btn link" style={{ color: "#EAEEF0", alignSelf: "flex-start" }} onClick={() => nav(-1)}><Icon name="back" size={16} /> Voltar</button>
            <div className="row" style={{ gap: 8 }}>
              <span className="badge" style={{ background: "rgba(255,255,255,0.1)", color: "#fff", borderColor: "transparent" }}>{a.specialty}</span>
              <PhaseBadge phase={a.libbs_phase} /><PriorityBadge p={a.priority} />
            </div>
            <h1 className="display" style={{ color: "#fff" }}>{a.name}</h1>
            <p className="lead" style={{ color: "#EAEEF0", margin: 0 }}>{[a.molecule !== a.name ? a.molecule : null, a.company, a.territory].filter(Boolean).join(" · ") || "Complete as informações principais"}</p>
          </div>
          <div className="actions">
            <LoadingButton className="btn ghost" icon="ppt" loading={pptBusy} loadingText="Gerando" onClick={ppt}>Gerar ficha PPT</LoadingButton>
            {!editing && <button type="button" className="btn primary" onClick={() => { setTab(0); setEditing(true); }}><Icon name="edit" size={18} /> Editar</button>}
            {user?.role === "admin" && <button type="button" className="btn danger" onClick={() => setConfirmDel(true)} aria-label="Excluir ativo"><Icon name="trash" size={18} /></button>}
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 24 }}>
          <div className="tabs" role="tablist">
            {TABS.map((t, i) => (
              <button type="button" role="tab" aria-selected={tab === i} key={t} className={`tab ${tab === i ? "on" : ""}`} onClick={() => switchTab(i)}>
                {t}{i === 1 && a.events.length ? ` (${a.events.length})` : ""}{i === 3 && a.documents.length ? ` (${a.documents.length})` : ""}
              </button>
            ))}
          </div>
          <div key={tab + (editing ? "e" : "")} className="page">
            {tab === 0 && (editing ? (
              <AssetForm initial={{ ...a }} submitLabel="Salvar alterações" onCancel={() => setEditing(false)}
                onSubmit={async (d) => {
                  const body: any = { version: a.version };
                  Object.keys(meta.fields).forEach((k) => (body[k] = d[k]));
                  body.specialty_id = d.specialty_id;
                  try {
                    const updated = await api.patch(`/api/assets/${a.id}`, body);
                    setA((old: any) => ({ ...old, ...updated }));
                    toast("Alterações salvas");
                    setEditing(false);
                    load();
                  } catch (e: any) {
                    if (e.status === 409) toast("Outra pessoa editou este ativo enquanto você editava.", "error", { action: { label: "Recarregar", onClick: () => { setEditing(false); load(); } } });
                    throw e;
                  }
                }} />
            ) : <Overview a={a} />)}
            {tab === 1 && <Competitive a={a} reload={load} />}
            {tab === 2 && <FV a={a} reload={load} />}
            {tab === 3 && <Docs a={a} reload={load} />}
            {tab === 4 && <History items={a.history} />}
          </div>
        </div>
      </section>
      {confirmDel && <Confirm danger confirmLabel="Excluir" title="Excluir ativo" text={`Excluir definitivamente ${a.name}, com eventos e resumo de FV? Para tirar do pipeline sem perder histórico, prefira mover para Descontinuado.`} onYes={del} onClose={() => setConfirmDel(false)} />}
    </>
  );
}

function Overview({ a }: { a: any }) {
  const { meta } = useApp();
  const groups: [string, string[]][] = [
    ["Pipeline", ["libbs_phase", "priority", "route", "expected_launch", "clinical_phase", "business_model", "owner", "next_review"]],
    ["Produto", ["molecule", "brand_reference", "indication", "pharmaceutical_form", "administration_route", "mechanism", "innovation_type", "patent", "company", "country"]],
    ["Avaliação", ["interest", "interest_reason", "idea_origin", "status_note", "next_action", "notes"]],
  ];
  const val = (k: string) => (k === "next_review" ? fmtDate(a[k]) : a[k]);
  return (
    <div className="split-7-5">
      <div className="stack">
        {groups.map(([title, keys], gi) => (
          <Reveal key={title} delay={gi * 80} className="card">
            <h3 className="h2" style={{ marginBottom: 14 }}>{title}</h3>
            <dl className="kv">
              {keys.map((k) => <Fragment key={k}><dt>{meta?.fields[k]}</dt><dd style={{ whiteSpace: "pre-wrap" }}>{val(k) || <span className="muted">Sem informação</span>}</dd></Fragment>)}
            </dl>
          </Reveal>
        ))}
      </div>
      <div className="stack">
        <Reveal className="card dark" delay={60}>
          <h3 className="h3">Próxima ação</h3>
          <p style={{ margin: "8px 0 0", color: "#fff", fontSize: "1.1rem", fontWeight: 600 }}>{a.next_action || "Nenhuma ação registrada"}</p>
          {a.next_review && <p className="muted small" style={{ marginBottom: 0 }}>Revisão em {fmtDate(a.next_review)}</p>}
        </Reveal>
        <Reveal className="card soft flat" delay={140}>
          <h3 className="h3">Último movimento competitivo</h3>
          {a.events[0] ? <p style={{ margin: "8px 0 0" }}><strong>{a.events[0].kind}</strong> · {a.events[0].company}<br /><span className="muted small">{fmtDate(a.events[0].event_date) || "Sem data"}</span></p>
            : <p className="muted small" style={{ margin: "8px 0 0" }}>Nenhum evento registrado.</p>}
        </Reveal>
        <Reveal className="card flat" delay={200}>
          <p className="small muted" style={{ margin: 0 }}>Origem: {a.source || "Não informada"}<br />Criado em {fmtDateTime(a.created_at)}{a.created_by_name ? ` por ${a.created_by_name}` : ""}<br />
            Última edição {relTime(a.updated_at)}{a.updated_by_name ? ` por ${a.updated_by_name}` : ""}</p>
        </Reveal>
      </div>
    </div>
  );
}

function Competitive({ a, reload }: { a: any; reload: () => void }) {
  const { meta } = useApp();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [ev, setEv] = useState<any>({ kind: "Fila Anvisa" });
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (adding) return;
    setAdding(true);
    try {
      const body = { ...ev };
      Object.keys(body).forEach((k) => body[k] === "" && (body[k] = null));
      await api.post(`/api/assets/${a.id}/events`, body);
      toast("Evento registrado");
      setOpen(false);
      setEv({ kind: "Fila Anvisa" });
      reload();
    } catch (e: any) { toast(e.message, "error"); } finally { setAdding(false); }
  };
  const importFile = async (f: File) => {
    const fd = new FormData();
    fd.append("file", f);
    setImporting(true);
    try {
      const r = await api.upload(`/api/io/competitive/${a.id}`, fd);
      toast(r.added ? `${r.added} eventos importados de ${r.found} encontrados` : "Nenhum evento novo: todos já estavam cadastrados");
      reload();
    } catch (e: any) { toast(e.message, "error"); } finally { setImporting(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const remove = async (eid: number) => {
    setRemoving(eid);
    try { await api.del(`/api/assets/${a.id}/events/${eid}`); toast("Evento removido"); reload(); }
    catch (e: any) { toast(e.message, "error"); } finally { setRemoving(null); }
  };

  return (
    <div className="stack">
      <div className="row">
        <div><h2 className="h2">Movimentos competitivos</h2><p className="muted small" style={{ margin: 0 }}>Fila Anvisa, CMED, importações, BQV, deferimentos e lançamentos de concorrentes.</p></div>
        <span className="spacer" />
        <input ref={fileRef} type="file" accept=".xlsx,.xlsm" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        <LoadingButton className="btn ghost" icon="upload" loading={importing} loadingText="Lendo planilha" onClick={() => fileRef.current?.click()}>Importar análise competitiva</LoadingButton>
        <button type="button" className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Novo evento</button>
      </div>
      {a.events.length === 0 ? <Empty title="Nenhum evento ainda" text="Registre manualmente ou importe uma planilha no modelo de Análise Competitiva (colunas Laboratório, Entrada na fila da Anvisa, Data do deferimento)." /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Data</th><th>Tipo</th><th>Empresa</th><th>Categoria</th><th>Descrição</th><th></th></tr></thead>
          <tbody>{a.events.map((e: any) => (
            <tr key={e.id} className={removing === e.id ? "is-refreshing" : ""}><td style={{ whiteSpace: "nowrap" }}>{fmtDate(e.event_date) || <span className="muted">Sem data</span>}</td>
              <td><span className={`badge ${e.kind === "Indeferimento" ? "red" : e.kind === "Lançamento" || e.kind === "Deferimento" ? "green" : "gray"}`}>{e.kind}</span></td>
              <td><strong>{e.company}</strong></td><td>{e.category}</td>
              <td className="small" style={{ maxWidth: 460, whiteSpace: "pre-wrap" }}>{e.description}{e.source && <div className="muted">{e.source}</div>}</td>
              <td>{removing === e.id ? <Spinner size="sm" label="Removendo" /> :
                <button type="button" className="icon-btn" aria-label="Remover evento" disabled={removing !== null} onClick={() => remove(e.id)}><Icon name="trash" size={16} /></button>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {open && (
        <Modal title="Novo evento competitivo" onClose={() => !adding && setOpen(false)}>
          <form onSubmit={add} className="form-grid">
            <Field label="Tipo" className="c-6"><select value={ev.kind} onChange={(e) => setEv({ ...ev, kind: e.target.value })}>{meta?.event_kinds.map((k) => <option key={k}>{k}</option>)}</select></Field>
            <Field label="Data" className="c-6"><input type="date" value={ev.event_date || ""} onChange={(e) => setEv({ ...ev, event_date: e.target.value })} /></Field>
            <Field label="Empresa" className="c-6"><input type="text" maxLength={200} value={ev.company || ""} onChange={(e) => setEv({ ...ev, company: e.target.value })} /></Field>
            <Field label="Categoria" hint="Ex.: Genérico, Similar, Novo" className="c-6"><input type="text" maxLength={80} value={ev.category || ""} onChange={(e) => setEv({ ...ev, category: e.target.value })} /></Field>
            <Field label="Descrição" className="c-12"><textarea maxLength={4000} value={ev.description || ""} onChange={(e) => setEv({ ...ev, description: e.target.value })} /></Field>
            <Field label="Fonte" hint="Ex.: Painel Anvisa, LogComex, CMED" className="c-12"><input type="text" maxLength={255} value={ev.source || ""} onChange={(e) => setEv({ ...ev, source: e.target.value })} /></Field>
            <div className="c-12 row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" disabled={adding} onClick={() => setOpen(false)}>Cancelar</button>
              <LoadingButton type="submit" loading={adding} loadingText="Registrando">Registrar</LoadingButton>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function FV({ a, reload }: { a: any; reload: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<any>(a.fv || {});
  const [busy, setBusy] = useState(false);
  const base = useRef(JSON.stringify(a.fv || {}));
  const dirty = JSON.stringify(f) !== base.current;
  useUnsavedWarning(dirty);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f };
      delete body.updated_at;
      Object.keys(body).forEach((k) => body[k] === "" && (body[k] = null));
      await api.put(`/api/assets/${a.id}/fv`, body);
      base.current = JSON.stringify(f);
      toast("Resumo da FV salvo");
      reload();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  return (
    <div className="split-5-7">
      <div className="stack">
        <h2 className="h2">Resumo da viabilidade</h2>
        <p className="muted">Guarde aqui só a conclusão da FV. A planilha completa pode ser anexada na aba Documentos para ficar pesquisável.</p>
        {a.fv?.updated_at && <p className="small muted">Atualizado {relTime(a.fv.updated_at)}</p>}
      </div>
      <form onSubmit={save} className="card form-grid">
        <Field label="Gate" hint="Ex.: Gate 1, Gate 3" className="c-4"><input type="text" maxLength={60} value={f.gate || ""} onChange={(e) => setF({ ...f, gate: e.target.value })} /></Field>
        <Field label="Categoria" className="c-4"><input type="text" maxLength={120} value={f.category || ""} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
        <Field label="Data da FV" className="c-4"><input type="date" value={f.fv_date || ""} onChange={(e) => setF({ ...f, fv_date: e.target.value })} /></Field>
        <Field label="Modelo de negócio" className="c-12"><input type="text" maxLength={120} value={f.business_model || ""} onChange={(e) => setF({ ...f, business_model: e.target.value })} /></Field>
        <Field label="Principais riscos" className="c-12"><textarea maxLength={6000} value={f.risks || ""} onChange={(e) => setF({ ...f, risks: e.target.value })} /></Field>
        <Field label="Conclusão" className="c-12"><textarea maxLength={6000} value={f.conclusion || ""} onChange={(e) => setF({ ...f, conclusion: e.target.value })} /></Field>
        <div className="c-12 row">
          <LoadingButton type="submit" loading={busy} loadingText="Salvando" disabled={!dirty}>Salvar resumo</LoadingButton>
          {dirty && !busy && <span className="save-status dirty"><span className="dot" /> Alterações não salvas</span>}
        </div>
      </form>
    </div>
  );
}

function Docs({ a, reload }: { a: any; reload: () => void }) {
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<number | null>(null);
  const send = async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("title", file.name);
    fd.append("asset_id", String(a.id));
    fd.append("specialty_id", String(a.specialty_id));
    setBusy(true);
    try { const d = await api.upload("/api/documents", fd); toast(d.extraction_note || `Documento enviado e indexado em ${d.chunk_count} trecho(s)`, d.extraction_note ? "error" : "ok"); reload(); }
    catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); if (ref.current) ref.current.value = ""; }
  };
  const get = async (d: any) => {
    setDownloading(d.id);
    try { await download(`/api/documents/${d.id}/download`, d.title); } catch (e: any) { toast(e.message, "error"); } finally { setDownloading(null); }
  };
  return (
    <div className="stack">
      <div className="row"><h2 className="h2">Documentos do ativo</h2><span className="spacer" />
        <input ref={ref} type="file" hidden accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.csv,.txt" onChange={(e) => e.target.files?.[0] && send(e.target.files[0])} />
        <LoadingButton icon="upload" loading={busy} loadingText="Enviando e lendo" onClick={() => ref.current?.click()}>Anexar documento</LoadingButton></div>
      {a.documents.length === 0 ? <Empty title="Sem documentos" text="Anexe a FV, pareceres, apresentações ou estudos. O conteúdo passa a aparecer nas respostas do assistente." /> : (
        <div className="grid-2 stagger">
          {a.documents.map((d: any) => (
            <div key={d.id} className="card hover row">
              <Icon name="file" size={26} />
              <div><strong style={{ color: "var(--ink)" }}>{d.title}</strong><div className="muted small">{fmtSize(d.size_bytes)} · {fmtDate(d.created_at)}</div></div>
              <span className="spacer" />
              <LoadingButton className="btn ghost sm" loading={downloading === d.id} onClick={() => get(d)}>Baixar</LoadingButton>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function History({ items }: { items: any[] }) {
  if (!items.length) return <Empty title="Sem histórico" text="As alterações aparecerão aqui." />;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Quando</th><th>Quem</th><th>O que</th><th>Antes</th><th>Depois</th></tr></thead>
      <tbody>{items.map((h) => (
        <tr key={h.id}><td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(h.at)}</td><td>{h.user_name}</td>
          <td><strong>{h.action}</strong>{h.field ? ` · ${h.field}` : ""}</td>
          <td className="small muted" style={{ maxWidth: 260 }}>{h.old_value}</td><td className="small" style={{ maxWidth: 260 }}>{h.new_value}</td></tr>
      ))}</tbody>
    </table></div>
  );
}
