import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, qs } from "../api";
import { fmtDateTime } from "../format";
import AnswerView from "../components/AnswerView";
import Icon from "../components/Icon";
import Select from "../components/Select";
import { Confirm, CountUp, Empty, ErrorState, Field, Loading, LoadingButton, Modal, Reveal, useToast } from "../components/ui";

type Intent = { name: string; label: string; triggers: string[] };
const TABS = ["Revisar perguntas", "Vocabulário", "Testar", "Como treinar"];
const FILTERS = [
  { value: "pendentes", label: "Pendentes de revisão" }, { value: "sem_resultado", label: "Sem resultado" },
  { value: "nao_ajudou", label: "Marcadas como não ajudou" }, { value: "ajudou", label: "Marcadas como ajudou" },
  { value: "baixa_confianca", label: "Baixa confiança" }, { value: "todas", label: "Todas" },
];
const KIND_LABEL: Record<string, string> = { sinonimo: "Sinônimo", gatilho: "Gatilho", exemplo: "Exemplo" };

export default function Training() {
  const [tab, setTab] = useState(0);
  const [stats, setStats] = useState<any>(null);
  const [intents, setIntents] = useState<Intent[]>([]);
  const [err, setErr] = useState("");

  const loadStats = useCallback(() => {
    setErr("");
    Promise.all([api.get("/api/assistant/training/stats"), api.get("/api/assistant/training/intents")])
      .then(([s, i]: any[]) => { setStats(s); setIntents(i); }).catch((e: any) => setErr(e.message));
  }, []);
  useEffect(loadStats, [loadStats]);
  const label = (n: string) => intents.find((i) => i.name === n)?.label || n;

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Treinar assistente</h1>
            <p className="lead" style={{ margin: 0 }}>Veja o que a equipe pergunta, o que o assistente respondeu e ensine novos termos. Cada ajuste vale na hora para todos.</p>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 24 }}>
          {err ? <ErrorState text={err} onRetry={loadStats} /> : !stats ? <Loading rows={2} /> : (
            <div className="bento">
              <div className="card dark b-wide"><div className="num-xl"><CountUp value={stats.total} /></div><h3 className="h3">perguntas nos últimos 30 dias</h3></div>
              <div className="card brand b-small"><div className="num">{stats.rated ? Math.round((100 * stats.useful) / stats.rated) : 0}%</div><p className="small" style={{ margin: "6px 0 0" }}>marcadas como úteis</p></div>
              <div className="card b-small"><div className="num">{stats.total ? Math.round((100 * stats.empty) / stats.total) : 0}%</div><p className="small" style={{ margin: "6px 0 0" }}>sem resultado</p></div>
              <div className={`card b-small ${stats.pending_review ? "soft" : ""}`}><div className="num">{stats.pending_review}</div><p className="small" style={{ margin: "6px 0 0" }}>para revisar</p></div>
            </div>
          )}
          <div className="tabs" role="tablist">
            {TABS.map((t, i) => <button type="button" role="tab" key={t} aria-selected={tab === i} className={`tab ${tab === i ? "on" : ""}`} onClick={() => setTab(i)}>{t}</button>)}
          </div>
          <div key={tab} className="page">
            {tab === 0 && <Review intents={intents} label={label} onChange={loadStats} />}
            {tab === 1 && <Vocabulary intents={intents} label={label} onChange={loadStats} />}
            {tab === 2 && <Tester />}
            {tab === 3 && <Guide />}
          </div>
        </div>
      </section>
    </>
  );
}

