import { FormEvent, Fragment, useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, download, qs } from "../api";
import { useApp } from "../context";
import { fmtDate, fmtDateTime } from "../format";
import { BarList, Columns, Line } from "../components/Charts";
import { DemoNotice, SourceBadge, ValidationBadge } from "../components/DataBadges";
import Icon from "../components/Icon";
import Select from "../components/Select";
import { Empty, ErrorState, Field, Loading, LoadingButton, Modal, useToast } from "../components/ui";
import "../intel.css";

const CATEGORIES = ["Referência", "Novo", "Genérico", "Similar", "Biológico", "Específico", "Fitoterápico", "Outro"];
const REG_STATUS = ["Válido", "Vencido", "Cancelado", "Caduco", "Em análise", "Indeferido", "Desconhecido"];
const STATUS_CLS: Record<string, string> = { "Válido": "green", Vencido: "amber", Cancelado: "red", Caduco: "red", Indeferido: "red", "Em análise": "blue" };
const EVENT_LABEL: Record<string, string> = { novo_registro: "Novo registro", mudanca_status: "Mudança de situação", cancelamento: "Cancelamento", vencimento_proximo: "Vencimento próximo", atualizacao: "Atualização" };

export const RegBadge = ({ s }: { s?: string | null }) => <span className={`badge ${STATUS_CLS[s || ""] || "gray"}`}>{s || "Desconhecido"}</span>;

export default function Competitive() {
  const [params, setParams] = useSearchParams();
  const tab = ["produtos", "comparar", "paineis"].includes(params.get("aba") || "") ? params.get("aba")! : "produtos";
  const productId = Number(params.get("produto")) || null;
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }); };
  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Inteligência Competitiva</h1>
            <p className="lead" style={{ margin: 0 }}>Produtos registrados no mercado, concorrentes, apresentações e movimentações. Todo número vem de dado cadastrado, com fonte.</p>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 22 }}>
          <div className="tabs" role="tablist">
            {[["produtos", "Produtos"], ["comparar", "Comparar"], ["paineis", "Painéis"]].map(([k, t]) =>
              <button type="button" role="tab" key={k} aria-selected={tab === k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => set("aba", k)}>{t}</button>)}
          </div>
          <div key={tab} className="page">
            {tab === "produtos" && <Products onOpen={(id) => set("produto", String(id))} />}
            {tab === "comparar" && <Compare onOpen={(id) => set("produto", String(id))} />}
            {tab === "paineis" && <Dashboards onOpen={(id) => set("produto", String(id))} />}
          </div>
        </div>
      </section>
      {productId && <ProductModal id={productId} onClose={() => set("produto", null)} />}
    </>
  );
}

