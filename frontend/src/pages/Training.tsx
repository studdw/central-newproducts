import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, qs } from "../api";
import { fmtDateTime } from "../format";
import Icon from "../components/Icon";
import Select from "../components/Select";
import { Confirm, CountUp, Empty, ErrorState, Field, Loading, LoadingButton, Modal, Reveal, useToast } from "../components/ui";

type Intent = { name: string; label: string; triggers: string[] };
const TABS = ["Revisar perguntas", "Vocabulário", "Testar", "Como treinar"];
const FILTERS = [
  { value: "pendentes", label: "Pendentes de revisão" }, { value: "sem_resultado", label: "Sem resultado" },
  { value: "nao_ajudou", label: "Marcadas como não ajudou" }, { value: "baixa_confianca", label: "Baixa confiança" }, { value: "todas", label: "Todas" },
];
const KIND_LABEL: Record<string, string> = { sinonimo: "Sinônimo", gatilho: "Gatilho", exemplo: "Exemplo" };

export default function Training() {
  const toast = useToast();
  const [tab, setTab] = useState(0);
  const [stats, setStats] = useState<any>(null);
  const [intents, setIntents] = useState<Intent[]>([]);
  const [err, setErr] = useState("");

  const loadStats = useCallback(() => {
    setErr("");
    Promise.all([api.get("/api/assistant/training/stats"), api.get<Intent[]>("/api/assistant/training/intents")])
      .then(([s, i]) => { setStats(s); setIntents(i); }).catch((e) => setErr(e.message));
  }, []);
  useEffect(loadStats, [loadStats]);
  const label = (n: string) => intents.find((i) => i.name === n)?.label || n;

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Treinar assistente</h1>
            <p className="lead" style={{ margin: 0 }}>Veja o que a equipe pergunta, onde o assistente falhou e ensine novos termos. Cada ajuste vale na hora para todos.</p>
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

function Review({ intents, label, onChange }: { intents: Intent[]; label: (n: string) => string; onChange: () => void }) {
  const toast = useToast();
  const [filter, setFilter] = useState("pendentes");
  const [data, setData] = useState<any>(null);
  const [teach, setTeach] = useState<any>(null);
  const load = useCallback(() => {
    setData(null);
    api.get(`/api/assistant/training/logs${qs({ filter })}`).then(setData).catch((e) => toast(e.message, "error"));
  }, [filter]);
  useEffect(load, [load]);
  const done = async (id: number) => {
    try { await api.post(`/api/assistant/training/logs/${id}/reviewed`); setData((d: any) => ({ ...d, items: d.items.filter((x: any) => x.id !== id) })); onChange(); }
    catch (e: any) { toast(e.message, "error"); }
  };
  return (
    <div className="stack">
      <div className="row"><Select value={filter} onChange={setFilter} options={FILTERS} allowEmpty={false} ariaLabel="Filtro" style={{ width: 260 }} />
        {data && <span className="small muted">{data.total} pergunta(s)</span>}</div>
      {!data ? <Loading /> : data.items.length === 0 ? <Empty title="Nada para revisar" text="Quando alguém fizer uma pergunta sem resultado, de baixa confiança ou marcada como não ajudou, ela aparece aqui." /> : (
        <div className="stack stagger" style={{ gap: 10 }}>
          {data.items.map((r: any) => (
            <div key={r.id} className="train-q">
              <div>
                <strong style={{ color: "var(--ink)" }}>{r.question}</strong>
                <div className="meta">
                  <span className="badge green">{label(r.intent)}</span>
                  <span className={`badge ${r.confidence < 55 ? "amber" : "gray"}`}>Confiança {r.confidence}%</span>
                  <span className={`badge ${r.result_count ? "gray" : "red"}`}>{r.result_count} resultado(s)</span>
                  {r.useful === false && <span className="badge red">Não ajudou</span>}
                  {r.useful === true && <span className="badge green">Ajudou</span>}
                  <span className="small muted">{r.user} · {fmtDateTime(r.at)}</span>
                </div>
                {r.comment && <p className="small" style={{ margin: "8px 0 0" }}>Comentário: {r.comment}</p>}
              </div>
              <div className="row">
                <button type="button" className="btn primary sm" onClick={() => setTeach(r)}><Icon name="spark" size={15} /> Ensinar</button>
                {!r.reviewed && <button type="button" className="btn ghost sm" onClick={() => done(r.id)}>Já está certo</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {teach && <TeachModal row={teach} intents={intents} onClose={() => setTeach(null)} onSaved={() => { setTeach(null); load(); onChange(); }} />}
    </div>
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

function Vocabulary({ intents, label, onChange }: { intents: Intent[]; label: (n: string) => string; onChange: () => void }) {
  const toast = useToast();
  const [terms, setTerms] = useState<any[] | null>(null);
  const [form, setForm] = useState({ kind: "sinonimo", phrase: "", target: "" });
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<any>(null);
  const load = () => api.get<any[]>("/api/assistant/training/terms").then(setTerms).catch((e) => toast(e.message, "error"));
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
  const max = res ? Math.max(1, ...Object.values(res.scores as Record<string, number>)) : 1;
  return (
    <div className="split-5-7">
      <form onSubmit={run} className="card stack">
        <h2 className="h2">Como ele entende?</h2>
        <p className="muted small" style={{ margin: 0 }}>Teste uma pergunta antes e depois de ensinar um termo. O teste não entra nas estatísticas.</p>
        <input type="text" maxLength={300} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: quem esta registrando brexpiprazol" aria-label="Pergunta de teste" />
        <LoadingButton type="submit" loading={busy} loadingText="Analisando">Analisar</LoadingButton>
      </form>
      {!res ? <Empty title="Nenhum teste ainda" text="O resultado mostra a intenção escolhida, a confiança, os filtros e as correções de digitação." /> : (
        <Reveal className="card stack">
          <div className="row"><span className="badge green">{res.intent_label}</span><span className="badge gray">Confiança {res.confidence}%</span><span className="badge gray">{res.result_count} resultado(s)</span></div>
          <div className="small muted">Texto analisado: <code>{res.normalized}</code></div>
          {res.corrections.length > 0 && <div className="small">Correções: {res.corrections.map((c: any) => `${c.de} para ${c.para}`).join(", ")}</div>}
          <h3 className="h3">Pontuação por intenção</h3>
          {Object.keys(res.scores).length === 0 ? <p className="muted small" style={{ margin: 0 }}>Nenhum gatilho encontrado. Ele usou a busca geral.</p> :
            Object.entries(res.scores as Record<string, number>).map(([k, v]) => (
              <div key={k} className="score-row"><span>{k}</span><span className="bar"><span style={{ width: `${(100 * v) / max}%` }} /></span><span className="small muted">{v}</span></div>
            ))}
          <h3 className="h3">Filtros</h3>
          <div className="row" style={{ gap: 6 }}>{Object.entries(res.filters).length === 0 ? <span className="muted small">Nenhum</span> :
            Object.entries(res.filters).map(([k, v]) => <span key={k} className="badge gray">{k}: {Array.isArray(v) ? (v as string[]).join(", ") : String(v)}</span>)}</div>
        </Reveal>
      )}
    </div>
  );
}

function Guide() {
  const steps = [
    ["Deixe a equipe usar por uma ou duas semanas", "Peça para todos marcarem Sim ou Não no fim de cada resposta. Sem perguntas reais não há o que treinar."],
    ["Revise as pendentes uma vez por semana", "A aba Revisar perguntas junta o que veio sem resultado, com baixa confiança ou marcado como não ajudou. Leva uns 15 minutos."],
    ["Ensine pelo exemplo", "Em cada pergunta errada, clique em Ensinar e escolha sobre o que ela era. Perguntas parecidas passam a ser entendidas do mesmo jeito."],
    ["Cadastre os apelidos da área", "Marcas, siglas e jeitos de falar da equipe viram sinônimos: wegovy para obesidade, pré-via para Pré-Viabilidade."],
    ["Teste antes e depois", "Use a aba Testar para conferir se o ajuste funcionou. Se piorou outra pergunta, remova o termo."],
    ["Acompanhe dois números", "Percentual de respostas úteis subindo e percentual sem resultado caindo. Meta inicial: 70% úteis e menos de 15% sem resultado."],
  ];
  return (
    <div className="split-5-7">
      <div className="stack">
        <h2 className="h1">Como treinar, na prática</h2>
        <p className="lead">O assistente não inventa respostas. Treinar é ensinar o jeito como a equipe pergunta, e manter os dados completos.</p>
        <div className="notice small">Quando houver uma IA corporativa aprovada pela TI, tudo o que foi ensinado aqui continua valendo: os exemplos e sinônimos ajudam a escolher o que enviar para ela.</div>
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
