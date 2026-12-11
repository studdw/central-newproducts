import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, qs } from "../api";
import { useApp } from "../context";
import { fmtDate, fmtDateTime } from "../format";
import { BarList, Line } from "../components/Charts";
import { DemoNotice, NatureBadge, SourceBadge, ValidationBadge } from "../components/DataBadges";
import Icon from "../components/Icon";
import Select from "../components/Select";
import SubstancePicker, { Picked } from "../components/SubstancePicker";
import { Confirm, Empty, ErrorState, Field, Loading, LoadingButton, Modal, useToast } from "../components/ui";
import { RegBadge } from "./Competitive";
import "../intel.css";

const money = (v?: number | null, d = 2) => (v == null ? "—" : `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d })}`);

export default function Market() {
  const [params, setParams] = useSearchParams();
  const tab = ["concorrencia", "precos", "oportunidades"].includes(params.get("aba") || "") ? params.get("aba")! : "concorrencia";
  const [sub, setSub] = useState<Picked | null>(null);
  const go = (k: string) => { const p = new URLSearchParams(params); p.set("aba", k); setParams(p, { replace: true }); };
  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Análises de Mercado</h1>
            <p className="lead" style={{ margin: 0 }}>Estudos preliminares de concorrência, preços e oportunidades. O sistema apoia a decisão; não gera recomendação de investimento.</p>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 22 }}>
          <div className="tabs" role="tablist">
            {[["concorrencia", "Concorrência"], ["precos", "Estudo de preços"], ["oportunidades", "Oportunidades"]].map(([k, t]) =>
              <button type="button" role="tab" key={k} aria-selected={tab === k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => go(k)}>{t}</button>)}
          </div>
          {tab !== "oportunidades" && <div className="row"><span className="ix-tag">Princípio ativo</span><SubstancePicker value={sub} onChange={setSub} /></div>}
          <div key={tab} className="page">
            {tab === "concorrencia" && (sub ? <CompetitionView sub={sub} /> : <Empty title="Escolha um princípio ativo" text="Veja concorrentes, laboratórios, apresentações, preços, histórico e eventos regulatórios." />)}
            {tab === "precos" && (sub ? <PriceStudy sub={sub} /> : <Empty title="Escolha um princípio ativo" text="Compare preços entre apresentações equivalentes, veja a evolução e simule cenários." />)}
            {tab === "oportunidades" && <Opportunities />}
          </div>
        </div>
      </section>
    </>
  );
}