/* ---------------------------------------------------------------- revisar perguntas */
function Review({ intents, label, onChange }: { intents: Intent[]; label: (n: string) => string; onChange: () => void }) {
  const toast = useToast();
  const [filter, setFilter] = useState("pendentes");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [teach, setTeach] = useState<any>(null);
  const [view, setView] = useState<number | null>(null);

  const load = useCallback(() => {
    setData(null);
    api.get(`/api/assistant/training/logs${qs({ filter, q: search.trim() || undefined, page })}`).then(setData).catch((e: any) => toast(e.message, "error"));
  }, [filter, search, page, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => setPage(1), [filter, search]);

  const done = async (id: number) => {
    try {
      await api.post(`/api/assistant/training/logs/${id}/reviewed`);
      setData((d: any) => ({ ...d, items: filter === "pendentes" ? d.items.filter((x: any) => x.id !== id) : d.items.map((x: any) => (x.id === id ? { ...x, reviewed: true } : x)) }));
      onChange();
    } catch (e: any) { toast(e.message, "error"); }
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;

  return (
    <div className="stack">
      <div className="row">
        <Select value={filter} onChange={setFilter} options={FILTERS} allowEmpty={false} ariaLabel="Filtro" style={{ width: 260 }} />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar na pergunta" maxLength={200} style={{ width: 240 }} aria-label="Buscar na pergunta" />
        {data && <span className="small muted">{data.total} pergunta(s)</span>}
      </div>
      {!data ? <Loading /> : data.items.length === 0 ? <Empty title="Nada por aqui" text="Quando alguém fizer uma pergunta sem resultado, de baixa confiança ou marcada como não ajudou, ela aparece em Pendentes. Use o filtro Todas para ver o histórico completo." /> : (
        <div className="stack stagger" style={{ gap: 10 }}>
          {data.items.map((r: any) => (
            <div key={r.id} className="train-q">
              <div style={{ minWidth: 0 }}>
                <button type="button" className="train-q-title" onClick={() => setView(r.id)}>{r.question}</button>
                <div className="meta">
                  <span className="badge green">{label(r.intent)}</span>
                  <span className={`badge ${r.confidence < 55 ? "amber" : "gray"}`}>Confiança {r.confidence}%</span>
                  <span className={`badge ${r.result_count ? "gray" : "red"}`}>{r.result_count} resultado(s)</span>
                  {r.useful === false && <span className="badge red">Não ajudou</span>}
                  {r.useful === true && <span className="badge green">Ajudou</span>}
                  {r.reviewed && <span className="badge gray">Revisada</span>}
                  <span className="small muted">{r.user} · {fmtDateTime(r.at)}</span>
                </div>
                {r.comment && <p className="small" style={{ margin: "8px 0 0" }}>Comentário: {r.comment}</p>}
              </div>
              <div className="row">
                <button type="button" className="btn ghost sm" onClick={() => setView(r.id)}><Icon name="search" size={15} /> Ver resposta</button>
                <button type="button" className="btn primary sm" onClick={() => setTeach(r)}><Icon name="spark" size={15} /> Ensinar</button>
                {!r.reviewed && <button type="button" className="btn ghost sm" onClick={() => done(r.id)}>Já está certo</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {data && pages > 1 && (
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
          <span className="small muted">Página {page} de {pages}</span>
          <button type="button" className="btn ghost sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button>
        </div>
      )}
      {view !== null && <ViewModal id={view} label={label} onClose={() => setView(null)}
        onTeach={(row) => { setView(null); setTeach(row); }} onReviewed={(id) => { done(id); setView(null); }} />}
      {teach && <TeachModal row={teach} intents={intents} onClose={() => setTeach(null)} onSaved={() => { setTeach(null); load(); onChange(); }} />}
    </div>
  );
}

function ViewModal({ id, label, onClose, onTeach, onReviewed }: { id: number; label: (n: string) => string; onClose: () => void; onTeach: (row: any) => void; onReviewed: (id: number) => void }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [mode, setMode] = useState<"original" | "hoje">("original");
  const [rerunning, setRerunning] = useState(false);

  useEffect(() => {
    api.get(`/api/assistant/training/logs/${id}`).then((r: any) => { setD(r); if (!r.answer) setMode("hoje"); }).catch((e: any) => { toast(e.message, "error"); onClose(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (mode !== "hoje" || !d || d.current) return;
    setRerunning(true);
    api.get(`/api/assistant/training/logs/${id}?rerun=true`).then((r: any) => setD((old: any) => ({ ...old, current: r.current })))
      .catch((e: any) => toast(e.message, "error")).finally(() => setRerunning(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, d]);

  return (
    <Modal title="Pergunta e resposta" size="lg" onClose={onClose}>
      {!d ? <Loading rows={3} /> : (
        <div className="stack">
          <div className="q-bubble" style={{ alignSelf: "flex-start", maxWidth: "100%" }}>{d.question}</div>
          <div className="row small muted" style={{ gap: 8 }}>
            <span>{d.user || "Usuário removido"} · {fmtDateTime(d.at)}</span>
            {d.useful === false && <span className="badge red">Não ajudou</span>}
            {d.useful === true && <span className="badge green">Ajudou</span>}
            {d.reviewed && <span className="badge gray">Revisada</span>}
          </div>
          {d.comment && <div className="notice small">Comentário de quem perguntou: {d.comment}</div>}
          <div className="view-toggle" role="tablist" aria-label="Qual resposta ver" style={{ alignSelf: "flex-start" }}>
            <button type="button" role="tab" aria-selected={mode === "original"} className={mode === "original" ? "on" : ""} disabled={!d.answer} onClick={() => setMode("original")}>Resposta que a pessoa viu</button>
            <button type="button" role="tab" aria-selected={mode === "hoje"} className={mode === "hoje" ? "on" : ""} onClick={() => setMode("hoje")}>Como responderia hoje</button>
          </div>
          {!d.answer && mode === "original" && <p className="muted small" style={{ margin: 0 }}>Esta pergunta é anterior ao registro de respostas.</p>}
          <div className="card flat" style={{ maxHeight: "52vh", overflowY: "auto" }}>
            {mode === "original" ? (d.answer ? <AnswerView res={d.answer} /> : <p className="muted" style={{ margin: 0 }}>Resposta não registrada. Veja como ele responderia hoje.</p>)
              : rerunning || !d.current ? <Loading rows={3} /> : <AnswerView res={d.current} />}
          </div>
          {mode === "hoje" && d.current && d.answer && d.current.intent !== d.answer.intent && (
            <div className="notice small">Hoje ele entende como "{label(d.current.intent)}"; na época entendeu como "{label(d.answer.intent)}". O treinamento já mudou essa resposta.</div>
          )}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            {!d.reviewed && <button type="button" className="btn ghost" onClick={() => onReviewed(d.id)}>Já está certo</button>}
            <button type="button" className="btn primary" onClick={() => onTeach(d)}><Icon name="spark" size={16} /> Ensinar</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function TeachModal({ row, intents, onClose, onSaved }: { row: any; intents: Intent[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [intent, setIntent] = useState(row.intent);
  const [syn, setSyn] = useState({ phrase: "", target: "" });
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/api/assistant/training/terms", { kind: "exemplo", phrase: row.question, target: intent, log_id: row.id });
      if (syn.phrase.trim() && syn.target.trim()) await api.post("/api/assistant/training/terms", { kind: "sinonimo", phrase: syn.phrase, target: syn.target });
      toast("Aprendido. Perguntas parecidas já usam esse ajuste.");
      onSaved();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  return (
    <Modal title="Ensinar o assistente" onClose={() => !busy && onClose()}>
      <form onSubmit={save} className="stack">
        <div className="card soft flat"><span className="small muted">Pergunta</span><div style={{ fontWeight: 700, color: "var(--ink)" }}>{row.question}</div></div>
        <Field label="Essa pergunta é sobre" hint="Vira um exemplo: perguntas parecidas passam a ser entendidas assim.">
          <Select value={intent} onChange={setIntent} allowEmpty={false} options={intents.map((i) => ({ value: i.name, label: i.label }))} ariaLabel="Intenção" />
        </Field>
        <div className="form-grid">
          <Field label="Termo que ele não conhecia (opcional)" hint="Ex.: mounjaro" className="c-6"><input type="text" maxLength={300} value={syn.phrase} onChange={(e) => setSyn({ ...syn, phrase: e.target.value })} /></Field>
          <Field label="Significa o mesmo que" hint="Ex.: tirzepatida ou obesidade" className="c-6"><input type="text" maxLength={120} value={syn.target} onChange={(e) => setSyn({ ...syn, target: e.target.value })} /></Field>
        </div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <LoadingButton type="submit" loading={busy} loadingText="Ensinando">Ensinar</LoadingButton>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- vocabulário */
function Vocabulary({ intents, label, onChange }: { intents: Intent[]; label: (n: string) => string; onChange: () => void }) {
  const toast = useToast();
  const [terms, setTerms] = useState<any[] | null>(null);
  const [form, setForm] = useState({ kind: "sinonimo", phrase: "", target: "" });
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<any>(null);
  const load = () => api.get("/api/assistant/training/terms").then(setTerms).catch((e: any) => toast(e.message, "error"));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await api.post("/api/assistant/training/terms", form); toast("Termo ensinado"); setForm({ ...form, phrase: "", target: form.kind === "sinonimo" ? "" : form.target }); load(); onChange(); }
    catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const remove = async (t: any) => {
    try { await api.del(`/api/assistant/training/terms/${t.id}`); toast("Termo removido"); load(); onChange(); } catch (e: any) { toast(e.message, "error"); }
  };
  const isIntent = form.kind !== "sinonimo";
  return (
    <div className="split-5-7">
      <form onSubmit={add} className="card stack">
        <h2 className="h2">Ensinar um termo</h2>
        <Field label="Tipo">
          <Select value={form.kind} allowEmpty={false} ariaLabel="Tipo" onChange={(v) => setForm({ kind: v, phrase: form.phrase, target: v === "sinonimo" ? "" : intents[0]?.name || "" })}
            options={[{ value: "sinonimo", label: "Sinônimo: palavra que significa outra" }, { value: "gatilho", label: "Gatilho: expressão que indica o tipo de pergunta" }, { value: "exemplo", label: "Exemplo: pergunta completa" }]} />
        </Field>
        <Field label={form.kind === "exemplo" ? "Pergunta de exemplo" : form.kind === "gatilho" ? "Expressão" : "Termo"}
          hint={form.kind === "sinonimo" ? "Ex.: wegovy, pressão alta, saúde da mulher" : form.kind === "gatilho" ? "Ex.: quem está correndo atrás" : "Ex.: cadê os papéis da anvisa"}>
          <input type="text" required minLength={2} maxLength={300} value={form.phrase} onChange={(e) => setForm({ ...form, phrase: e.target.value })} />
        </Field>
        {isIntent ? (
          <Field label="Indica a intenção"><Select value={form.target} onChange={(v) => setForm({ ...form, target: v })} allowEmpty={false} ariaLabel="Intenção" options={intents.map((i) => ({ value: i.name, label: i.label }))} /></Field>
        ) : (
          <Field label="Significa o mesmo que" hint="Use o termo como está nos ativos ou um assunto já conhecido, como obesidade."><input type="text" required minLength={2} maxLength={120} value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} /></Field>
        )}
        <LoadingButton type="submit" loading={busy} loadingText="Salvando" disabled={!form.phrase.trim() || !form.target.trim()}>Ensinar</LoadingButton>
      </form>
      <div className="stack">
        <h2 className="h2">Ensinado pela equipe</h2>
        {!terms ? <Loading /> : terms.length === 0 ? <Empty title="Nenhum termo ainda" text="O assistente usa a base inicial com 15 intenções e mais de 20 grupos de sinônimos. O que vocês ensinarem aparece aqui." /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Tipo</th><th>Termo</th><th>Significa</th><th>Por</th><th></th></tr></thead>
            <tbody>{terms.map((t) => (
              <tr key={t.id}><td><span className="badge gray">{KIND_LABEL[t.kind]}</span></td><td><strong>{t.phrase}</strong></td>
                <td>{t.kind === "sinonimo" ? t.target : label(t.target)}</td><td className="small muted">{t.created_by}<br />{fmtDateTime(t.created_at)}</td>
                <td><button type="button" className="icon-btn" aria-label="Remover" onClick={() => setDel(t)}><Icon name="trash" size={16} /></button></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {del && <Confirm danger confirmLabel="Remover" title="Remover termo" text={`Remover "${del.phrase}"? O assistente deixa de usar esse ajuste.`} onYes={() => remove(del)} onClose={() => setDel(null)} />}
    </div>
  );
}

/* ---------------------------------------------------------------- testar */
function Tester() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const run = async (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return;
    setBusy(true);
    try { setRes(await api.post("/api/assistant/training/test", { q })); } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const scores = (res?.scores || {}) as Record<string, number>;
  const max = Math.max(1, ...Object.values(scores));
  return (
    <div className="split-5-7">
      <div className="stack">
        <form onSubmit={run} className="card stack">
          <h2 className="h2">Como ele entende?</h2>
          <p className="muted small" style={{ margin: 0 }}>Teste uma pergunta antes e depois de ensinar um termo. O teste não entra nas estatísticas.</p>
          <input type="text" maxLength={300} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: quem esta registrando brexpiprazol" aria-label="Pergunta de teste" />
          <LoadingButton type="submit" loading={busy} loadingText="Analisando">Analisar</LoadingButton>
        </form>
        {res && (
          <Reveal className="card stack">
            <div className="row"><span className="badge green">{res.intent_label}</span><span className="badge gray">Confiança {res.confidence}%</span><span className="badge gray">{res.result_count} resultado(s)</span></div>
            <div className="small muted">Texto analisado: <code>{res.normalized}</code></div>
            {res.corrections.length > 0 && <div className="small">Correções: {res.corrections.map((c: any) => `${c.de} para ${c.para}`).join(", ")}</div>}
            <h3 className="h3">Pontuação por intenção</h3>
            {Object.keys(scores).length === 0 ? <p className="muted small" style={{ margin: 0 }}>Nenhum gatilho encontrado. Ele usou a busca geral.</p> :
              Object.entries(scores).map(([k, v]) => (
                <div key={k} className="score-row"><span>{k}</span><span className="bar"><span style={{ width: `${(100 * v) / max}%` }} /></span><span className="small muted">{v}</span></div>
              ))}
          </Reveal>
        )}
      </div>
      {!res ? <Empty title="Nenhum teste ainda" text="O resultado mostra a intenção escolhida, a confiança, os filtros e a resposta completa que a equipe veria." /> : (
        <Reveal className="card stack">
          <h2 className="h2">Resposta</h2>
          {res.answer ? <AnswerView res={res.answer} /> : <p className="muted" style={{ margin: 0 }}>Atualize o backend para ver a resposta completa aqui.</p>}
        </Reveal>
      )}
    </div>
  );
}

function Guide() {
  const steps = [
    ["Deixe a equipe usar por uma ou duas semanas", "Peça para todos marcarem Sim ou Não no fim de cada resposta. Sem perguntas reais não há o que treinar."],
    ["Revise as pendentes uma vez por semana", "Clique na pergunta para ver exatamente o que a pessoa recebeu e compare com como ele responderia hoje."],
    ["Ensine pelo exemplo", "Em cada pergunta errada, clique em Ensinar e escolha sobre o que ela era. Perguntas parecidas passam a ser entendidas do mesmo jeito."],
    ["Cadastre os apelidos da área", "Marcas, siglas e jeitos de falar da equipe viram sinônimos: wegovy para semaglutida, pré-via para Pré-Viabilidade."],
    ["Teste antes e depois", "Use a aba Testar para conferir se o ajuste funcionou. Se piorou outra pergunta, remova o termo."],
    ["Acompanhe dois números", "Percentual de respostas úteis subindo e percentual sem resultado caindo. Meta inicial: 70% úteis e menos de 15% sem resultado."],
  ];
  return (
    <div className="split-5-7">
      <div className="stack">
        <h2 className="h1">Como treinar, na prática</h2>
        <p className="lead">O assistente não inventa respostas. Treinar é ensinar o jeito como a equipe pergunta e manter os dados completos.</p>
      </div>
      <div className="stack stagger">
        {steps.map(([t, d], i) => (
          <div key={t} className="card flat row" style={{ alignItems: "flex-start" }}>
            <div className="num" style={{ fontSize: "1.8rem", minWidth: 36 }}>{i + 1}</div>
            <div><h3 className="h3">{t}</h3><p className="small muted" style={{ margin: "4px 0 0" }}>{d}</p></div>
          </div>
        ))}
      </div>
    </div>
  );
}