/* ---------------------------------------------------------------- produtos */
function Products({ onOpen }: { onOpen: (id: number) => void }) {
  const { meta } = useApp();
  const toast = useToast();
  const [f, setF] = useState({ q: "", specialty: "", status: "", category: "", source: "", validation: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const load = useCallback(() => {
    setErr("");
    api.get(`/api/ci/products${qs({ ...f, page, size: 50 })}`).then(setData).catch((e: any) => setErr(e.message));
  }, [f, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const upd = (k: string, v: string) => { setF({ ...f, [k]: v }); setPage(1); };
  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;
  const exp = async () => {
    setExporting(true);
    try { await download(`/api/ci/products/export${qs({ q: f.q, specialty: f.specialty, status: f.status, category: f.category, source: f.source })}`, "produtos.xlsx"); }
    catch (e: any) { toast(e.message, "error"); } finally { setExporting(false); }
  };
  return (
    <div className="stack">
      <div className="ix-filters">
        <input type="search" value={f.q} onChange={(e) => upd("q", e.target.value)} placeholder="Produto, substância, empresa ou registro" maxLength={100} aria-label="Buscar" />
        <Select value={f.specialty} onChange={(v) => upd("specialty", v)} options={(meta?.specialties || []).map((s: any) => ({ value: s.code, label: s.name }))} placeholder="Especialidades" ariaLabel="Especialidade" style={{ width: 170 }} />
        <Select value={f.status} onChange={(v) => upd("status", v)} options={REG_STATUS} placeholder="Situação" ariaLabel="Situação" style={{ width: 150 }} />
        <Select value={f.category} onChange={(v) => upd("category", v)} options={CATEGORIES} placeholder="Categoria" ariaLabel="Categoria" style={{ width: 150 }} />
        <Select value={f.validation} onChange={(v) => upd("validation", v)} options={[{ value: "validado", label: "Validados" }, { value: "pendente", label: "Pendentes" }, { value: "rejeitado", label: "Rejeitados" }]} placeholder="Validação" ariaLabel="Validação" style={{ width: 150 }} />
        <Select value={f.source} onChange={(v) => upd("source", v)} options={[{ value: "ANVISA_MED", label: "Anvisa" }, { value: "CMED", label: "CMED" }, { value: "PLANILHA", label: "Planilhas" }, { value: "MANUAL", label: "Manual" }, { value: "DEMO", label: "Fictícios (demo)" }]} placeholder="Fonte" ariaLabel="Fonte" style={{ width: 150 }} />
        <span className="spacer" />
        <LoadingButton className="btn ghost" icon="download" loading={exporting} onClick={exp}>Exportar</LoadingButton>
        <button type="button" className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" size={18} /> Novo produto</button>
      </div>
      {err ? <ErrorState text={err} onRetry={load} /> : !data ? <Loading rows={6} /> : data.items.length === 0 ? (
        <Empty title="Nenhum produto encontrado" text="Ajuste os filtros, cadastre manualmente ou importe dados na Central de Dados."
          action={<Link to="/central-de-dados?aba=importar" className="btn ghost">Importar dados</Link>} />
      ) : (
        <>
          <span className="small muted">{data.total.toLocaleString("pt-BR")} produto(s)</span>
          <div className="table-wrap"><table>
            <thead><tr><th>Produto</th><th>Substância</th><th>Empresa</th><th>Categoria</th><th>Situação</th><th>Registro</th><th>Fonte</th><th>Validação</th></tr></thead>
            <tbody>{data.items.map((p: any) => (
              <tr key={p.id} className="click" onClick={() => onOpen(p.id)}>
                <td><strong style={{ color: "var(--ink)" }}>{p.brand_name}</strong>{p.is_libbs && <> <span className="badge dark">Libbs</span></>}<div className="small muted">{p.specialty || ""}</div></td>
                <td>{p.substance || <span className="muted">—</span>}</td><td>{p.company || <span className="muted">—</span>}</td><td>{p.category || "—"}</td>
                <td><RegBadge s={p.registration_status} /></td><td className="ix-mono small">{p.registration_number || "—"}</td>
                <td><SourceBadge code={p.source_code} name={p.source} /></td><td><ValidationBadge status={p.validation_status} /></td>
              </tr>
            ))}</tbody>
          </table></div>
          {pages > 1 && <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
            <span className="small muted">Página {page} de {pages}</span>
            <button type="button" className="btn ghost sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button></div>}
        </>
      )}
      {creating && <NewProduct onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); load(); onOpen(id); }} />}
    </div>
  );
}

function NewProduct({ onClose, onSaved }: { onClose: () => void; onSaved: (id: number) => void }) {
  const { meta } = useApp();
  const toast = useToast();
  const [f, setF] = useState<any>({ brand_name: "", substance: "", company: "", specialty_id: "", category: "", registration_number: "", registration_status: "Desconhecido", registration_date: "", expiry_date: "", therapeutic_class: "", indication: "", presentation: "" });
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body: any = {};
      Object.entries(f).forEach(([k, v]) => (body[k] = v === "" ? null : v));
      body.specialty_id = f.specialty_id ? Number(f.specialty_id) : null;
      body.registration_status = f.registration_status || "Desconhecido";
      const r = await api.post("/api/ci/products", body);
      toast("Produto cadastrado. Ele fica pendente até a validação de um administrador.");
      onSaved(r.id);
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Novo produto de mercado" size="lg" onClose={() => !busy && onClose()}>
      <form onSubmit={submit} className="form-grid">
        <Field label="Nome do produto *" className="c-6"><input type="text" required minLength={2} maxLength={200} value={f.brand_name} onChange={s("brand_name")} /></Field>
        <Field label="Princípio ativo *" className="c-6" hint="Combinações: separe com +"><input type="text" required minLength={2} maxLength={300} value={f.substance} onChange={s("substance")} /></Field>
        <Field label="Empresa *" className="c-6"><input type="text" required minLength={2} maxLength={200} value={f.company} onChange={s("company")} /></Field>
        <Field label="Especialidade" className="c-6"><Select value={String(f.specialty_id)} onChange={(v) => setF({ ...f, specialty_id: v })} options={(meta?.specialties || []).map((x: any) => ({ value: String(x.id), label: x.name }))} placeholder="Não definida" ariaLabel="Especialidade" /></Field>
        <Field label="Categoria" className="c-4"><Select value={f.category} onChange={(v) => setF({ ...f, category: v })} options={CATEGORIES} placeholder="Não definida" ariaLabel="Categoria" /></Field>
        <Field label="Situação do registro" className="c-4"><Select value={f.registration_status} onChange={(v) => setF({ ...f, registration_status: v })} options={REG_STATUS} allowEmpty={false} ariaLabel="Situação" /></Field>
        <Field label="Número do registro" className="c-4"><input type="text" maxLength={40} value={f.registration_number} onChange={s("registration_number")} /></Field>
        <Field label="Data do registro" className="c-4"><input type="date" value={f.registration_date} onChange={s("registration_date")} /></Field>
        <Field label="Vencimento" className="c-4"><input type="date" value={f.expiry_date} onChange={s("expiry_date")} /></Field>
        <Field label="Classe terapêutica" className="c-4"><input type="text" maxLength={200} value={f.therapeutic_class} onChange={s("therapeutic_class")} /></Field>
        <Field label="Primeira apresentação" className="c-12" hint="Ex.: 20 MG COM REV CT BL X 30. Forma, concentração e embalagem são lidas automaticamente."><input type="text" maxLength={300} value={f.presentation} onChange={s("presentation")} /></Field>
        <Field label="Indicação" className="c-12"><textarea rows={2} maxLength={2000} value={f.indication} onChange={s("indication")} /></Field>
        <div className="c-12 row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <LoadingButton type="submit" loading={busy} loadingText="Salvando">Cadastrar</LoadingButton>
        </div>
      </form>
    </Modal>
  );
}

export function ProductModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { user } = useApp();
  const toast = useToast();
  const [p, setP] = useState<any>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState(0);
  const [edit, setEdit] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setErr(""); api.get(`/api/ci/products/${id}`).then(setP).catch((e: any) => setErr(e.message)); }, [id]);
  useEffect(load, [load]);
  const validate = async (status: string) => {
    try { await api.post(`/api/ci/products/${id}/validation`, { status }); toast(status === "validado" ? "Produto validado" : "Status de validação atualizado"); load(); }
    catch (e: any) { toast(e.message, "error"); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const body: any = { version: p.version };
      for (const k of ["category", "registration_status", "notes", "indication", "therapeutic_class"]) body[k] = edit[k] === "" ? null : edit[k];
      await api.patch(`/api/ci/products/${id}`, body);
      toast("Alterações salvas. O produto volta para validação.");
      setEdit(null); load();
    } catch (e: any) {
      toast(e.message, "error", e.status === 409 ? { action: { label: "Recarregar", onClick: () => { setEdit(null); load(); } } } : undefined);
    } finally { setBusy(false); }
  };
  return (
    <Modal title={p ? p.brand_name : "Produto"} size="lg" onClose={onClose}>
      {err ? <ErrorState text={err} onRetry={load} /> : !p ? <Loading rows={4} /> : (
        <div className="stack">
          <div className="row" style={{ gap: 6 }}>
            <RegBadge s={p.registration_status} /><SourceBadge code={p.source_code} name={p.source} /><ValidationBadge status={p.validation_status} />
            {p.is_libbs && <span className="badge dark">Libbs</span>}
            <span className="spacer" />
            {user?.role === "admin" && p.validation_status !== "validado" && <button type="button" className="btn primary sm" onClick={() => validate("validado")}><Icon name="check" size={15} /> Validar</button>}
            {user?.role === "admin" && p.validation_status !== "rejeitado" && <button type="button" className="btn ghost sm" onClick={() => validate("rejeitado")}>Rejeitar</button>}
            {!edit && <button type="button" className="btn ghost sm" onClick={() => setEdit({ category: p.category || "", registration_status: p.registration_status, notes: p.notes || "", indication: p.indication || "", therapeutic_class: p.therapeutic_class || "" })}><Icon name="edit" size={15} /> Editar</button>}
          </div>
          {p.source_code === "DEMO" && <div className="notice small">Registro fictício de demonstração.</div>}
          <div className="tabs" role="tablist">
            {["Dados", `Apresentações (${p.presentations.length})`, `Eventos (${p.events.length})`, "Mercado", "Histórico"].map((t, i) =>
              <button type="button" role="tab" key={t} aria-selected={tab === i} className={`tab ${tab === i ? "on" : ""}`} onClick={() => setTab(i)}>{t}</button>)}
          </div>
          {tab === 0 && (edit ? (
            <div className="form-grid">
              <Field label="Categoria" className="c-4"><Select value={edit.category} onChange={(v) => setEdit({ ...edit, category: v })} options={CATEGORIES} placeholder="Não definida" ariaLabel="Categoria" /></Field>
              <Field label="Situação" className="c-4"><Select value={edit.registration_status} onChange={(v) => setEdit({ ...edit, registration_status: v })} options={REG_STATUS} allowEmpty={false} ariaLabel="Situação" /></Field>
              <Field label="Classe terapêutica" className="c-4"><input type="text" maxLength={200} value={edit.therapeutic_class} onChange={(e) => setEdit({ ...edit, therapeutic_class: e.target.value })} /></Field>
              <Field label="Indicação" className="c-12"><textarea rows={2} maxLength={2000} value={edit.indication} onChange={(e) => setEdit({ ...edit, indication: e.target.value })} /></Field>
              <Field label="Observações" className="c-12"><textarea rows={3} maxLength={4000} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
              <div className="c-12 row" style={{ justifyContent: "flex-end" }}>
                <button type="button" className="btn ghost" disabled={busy} onClick={() => setEdit(null)}>Cancelar</button>
                <LoadingButton loading={busy} loadingText="Salvando" onClick={save}>Salvar</LoadingButton>
              </div>
            </div>
          ) : (
            <dl className="kv">
              {[["Princípio ativo", p.substance], ["Empresa", p.company], ["Especialidade", p.specialty], ["Categoria", p.category], ["Classe terapêutica", p.therapeutic_class],
                ["Registro", p.registration_number], ["Data do registro", fmtDate(p.registration_date)], ["Vencimento", fmtDate(p.expiry_date)], ["Indicação", p.indication],
                ["Observações", p.notes], ["Fonte", p.source], ["Lote de importação", p.batch_id ? `#${p.batch_id}` : null], ["Coletado em", fmtDate(p.collected_at)],
                ["Atualizado em", fmtDateTime(p.updated_at)], ["Validado em", fmtDateTime(p.validated_at)], ["Versão", String(p.version)]].map(([k, v]) =>
                <Fragment key={k}><dt>{k}</dt><dd>{v || <span className="muted">Sem informação</span>}</dd></Fragment>)}
            </dl>
          ))}
          {tab === 1 && (p.presentations.length === 0 ? <Empty title="Sem apresentações" text="Importe a lista CMED para trazer apresentações e preços." /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Apresentação</th><th>Forma</th><th>Concentração</th><th>Emb.</th><th>Último PF</th><th>Último PMC</th><th>Validação</th></tr></thead>
              <tbody>{p.presentations.map((x: any) => {
                const pf = Object.entries(x.prices).find(([k]) => k.startsWith("PF")) as any;
                const pmc = Object.entries(x.prices).find(([k]) => k.startsWith("PMC")) as any;
                return (
                  <tr key={x.id}><td className="small"><strong>{x.description}</strong>{x.ean && <div className="muted">EAN {x.ean}</div>}</td><td>{x.form || "—"}</td><td>{x.strength || "—"}</td><td className="ix-mono">{x.pack_size || "—"}</td>
                    <td className="ix-mono small">{pf ? <>R$ {pf[1].valor.toFixed(2)}<div className="muted">{pf[0]} · {fmtDate(pf[1].data)}</div></> : "—"}</td>
                    <td className="ix-mono small">{pmc ? <>R$ {pmc[1].valor.toFixed(2)}<div className="muted">{pmc[0]} · {fmtDate(pmc[1].data)}</div></> : "—"}</td>
                    <td><ValidationBadge status={x.validation_status} /></td></tr>
                );
              })}</tbody>
            </table></div>
          ))}
          {tab === 2 && (p.events.length === 0 ? <Empty title="Sem eventos" text="Mudanças de registro detectadas pelas automações aparecem aqui." /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Data</th><th>Tipo</th><th>Evento</th><th>Fonte</th></tr></thead>
              <tbody>{p.events.map((e: any) => <tr key={e.id}><td className="ix-mono">{fmtDate(e.event_date || e.detected_at)}</td><td>{EVENT_LABEL[e.kind] || e.kind}</td><td className="small">{e.title}</td><td className="small">{e.source}</td></tr>)}</tbody>
            </table></div>
          ))}
          {tab === 3 && (p.market.length === 0 ? <Empty title="Sem dados de mercado" text="Dados de unidades e valor entram por arquivo autorizado (ex.: extração IQVIA) na Central de Dados." /> : (
            <div className="ix-panel"><h3><Icon name="chart" size={18} /> Unidades por mês</h3><Line data={p.market.map((m: any) => ({ label: m.period, value: m.units || 0 }))} />
              <span className="small muted">Fonte: {Array.from(new Set(p.market.map((m: any) => m.source))).join(", ")}</span></div>
          ))}
          {tab === 4 && (p.history.length === 0 ? <Empty title="Sem alterações manuais" text="Edições feitas por pessoas ficam registradas aqui." /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Quando</th><th>Quem</th><th>O que</th><th>Antes</th><th>Depois</th></tr></thead>
              <tbody>{p.history.map((h: any, i: number) => <tr key={i}><td className="ix-mono small">{fmtDateTime(h.at)}</td><td>{h.user_name}</td><td>{h.action}{h.field ? ` · ${h.field}` : ""}</td><td className="small muted">{h.old_value}</td><td className="small">{h.new_value}</td></tr>)}</tbody>
            </table></div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/* ---------------------------------------------------------------- comparar */
function Compare({ onOpen }: { onOpen: (id: number) => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<any[]>([]);
  const [picked, setPicked] = useState<any[]>([]);
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => api.get(`/api/ci/products${qs({ q: q.trim(), size: 10 })}`).then((r: any) => setFound(r.items)).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (picked.length < 2) { setRows(null); return; }
    api.get(`/api/ci/compare${qs({ ids: picked.map((p) => p.id).join(",") })}`).then(setRows).catch((e: any) => toast(e.message, "error"));
  }, [picked, toast]);
  const FIELDS: [string, (x: any) => any][] = [
    ["Princípio ativo", (x) => x.substance], ["Empresa", (x) => x.company], ["Especialidade", (x) => x.specialty], ["Categoria", (x) => x.category],
    ["Indicação", (x) => x.indication], ["Classe terapêutica", (x) => x.therapeutic_class], ["Formas farmacêuticas", (x) => x.forms?.join(", ")],
    ["Concentrações", (x) => x.strengths?.join(", ")], ["Apresentações", (x) => x.n_presentations], ["Situação regulatória", (x) => <RegBadge s={x.registration_status} />],
    ["Registro", (x) => x.registration_number], ["Menor PMC por unidade (cálculo)", (x) => (x.pmc_unit_min != null ? `R$ ${x.pmc_unit_min.toFixed(2)}` : "Sem preço")],
    ["Unidades últimos 12 meses", (x) => (x.units_12m != null ? Math.round(x.units_12m).toLocaleString("pt-BR") : "Sem dado de mercado")],
    ["Fonte", (x) => <SourceBadge code={x.source_code} name={x.source} />], ["Validação", (x) => <ValidationBadge status={x.validation_status} />],
  ];
  return (
    <div className="stack">
      <div className="ix-filters">
        <div className="ix-picker">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Adicionar produto (até 5)" disabled={picked.length >= 5} maxLength={100} aria-label="Adicionar produto" />
          {found.length > 0 && (
            <div className="ix-picker-list" role="listbox">
              {found.filter((x) => !picked.some((p) => p.id === x.id)).map((x) => (
                <button type="button" key={x.id} onClick={() => { setPicked([...picked, x]); setQ(""); setFound([]); }}>
                  <strong>{x.brand_name}</strong> <span className="muted small">{x.substance} · {x.company}</span></button>))}
            </div>
          )}
        </div>
        {picked.map((p) => <span key={p.id} className="ix-chip-x">{p.brand_name}<button type="button" aria-label={`Remover ${p.brand_name}`} onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}><Icon name="x" size={14} /></button></span>)}
      </div>
      {picked.length < 2 ? <Empty title="Escolha pelo menos dois produtos" text="Compare princípio ativo, indicação, forma, concentração, empresa, situação regulatória, preço e mercado." /> : !rows ? <Loading rows={4} /> : (
        <div className="table-wrap"><table>
          <thead><tr><th></th>{rows.map((r) => <th key={r.id}><button type="button" className="btn link" onClick={() => onOpen(r.id)}>{r.brand_name}</button></th>)}</tr></thead>
          <tbody>{FIELDS.map(([label, fn]) => <tr key={label}><td style={{ fontWeight: 700, color: "var(--ink)" }}>{label}</td>{rows.map((r) => <td key={r.id} className="small">{fn(r) ?? <span className="muted">—</span>}</td>)}</tr>)}</tbody>
        </table></div>
      )}
      {rows && <DemoNotice count={rows.filter((r) => r.source_code === "DEMO").length} total={rows.length} />}
    </div>
  );
}

/* ---------------------------------------------------------------- painéis */
function Dashboards({ onOpen }: { onOpen: (id: number) => void }) {
  const { meta } = useApp();
  const [sp, setSp] = useState("");
  const [src, setSrc] = useState("");
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { setErr(""); setD(null); api.get(`/api/ci/dashboards${qs({ specialty: sp, source: src })}`).then(setD).catch((e: any) => setErr(e.message)); }, [sp, src]);
  useEffect(load, [load]);
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="ix-filters">
        <div className="seg"><button type="button" className={!sp ? "on" : ""} onClick={() => setSp("")}>Todas</button>
          {(meta?.specialties || []).map((s: any) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => setSp(s.code)}>{s.name}</button>)}</div>
        <Select value={src} onChange={setSrc} options={[{ value: "ANVISA_MED", label: "Anvisa" }, { value: "CMED", label: "CMED" }, { value: "PLANILHA", label: "Planilhas" }, { value: "MANUAL", label: "Manual" }, { value: "DEMO", label: "Fictícios (demo)" }]} placeholder="Todas as fontes" ariaLabel="Fonte" style={{ width: 190 }} />
      </div>
      {err ? <ErrorState text={err} onRetry={load} /> : !d ? <Loading rows={4} /> : d.vazio ? <Empty title="Sem dados para os painéis" text={d.mensagem} action={<Link to="/central-de-dados?aba=importar" className="btn ghost">Importar dados</Link>} /> : (
        <>
          <DemoNotice count={d.demo} total={d.total} />
          <div className="ix-kpis">
            <div className="ix-kpi dark"><strong>{d.total}</strong><span>produtos no recorte</span></div>
            <div className="ix-kpi"><strong>{d.por_empresa.length}</strong><span>empresas (top 12 no gráfico)</span></div>
            <div className="ix-kpi"><strong>{d.por_situacao.find((x: any) => x.label === "Válido")?.value || 0}</strong><span>registros válidos</span></div>
            <div className="ix-kpi"><strong>{d.movimentos.length}</strong><span>movimentações em 180 dias</span></div>
          </div>
          <div className="ix-grid-2">
            <div className="ix-panel"><h3>Produtos por especialidade</h3><BarList data={d.por_especialidade} /></div>
            <div className="ix-panel"><h3>Concorrentes por mercado</h3><span className="small muted">Empresas com registro válido por princípio ativo (cálculo)</span><BarList data={d.concorrentes_por_mercado} color="var(--brand-strong)" /></div>
            <div className="ix-panel"><h3>Distribuição por laboratório</h3><BarList data={d.por_empresa} /></div>
            <div className="ix-panel"><h3>Evolução de registros</h3><span className="small muted">Produtos por ano de registro</span><Columns data={d.registros_por_ano} /></div>
            <div className="ix-panel"><h3>Categorias</h3><BarList data={d.por_categoria} color="var(--brand-strong)" /></div>
            <div className="ix-panel"><h3>Movimentações por mês</h3><Columns data={d.eventos_por_mes} color="var(--warn)" /></div>
          </div>
          <div className="ix-grid-2">
            <div className="ix-panel">
              <h3><Icon name="activity" size={18} /> Histórico de movimentações (mercado)</h3>
              {d.movimentos.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Nenhuma movimentação nos últimos 180 dias.</p> : (
                <div className="table-wrap"><table>
                  <thead><tr><th>Data</th><th>Tipo</th><th>Evento</th></tr></thead>
                  <tbody>{d.movimentos.slice(0, 20).map((m: any, i: number) => (
                    <tr key={i} className="click" onClick={() => onOpen(m.produto_id)}><td className="ix-mono small">{fmtDate(m.data)}</td><td className="small">{EVENT_LABEL[m.tipo] || m.tipo}</td><td className="small">{m.titulo} {m.fonte === "DEMO" && <span className="badge red">Fictício</span>}</td></tr>))}</tbody>
                </table></div>
              )}
            </div>
            <div className="ix-panel">
              <h3><Icon name="board" size={18} /> Movimentos ligados aos ativos do pipeline</h3>
              {d.movimentos_ativos.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Nenhum evento registrado na aba Competitivo dos ativos nos últimos 180 dias.</p> : (
                <div className="table-wrap"><table>
                  <thead><tr><th>Data</th><th>Movimento</th></tr></thead>
                  <tbody>{d.movimentos_ativos.map((m: any, i: number) => <tr key={i}><td className="ix-mono small">{fmtDate(m.data)}</td><td className="small"><Link to={`/ativos/${m.ativo_id}`}>{m.titulo}</Link></td></tr>)}</tbody>
                </table></div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