/* ---------------------------------------------------------------- concorrência */
function CompetitionView({ sub }: { sub: Picked }) {
  const nav = useNavigate();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { setErr(""); setD(null); api.get(`/api/market/competition/${sub.id}`).then(setD).catch((e: any) => setErr(e.message)); }, [sub.id]);
  useEffect(load, [load]);
  if (err) return <ErrorState text={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  if (d.vazio) return <Empty title={`Sem dados de ${d.substancia}`} text={d.mensagem} action={<Link to="/central-de-dados?aba=importar" className="btn ghost">Importar dados</Link>} />;
  const open = (id: number) => nav(`/inteligencia?produto=${id}`);
  return (
    <div className="stack" style={{ gap: 18 }}>
      <DemoNotice count={d.produtos_demo} total={d.resumo.produtos} />
      <div className="ix-kpis">
        <div className="ix-kpi dark"><strong>{d.resumo.produtos}</strong><span>produtos com {d.substancia}</span></div>
        <div className="ix-kpi"><strong>{d.resumo.empresas}</strong><span>laboratórios</span></div>
        <div className="ix-kpi"><strong>{d.resumo.validos}</strong><span>registros válidos</span></div>
        <div className="ix-kpi"><strong>{d.resumo.apresentacoes}</strong><span>apresentações</span></div>
        <div className={`ix-kpi ${d.resumo.com_preco ? "" : "alert"}`}><strong>{d.resumo.com_preco}</strong><span>com preço observado</span></div>
      </div>
      <div className="ix-grid-2">
        <div className="ix-panel"><h3>Laboratórios envolvidos</h3>
          <div className="table-wrap"><table><thead><tr><th>Laboratório</th><th>Produtos</th><th>Válidos</th><th>Categorias</th></tr></thead>
            <tbody>{d.empresas.map((e: any) => <tr key={e.empresa}><td><strong style={{ color: "var(--ink)" }}>{e.empresa}</strong></td><td className="ix-mono">{e.produtos}</td><td className="ix-mono">{e.registros_validos}</td><td className="small">{e.categorias.join(", ")}</td></tr>)}</tbody></table></div></div>
        <div className="ix-panel"><h3>Unidades vendidas por mês (todas as marcas)</h3>
          {d.mercado_unidades.length ? <Line data={d.mercado_unidades} /> : <p className="small muted" style={{ margin: 0 }}>Sem dados de mercado. Eles entram por arquivo autorizado (ex.: extração IQVIA).</p>}</div>
      </div>
      <div className="ix-panel"><h3>Concorrentes cadastrados</h3>
        <div className="table-wrap"><table><thead><tr><th>Produto</th><th>Empresa</th><th>Categoria</th><th>Situação</th><th>Registro</th><th>Desde</th><th>Fonte</th><th>Validação</th></tr></thead>
          <tbody>{d.produtos.map((p: any) => (
            <tr key={p.id} className="click" onClick={() => open(p.id)}><td><strong style={{ color: "var(--ink)" }}>{p.produto}</strong></td><td>{p.empresa}</td><td>{p.categoria || "—"}</td><td><RegBadge s={p.situacao} /></td>
              <td className="ix-mono small">{p.registro || "—"}</td><td className="ix-mono small">{fmtDate(p.data_registro)}</td><td><SourceBadge code={p.fonte} /></td><td><ValidationBadge status={p.validacao} /></td></tr>))}</tbody></table></div></div>
      <div className="ix-panel"><h3>Apresentações e último PMC observado</h3>
        <div className="table-wrap"><table><thead><tr><th>Produto</th><th>Apresentação</th><th>Forma</th><th>Concentração</th><th>Emb.</th><th>PMC</th><th>Por unidade</th><th>Data</th></tr></thead>
          <tbody>{d.apresentacoes.map((a: any, i: number) => (
            <tr key={i}><td className="small"><strong>{a.produto}</strong><div className="muted">{a.empresa}</div></td><td className="small">{a.apresentacao}</td><td>{a.forma || "—"}</td><td>{a.concentracao || "—"}</td>
              <td className="ix-mono">{a.embalagem || "—"}</td><td className="ix-mono">{money(a.pmc)}</td><td className="ix-mono">{money(a.pmc_unidade)}</td><td className="ix-mono small">{a.pmc_data ? fmtDate(a.pmc_data) : "—"}</td></tr>))}</tbody></table></div></div>
      <div className="ix-panel"><h3><Icon name="activity" size={18} /> Informações regulatórias recentes</h3>
        {d.eventos.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Nenhum evento regulatório registrado.</p> : (
          <div className="table-wrap"><table><thead><tr><th>Data</th><th>Evento</th></tr></thead>
            <tbody>{d.eventos.map((e: any, i: number) => <tr key={i}><td className="ix-mono small">{fmtDate(e.data)}</td><td className="small">{e.titulo}</td></tr>)}</tbody></table></div>)}</div>
    </div>
  );
}

/* ---------------------------------------------------------------- estudo de preços */
function PriceStudy({ sub }: { sub: Picked }) {
  const toast = useToast();
  const [f, setF] = useState({ form: "", strength: "", price_type: "PMC", tax_rate: "" });
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [sc, setSc] = useState({ name: "", unit_value: "", nature: "estimativa", rationale: "" });
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<any>(null);
  const load = useCallback(() => {
    setErr("");
    api.get(`/api/market/prices${qs({ substance_id: sub.id, form: f.form || undefined, strength: f.strength || undefined, price_type: f.price_type, tax_rate: f.tax_rate || undefined })}`)
      .then(setD).catch((e: any) => setErr(e.message));
  }, [sub.id, f]);
  useEffect(load, [load]);
  const addScenario = async () => {
    const v = Number(sc.unit_value.replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) { toast("Informe um valor por unidade maior que zero.", "error"); return; }
    setBusy(true);
    try {
      await api.post("/api/market/scenarios", { name: sc.name, substance_id: sub.id, pharmaceutical_form: f.form || null, price_type: f.price_type, unit_value: v, nature: sc.nature, rationale: sc.rationale || null });
      toast("Cenário registrado como " + (sc.nature === "estimativa" ? "estimativa" : "hipótese"));
      setSc({ name: "", unit_value: "", nature: "estimativa", rationale: "" }); load();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const remove = async (c: any) => { try { await api.del(`/api/market/scenarios/${c.id}`); toast("Cenário excluído"); load(); } catch (e: any) { toast(e.message, "error"); } };
  if (err) return <ErrorState text={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const st = d.estatisticas;
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="ix-filters">
        <Select value={f.form} onChange={(v) => setF({ ...f, form: v, strength: "" })} options={d.formas} placeholder="Todas as formas" ariaLabel="Forma" style={{ width: 230 }} />
        <Select value={f.strength} onChange={(v) => setF({ ...f, strength: v })} options={d.concentracoes || []} placeholder="Todas as concentrações" ariaLabel="Concentração" style={{ width: 200 }} />
        <Select value={f.price_type} onChange={(v) => setF({ ...f, price_type: v, tax_rate: "" })} options={["PMC", "PF", "PMVG", "Praticado", "Compra pública"]} allowEmpty={false} ariaLabel="Tipo de preço" style={{ width: 160 }} />
        <Select value={f.tax_rate || d.aliquota || ""} onChange={(v) => setF({ ...f, tax_rate: v })} options={(d.aliquotas || []).map((a: string) => ({ value: a, label: a ? `ICMS ${a}` : "Sem alíquota" }))} allowEmpty={false} ariaLabel="Alíquota" style={{ width: 150 }} />
      </div>
      <p className="small muted" style={{ margin: 0 }}>Compare apresentações equivalentes filtrando a mesma forma e concentração. Os preços abaixo são observados; cenários ficam separados e marcados como estimativa ou hipótese.</p>
      {d.vazio ? <Empty title="Sem preços observados" text={d.mensagem} /> : (
        <>
          <DemoNotice count={d.observacoes_demo} total={d.tabela.length} />
          {st && (
            <div className="ix-panel">
              <h3><NatureBadge nature="calculo" /> Preço por unidade ({d.tipo}{d.aliquota ? ` ${d.aliquota}` : ""})</h3>
              <div className="ix-kpis">
                <div className="ix-kpi dark"><strong>{money(st.mediana)}</strong><span>mediana</span></div>
                <div className="ix-kpi"><strong>{money(st.media)}</strong><span>média</span></div>
                <div className="ix-kpi"><strong>{money(st.minimo)}</strong><span>mínimo</span></div>
                <div className="ix-kpi"><strong>{money(st.maximo)}</strong><span>máximo</span></div>
                <div className="ix-kpi"><strong>{money(st.q1)} a {money(st.q3)}</strong><span>faixa central (Q1 a Q3)</span></div>
                <div className={`ix-kpi ${st.discrepantes ? "alert" : ""}`}><strong>{st.discrepantes}</strong><span>valores discrepantes</span></div>
              </div>
              <span className="small muted">{st.n} apresentação(ões). {st.base} Discrepante: fora de Q1 − 1,5×IQR ou Q3 + 1,5×IQR.</span>
            </div>
          )}
          <div className="ix-panel"><h3>Evolução da mediana por unidade</h3><Line data={d.historico_mediana_unidade} prefix="R$ " /></div>
          <div className="ix-panel"><h3>Apresentações (preço mais recente)</h3>
            <div className="table-wrap"><table><thead><tr><th>Produto</th><th>Apresentação</th><th>Emb.</th><th>Preço</th><th>Por unidade</th><th>Por mg</th><th>Variação</th><th>Data</th><th>Fonte</th></tr></thead>
              <tbody>{d.tabela.map((t: any) => (
                <tr key={t.presentation_id}><td className="small"><strong>{t.produto}</strong><div className="muted">{t.empresa} · {t.categoria || "—"}</div></td>
                  <td className="small">{t.apresentacao}</td><td className="ix-mono">{t.embalagem || "—"}</td><td className="ix-mono">{money(t.valor)}</td>
                  <td className="ix-mono">{money(t.valor_unidade)} {t.discrepante && <span className="badge red">Discrepante</span>}</td>
                  <td className="ix-mono small">{t.valor_mg != null ? money(t.valor_mg, 4) : "—"}</td>
                  <td className="ix-mono small">{t.variacao_pct != null ? `${t.variacao_pct > 0 ? "+" : ""}${t.variacao_pct.toLocaleString("pt-BR")}%` : "—"}<div className="muted">desde {fmtDate(t.desde)}</div></td>
                  <td className="ix-mono small">{fmtDate(t.data)}</td><td><SourceBadge code={t.fonte} /></td></tr>))}</tbody></table></div></div>
        </>
      )}
      <div className="split-5-7">
        <div className="card stack">
          <h3 className="h3">Novo cenário de preço</h3>
          <Field label="Nome"><input type="text" maxLength={160} value={sc.name} onChange={(e) => setSc({ ...sc, name: e.target.value })} placeholder="Ex.: Lançamento 10% abaixo do referência" /></Field>
          <div className="form-grid">
            <Field label={`Valor por unidade (${f.price_type})`} className="c-6"><input type="text" inputMode="decimal" value={sc.unit_value} onChange={(e) => setSc({ ...sc, unit_value: e.target.value })} placeholder="0,00" /></Field>
            <Field label="Natureza" className="c-6"><Select value={sc.nature} onChange={(v) => setSc({ ...sc, nature: v })} allowEmpty={false} ariaLabel="Natureza" options={[{ value: "estimativa", label: "Estimativa" }, { value: "hipotese", label: "Hipótese" }]} /></Field>
          </div>
          <Field label="Justificativa"><textarea rows={2} maxLength={2000} value={sc.rationale} onChange={(e) => setSc({ ...sc, rationale: e.target.value })} /></Field>
          <LoadingButton loading={busy} disabled={sc.name.trim().length < 2 || !sc.unit_value} onClick={addScenario}>Salvar cenário</LoadingButton>
        </div>
        <div className="stack">
          <h3 className="h3">Cenários comparados com a mediana observada</h3>
          {d.cenarios.length === 0 ? <Empty title="Nenhum cenário" text="Cenários nunca se misturam com preços observados." /> : (
            <div className="table-wrap"><table><thead><tr><th>Cenário</th><th>Natureza</th><th>Por unidade</th><th>vs. mediana</th><th></th></tr></thead>
              <tbody>{d.cenarios.map((c: any) => (
                <tr key={c.id}><td><strong style={{ color: "var(--ink)" }}>{c.nome}</strong><div className="small muted">{c.forma || "Todas as formas"}{c.justificativa ? ` · ${c.justificativa}` : ""}</div></td>
                  <td><NatureBadge nature={c.natureza} /></td><td className="ix-mono">{money(c.valor_unidade)}</td>
                  <td className="ix-mono">{c.vs_mediana_pct != null ? `${c.vs_mediana_pct > 0 ? "+" : ""}${c.vs_mediana_pct.toLocaleString("pt-BR")}%` : "—"}</td>
                  <td><button type="button" className="icon-btn" aria-label="Excluir cenário" onClick={() => setDel(c)}><Icon name="trash" size={16} /></button></td></tr>))}</tbody></table></div>
          )}
        </div>
      </div>
      {del && <Confirm danger title="Excluir cenário" text={`Excluir "${del.nome}"?`} confirmLabel="Excluir" onYes={() => remove(del)} onClose={() => setDel(null)} />}
    </div>
  );
}

/* ---------------------------------------------------------------- oportunidades */
function Opportunities() {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<number[]>([]);
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const [cmp, setCmp] = useState<any>(null);
  const load = useCallback(() => { setErr(""); api.get("/api/market/opportunities").then(setD).catch((e: any) => setErr(e.message)); }, []);
  useEffect(load, [load]);
  const compare = async () => { try { setCmp(await api.get(`/api/market/opportunities/compare${qs({ ids: sel.join(",") })}`)); } catch (e: any) { toast(e.message, "error"); } };
  if (err) return <ErrorState text={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  return (
    <div className="stack">
      <div className="row">
        <p className="small muted" style={{ margin: 0, flex: 1 }}>Registre e compare potenciais assets. A pontuação usa as notas e pesos dados pela equipe e serve para organizar a discussão; não é recomendação de investimento.</p>
        <button type="button" className="btn ghost" disabled={sel.length < 2} onClick={compare}><Icon name="compare" size={18} /> Comparar ({sel.length})</button>
        <button type="button" className="btn primary" onClick={() => setEdit("new")}><Icon name="plus" size={18} /> Nova avaliação</button>
      </div>
      {d.itens.length === 0 ? <Empty title="Nenhuma avaliação" text="Comece registrando um asset e as premissas da equipe." /> : (
        <div className="table-wrap"><table>
          <thead><tr><th></th><th>Oportunidade</th><th>Substância</th><th>Especialidade</th><th>Pontuação de apoio</th><th>Status</th><th>Atualizado</th></tr></thead>
          <tbody>{d.itens.map((o: any) => (
            <tr key={o.id} className="click" onClick={() => setEdit(o.id)}>
              <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Selecionar ${o.title}`} checked={sel.includes(o.id)} onChange={(e) => setSel(e.target.checked ? [...sel, o.id].slice(-6) : sel.filter((x) => x !== o.id))} /></td>
              <td><strong style={{ color: "var(--ink)" }}>{o.title}</strong>{o.is_demo && <> <span className="badge red">Fictício</span></>}{o.asset && <div className="small muted">Ativo: {o.asset}</div>}</td>
              <td>{o.substance || "—"}</td><td>{o.specialty || "—"}</td>
              <td>{o.score != null ? <span className="ix-score"><span className="bar"><span style={{ width: `${(o.score / 5) * 100}%` }} /></span><strong>{o.score.toLocaleString("pt-BR")}</strong></span> : <span className="muted">Sem notas</span>}</td>
              <td><span className="badge gray">{o.status}</span></td><td className="small">{fmtDateTime(o.updated_at)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {edit !== null && <OppEditor id={edit} criteria={d.criterios} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {cmp && (
        <Modal title="Comparar oportunidades" size="lg" onClose={() => setCmp(null)}>
          <div className="stack">
            <div className="notice small">{cmp.aviso}</div>
            <div className="table-wrap"><table>
              <thead><tr><th></th>{cmp.itens.map((o: any) => <th key={o.id}>{o.title}</th>)}</tr></thead>
              <tbody>
                <tr><td style={{ fontWeight: 700 }}>Pontuação de apoio</td>{cmp.itens.map((o: any) => <td key={o.id} className="ix-mono">{o.score ?? "—"}</td>)}</tr>
                {Object.entries(cmp.criterios).map(([k, label]) => <tr key={k}><td style={{ fontWeight: 700 }}>{label as string}</td>{cmp.itens.map((o: any) => <td key={o.id} className="ix-mono">{o.scores[k] ?? "—"}{o.weights[k] != null && o.weights[k] !== 1 ? <span className="muted small"> ×{o.weights[k]}</span> : null}</td>)}</tr>)}
                {[["Mercado-alvo", "target_market"], ["Concorrência", "competition"], ["Regulatório", "regulatory"], ["Preços", "prices"], ["Riscos", "risks"]].map(([l, k]) =>
                  <tr key={k}><td style={{ fontWeight: 700 }}>{l}</td>{cmp.itens.map((o: any) => <td key={o.id} className="small">{o[k] || "—"}</td>)}</tr>)}
                <tr><td style={{ fontWeight: 700 }}>Dados na aplicação (fatos)</td>{cmp.itens.map((o: any) => <td key={o.id} className="small">{o.dados.produtos} produtos · {o.dados.apresentacoes_com_preco} com preço · {o.dados.meses_mercado} meses de mercado</td>)}</tr>
                <tr><td style={{ fontWeight: 700 }}>Faltando</td>{cmp.itens.map((o: any) => <td key={o.id} className="small">{o.dados.faltando.join(" ") || "Nada"}</td>)}</tr>
              </tbody>
            </table></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function OppEditor({ id, criteria, onClose, onSaved }: { id: number | "new"; criteria: Record<string, string>; onClose: () => void; onSaved: () => void }) {
  const { meta } = useApp();
  const toast = useToast();
  const [o, setO] = useState<any>(id === "new" ? { title: "", status: "Em análise", scores: {}, weights: {}, assumptions: [], target_market: "", competition: "", regulatory: "", data_availability: "", prices: "", risks: "" } : null);
  const [sub, setSub] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  useEffect(() => {
    if (id === "new") return;
    api.get(`/api/market/opportunities/${id}`).then((r: any) => { setO(r); if (r.substance_id) setSub({ id: r.substance_id, name: r.substance }); }).catch((e: any) => { toast(e.message, "error"); onClose(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!o) return <Modal title="Oportunidade" onClose={onClose}><Loading rows={4} /></Modal>;
  const set = (k: string, v: any) => setO({ ...o, [k]: v });
  const save = async () => {
    setBusy(true);
    try {
      const body = { version: o.version, title: o.title, substance_id: sub?.id ?? null, specialty_id: o.specialty_id || null, asset_id: o.asset_id || null, status: o.status,
        target_market: o.target_market || null, competition: o.competition || null, regulatory: o.regulatory || null, data_availability: o.data_availability || null,
        prices: o.prices || null, risks: o.risks || null, assumptions: (o.assumptions || []).filter((a: any) => a.texto?.trim().length >= 2), scores: o.scores, weights: o.weights };
      if (id === "new") await api.post("/api/market/opportunities", body); else await api.put(`/api/market/opportunities/${id}`, body);
      toast("Avaliação salva"); onSaved();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const remove = async () => { try { await api.del(`/api/market/opportunities/${id}`); toast("Avaliação excluída"); onSaved(); } catch (e: any) { toast(e.message, "error"); } };
  const assume = (i: number, k: string, v: string) => set("assumptions", o.assumptions.map((a: any, j: number) => (j === i ? { ...a, [k]: v } : a)));
  return (
    <Modal title={id === "new" ? "Nova avaliação de oportunidade" : o.title} size="lg" onClose={() => !busy && onClose()}>
      <div className="stack">
        {o.is_demo && <div className="notice small">Avaliação fictícia de demonstração.</div>}
        <div className="form-grid">
          <Field label="Título *" className="c-8"><input type="text" maxLength={200} value={o.title} onChange={(e) => set("title", e.target.value)} /></Field>
          <Field label="Status" className="c-4"><Select value={o.status} onChange={(v) => set("status", v)} allowEmpty={false} ariaLabel="Status" options={["Em análise", "Em comitê", "Arquivada"]} /></Field>
          <Field label="Princípio ativo" className="c-6"><SubstancePicker value={sub} onChange={setSub} /></Field>
          <Field label="Especialidade" className="c-6"><Select value={o.specialty_id ? String(o.specialty_id) : ""} onChange={(v) => set("specialty_id", v ? Number(v) : null)} options={(meta?.specialties || []).map((s: any) => ({ value: String(s.id), label: s.name }))} placeholder="Não definida" ariaLabel="Especialidade" /></Field>
          {[["target_market", "Mercado-alvo"], ["competition", "Concorrência"], ["regulatory", "Situação regulatória"], ["data_availability", "Disponibilidade de dados"], ["prices", "Preços"], ["risks", "Riscos"]].map(([k, l]) =>
            <Field key={k} label={l} className="c-6"><textarea rows={2} maxLength={4000} value={o[k] || ""} onChange={(e) => set(k, e.target.value)} /></Field>)}
        </div>
        <div className="ix-panel">
          <h3>Critérios (1 a 5) e pesos</h3>
          {Object.entries(criteria).map(([k, label]) => (
            <div key={k} className="ix-crit">
              <span>{label}</span>
              <input type="range" min={1} max={5} step={1} value={o.scores[k] ?? 3} aria-label={`Nota ${label}`} onChange={(e) => set("scores", { ...o.scores, [k]: Number(e.target.value) })} />
              <strong className="ix-mono">{o.scores[k] ?? "—"}</strong>
              <input type="number" min={0} max={5} step={0.5} value={o.weights[k] ?? 1} aria-label={`Peso ${label}`} onChange={(e) => { const v = Math.min(5, Math.max(0, Number(e.target.value) || 0)); set("weights", { ...o.weights, [k]: v }); }} style={{ height: 36 }} />
            </div>
          ))}
          <span className="small muted">Critério sem nota não entra na conta. Peso 0 ignora o critério.</span>
        </div>
        <div className="ix-panel">
          <div className="row"><h3>Premissas comerciais</h3><span className="spacer" /><button type="button" className="btn ghost sm" onClick={() => set("assumptions", [...(o.assumptions || []), { texto: "", natureza: "hipotese", fonte: "" }])}><Icon name="plus" size={15} /> Premissa</button></div>
          {(o.assumptions || []).length === 0 && <span className="small muted">Classifique cada premissa como fato, cálculo, estimativa ou hipótese.</span>}
          {(o.assumptions || []).map((a: any, i: number) => (
            <div key={i} className="ix-assume">
              <input type="text" maxLength={300} value={a.texto} placeholder="Premissa" onChange={(e) => assume(i, "texto", e.target.value)} aria-label="Premissa" />
              <Select value={a.natureza} onChange={(v) => assume(i, "natureza", v)} allowEmpty={false} ariaLabel="Natureza" options={[{ value: "fato", label: "Fato" }, { value: "calculo", label: "Cálculo" }, { value: "estimativa", label: "Estimativa" }, { value: "hipotese", label: "Hipótese" }]} />
              <input type="text" maxLength={200} value={a.fonte || ""} placeholder="Fonte" onChange={(e) => assume(i, "fonte", e.target.value)} aria-label="Fonte" />
              <button type="button" className="icon-btn" aria-label="Remover premissa" onClick={() => set("assumptions", o.assumptions.filter((_: any, j: number) => j !== i))}><Icon name="x" size={16} /></button>
            </div>
          ))}
        </div>
        {o.dados && (
          <div className="ix-panel">
            <h3><NatureBadge nature="fato" /> O que a Central de Dados tem sobre esta substância</h3>
            <BarList data={[{ label: "Produtos concorrentes", value: o.dados.produtos }, { label: "Empresas", value: o.dados.empresas }, { label: "Apresentações com preço", value: o.dados.apresentacoes_com_preco },
              { label: "Meses de dados de mercado", value: o.dados.meses_mercado }, { label: "Eventos em 180 dias", value: o.dados.eventos_180d }]} />
            {o.dados.faltando.length > 0 && <div className="notice small">{o.dados.faltando.join(" ")}</div>}
          </div>
        )}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          {id !== "new" && <button type="button" className="btn danger" onClick={() => setDel(true)} disabled={busy}><Icon name="trash" size={16} /> Excluir</button>}
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <LoadingButton loading={busy} loadingText="Salvando" disabled={o.title.trim().length < 2} onClick={save}>Salvar</LoadingButton>
        </div>
      </div>
      {del && <Confirm danger title="Excluir avaliação" text={`Excluir "${o.title}"?`} confirmLabel="Excluir" onYes={remove} onClose={() => setDel(false)} />}
    </Modal>
  );
}
