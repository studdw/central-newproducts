import { FormEvent, Fragment, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, download } from "../api";
import { useApp } from "../context";
import { fmtDate } from "../format";
import Icon from "../components/Icon";
import { DECISION_COLOR, LoadingButton, PhaseBadge, PriorityBadge, Spinner, STATUS_COLOR, useToast } from "../components/ui";
import { useFitScreen } from "../components/useFitScreen";
import "./assistant.css";

const GROUPS = [
  { title: "Encontrar", items: ["O que temos para obesidade?", "Ativos prioritários em andamento", "Projetos de licenciamento em SNC"] },
  { title: "Contar e planejar", items: ["Quantos ativos temos em pré-viabilidade?", "O que vamos lançar em 2028?", "Quem é responsável por Cardio?"] },
  { title: "Mercado", items: ["Quem está na fila da Anvisa?", "Movimentos competitivos dos últimos 6 meses", "Quais são os próximos gatilhos?"] },
  { title: "Acompanhar", items: ["Quais projetos estão parados?", "O que mudou essa semana?", "Onde estão nossas lacunas em Cardio?"] },
];
const ALL_EXAMPLES = GROUPS.flatMap((g) => g.items);

type Turn = { q: string; res?: any; err?: string };

export default function Assistant() {
  useFitScreen("fit-chat");
  const [params, setParams] = useSearchParams();
  const { meta } = useApp();
  const [q, setQ] = useState("");
  const [sp, setSp] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);            // evita depender do estado "busy" dentro de efeitos
  const queue = useRef<string[]>([]);       // perguntas que chegaram enquanto outra estava rodando
  const handled = useRef<string | null>(null);

  const ask = async (text: string) => {
    const t = text.trim();
    if (t.length < 2) return;
    if (busyRef.current) { queue.current.push(t); return; }
    busyRef.current = true;
    setBusy(true);
    setTurns((s) => [...s, { q: t }]);
    setQ("");
    try {
      const res = await api.post("/api/assistant", { q: t, specialty: sp || null });
      setTurns((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, res } : x)));
    } catch (e: any) {
      setTurns((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, err: e.message } : x)));
    } finally {
      busyRef.current = false;
      setBusy(false);
      inputRef.current?.focus();
      const next = queue.current.shift();
      if (next) ask(next);
    }
  };

  /* Pergunta vinda da barra de busca do topo (?q=...), inclusive quando a pessoa já está nesta página. */
  const urlQ = params.get("q");
  useEffect(() => {
    if (!urlQ) { handled.current = null; return; }
    if (handled.current === urlQ) return;
    handled.current = urlQ;
    setParams({}, { replace: true });
    ask(urlQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ]);

  /* Rola só a área da conversa até a última mensagem. */
  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns]);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const submit = (e: FormEvent) => { e.preventDefault(); ask(q); };
  const clear = () => { setTurns([]); queue.current = []; inputRef.current?.focus(); };

  return (
    <div className="as">
      <header className="as-head">
        <div className="as-head-row">
          <div style={{ minWidth: 0 }}>
            <h1 className="as-title">Assistente</h1>
            <p className="as-sub">Responde com base em ativos, estratégias, concorrência, viabilidade e documentos. Cada resposta mostra a fonte.</p>
          </div>
          <span className="spacer" />
          <div className="seg" role="group" aria-label="Filtrar especialidade">
            <button type="button" className={!sp ? "on" : ""} onClick={() => setSp("")}>Todas</button>
            {meta?.specialties?.map((s: any) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => setSp(s.code)}>{s.name}</button>)}
          </div>
          {turns.length > 0 && <button type="button" className="btn ghost sm" onClick={clear} disabled={busy}><Icon name="refresh" size={15} /> Nova conversa</button>}
        </div>
        {turns.length > 0 && (
          <div className="as-suggest" aria-label="Sugestões de perguntas">
            {ALL_EXAMPLES.map((i) => <button type="button" key={i} className="chip" onClick={() => ask(i)} disabled={busy}>{i}</button>)}
          </div>
        )}
      </header>

      <div ref={feedRef} className="as-feed" aria-live="polite">
        {turns.length === 0 ? (
          <div className="as-welcome">
            <div>
              <h2>Sobre o que você quer saber?</h2>
              <p className="muted" style={{ margin: "6px 0 0" }}>Escreva como falaria com um colega, ou comece por um dos exemplos. Digite "ajuda" para ver tudo o que eu sei responder.</p>
            </div>
            <div className="as-groups">
              {GROUPS.map((g) => (
                <div key={g.title} className="as-group">
                  <h3>{g.title}</h3>
                  {g.items.map((i) => <button type="button" key={i} onClick={() => ask(i)}>{i}</button>)}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="as-thread">
            {turns.map((t, i) => (
              <div key={i} className="as-turn">
                <div className="q-bubble">{t.q}</div>
                {!t.res && !t.err && <div className="card"><div className="row"><Spinner /> Procurando nos ativos, estratégias e documentos</div></div>}
                {t.err && <div className="card error-state"><span className="error-text">{t.err}</span> <button type="button" className="btn link" onClick={() => ask(t.q)}>Tentar de novo</button></div>}
                {t.res && <Answer res={t.res} onAsk={ask} />}
              </div>
            ))}
          </div>
        )}
      </div>

      <footer className="as-compose">
        <div className="as-compose-inner">
          <form onSubmit={submit} className="ask">
            <Icon name="spark" size={22} />
            <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Pergunte sobre ativos, estratégia, concorrência ou documentos" aria-label="Pergunta" />
            <LoadingButton type="submit" loading={busy} loadingText="Pensando">Perguntar</LoadingButton>
          </form>
          <div className="as-hint"><span>Enter para enviar</span><span>Entende erros de digitação e sinônimos</span><span>Nenhum dado vai para IA externa</span></div>
        </div>
      </footer>
    </div>
  );
}

const FILTER_LABEL: Record<string, string> = { especialidade: "Especialidade", fase: "Fase", prioridade: "Prioridade", ano: "Ano", rota: "Rota",
  interesse: "Interesse", responsavel: "Responsável", empresa: "Empresa", territorio: "Território", conceitos: "Assunto", termos: "Termos" };

function Answer({ res, onAsk }: { res: any; onAsk: (q: string) => void }) {
  const toast = useToast();
  const f = res.filters || {};
  const chips = Object.entries(f).map(([k, v]) => `${FILTER_LABEL[k] || k}: ${Array.isArray(v) ? (v as string[]).join(", ") : v}`);
  const conf = res.confidence ?? 50;
  const confColor = conf >= 75 ? "var(--brand)" : conf >= 55 ? "var(--warn)" : "var(--danger)";
  return (
    <div className="card answer stack">
      <div className="understood">
        <span>Entendi como</span><span className="badge green">{res.intent_label}</span>
        <span className="conf" title="Confiança do assistente na interpretação"><span className="conf-bar"><span style={{ width: `${conf}%`, background: confColor }} /></span>{conf}%</span>
        {chips.map((c) => <span key={c} className="badge gray">{c}</span>)}
      </div>
      {res.corrections?.length > 0 && (
        <p className="small muted" style={{ margin: 0 }}>Corrigi a digitação: {res.corrections.map((c: any) => `${c.de} para ${c.para}`).join(", ")}.</p>
      )}
      {conf < 55 && <div className="notice small">Não tenho certeza do que você quis dizer. Se a resposta não ajudar, reformule ou use um dos exemplos.</div>}
      {res.blocks.map((b: any, i: number) => <Block key={i} b={b} onAsk={onAsk} />)}
      {res.suggestions?.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small muted">Você quis dizer:</span>
          <div className="chips">{res.suggestions.map((s: string) => <button type="button" key={s} className="chip" onClick={() => onAsk(s)}>{s}</button>)}</div>
        </div>
      )}
      {res.assets.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="h3">Ativos ({res.assets.length})</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ativo</th><th>Especialidade</th><th>Território</th><th>Fase</th><th>Prioridade</th></tr></thead>
              <tbody>
                {res.assets.slice(0, 30).map((a: any) => (
                  <tr key={a.id}>
                    <td><Link to={`/ativos/${a.id}`}><strong>{a.name}</strong></Link><div className="muted small">{a.molecule}</div></td>
                    <td>{a.specialty}</td><td>{a.territory}</td><td><PhaseBadge phase={a.libbs_phase} /></td><td><PriorityBadge p={a.priority} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {res.assets.length > 30 && <Link to="/ativos" className="small">Ver todos na lista de ativos</Link>}
        </div>
      )}
      {res.documents.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="h3">Trechos de documentos</h3>
          {res.documents.map((d: any, i: number) => (
            <div key={i} className="source">
              <div className="row small"><strong style={{ color: "var(--ink)" }}>{d.title}</strong><span className="muted">{d.location}</span><span className="spacer" />
                {d.url ? (
                  <a className="btn link small" href={d.url} target="_blank" rel="noopener noreferrer">Abrir no SharePoint</a>
                ) : (
                  <button type="button" className="btn link small" onClick={() => download(`/api/documents/${d.document_id}/download`, d.title).catch((e: any) => toast(e.message, "error"))}>Abrir arquivo</button>
                )}
              </div>
              <p className="small" style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{d.snippet}</p>
            </div>
          ))}
        </div>
      )}
      {res.log_id && <Feedback logId={res.log_id} />}
    </div>
  );
}

function Feedback({ logId }: { logId: number }) {
  const toast = useToast();
  const [choice, setChoice] = useState<boolean | null>(null);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async (useful: boolean, text?: string) => {
    setBusy(true);
    try {
      await api.post("/api/assistant/feedback", { log_id: logId, useful, comment: text || null });
      setChoice(useful);
      if (useful || text !== undefined) setSent(true);
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  if (sent) return <div className="feedback"><Icon name="check" size={16} /> Obrigado. Seu retorno ajuda a treinar o assistente.</div>;
  return (
    <div className="feedback">
      <span>Esta resposta ajudou?</span>
      <button type="button" className={`btn ghost sm ${choice === true ? "chosen" : ""}`} disabled={busy} onClick={() => send(true)}>Sim</button>
      <button type="button" className={`btn ghost sm ${choice === false ? "chosen" : ""}`} disabled={busy} onClick={() => send(false)}>Não</button>
      {choice === false && (
        <form className="row" style={{ flex: "1 1 100%" }} onSubmit={(e) => { e.preventDefault(); send(false, comment); }}>
          <input type="text" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="O que você esperava ver? (opcional)" style={{ flex: 1, height: 36 }} aria-label="Comentário" />
          <LoadingButton type="submit" className="btn dark sm" loading={busy}>Enviar</LoadingButton>
        </form>
      )}
    </div>
  );
}

function Block({ b, onAsk }: { b: any; onAsk: (q: string) => void }) {
  const nav = useNavigate();
  if (b.type === "text") return <div><h3 className="h3">{b.title}</h3><p className="muted" style={{ margin: "4px 0 0" }}>{b.text}</p></div>;
  if (b.type === "note") return <p className="muted small" style={{ margin: 0 }}>{b.text}</p>;
  if (b.type === "stats") return (
    <div className="stack" style={{ gap: 10 }}>
      {b.title && <h3 className="h2">{b.title}</h3>}
      {b.items?.length > 0 && <div className="stat-row">{b.items.map((s: any) => <div key={s.label} className="stat-pill"><strong>{s.value}</strong><span className="small muted">{s.label}</span></div>)}</div>}
    </div>
  );
  if (b.type === "table") return (
    <div className="stack" style={{ gap: 8 }}>
      <h3 className="h2">{b.title}</h3>
      <div className="table-wrap"><table>
        <thead><tr>{b.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{b.rows.map((r: string[], i: number) => {
          const id = b.links?.[i];
          return (
            <tr key={i} className={id ? "click" : ""} onClick={() => id && nav(`/ativos/${id}`)}>
              {r.map((c, j) => <td key={j} className={j > 2 ? "small" : ""} style={j === 0 ? { fontWeight: 700, color: "var(--ink)", whiteSpace: "nowrap" } : undefined}>{c}</td>)}
            </tr>
          );
        })}</tbody>
      </table></div>
      {b.note && <p className="muted small" style={{ margin: 0 }}>{b.note}</p>}
    </div>
  );
  if (b.type === "help") return (
    <div className="stack" style={{ gap: 14 }}>
      <h3 className="h2">{b.title}</h3>
      {b.groups.map((g: any) => (
        <div key={g.title} className="stack" style={{ gap: 6 }}>
          <strong style={{ color: "var(--ink)" }}>{g.title}</strong>
          <div className="chips">{g.items.map((q: string) => <button type="button" key={q} className="chip" onClick={() => onAsk(q)}>{q}</button>)}</div>
        </div>
      ))}
    </div>
  );
  if (b.type === "compare") return (
    <div className="stack" style={{ gap: 10 }}>
      <h3 className="h2">{b.title}</h3>
      <div className="table-wrap"><table>
        <thead><tr><th></th>{b.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{b.rows.map((r: string[]) => <tr key={r[0]}>{r.map((c, i) => <td key={i} style={i === 0 ? { fontWeight: 700, color: "var(--ink)" } : undefined}>{c}</td>)}</tr>)}</tbody>
      </table></div>
    </div>
  );
  if (b.type === "asset") return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row"><h3 className="h2">{b.title}</h3><span className="spacer" /><Link to={`/ativos/${b.asset_id}`} className="btn ghost sm">Abrir ficha</Link></div>
      <dl className="kv">{b.fields.filter(([, v]: string[]) => v).map(([k, v]: string[]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
    </div>
  );
  if (b.type === "strategy") return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row"><h3 className="h2">{b.title}</h3><span className="spacer" /><Link to={`/estrategia?sp=${b.specialty_code || ""}`} className="small">Abrir one page</Link></div>
      {b.headline && <p className="lead" style={{ margin: 0, color: "var(--ink)", fontWeight: 600 }}>{b.headline}</p>}
      <div className="grid-3">
        {[["Problema", b.problem], ["Escolha", b.choice], ["Ação", b.action]].map(([k, v]) => (
          <div key={k} className="card soft flat"><strong style={{ color: "var(--ink)" }}>{k}</strong><p className="small" style={{ margin: "6px 0 0" }}>{v || "A preencher"}</p></div>
        ))}
      </div>
      {b.territories?.length > 0 && <div className="row" style={{ gap: 6 }}>{b.territories.map((t: any) => (
        <span key={t.name} className="badge" style={{ borderColor: DECISION_COLOR[t.decision], color: "var(--ink)" }}><span className="dot" style={{ background: DECISION_COLOR[t.decision] }} />{t.name}: {t.decision}</span>))}</div>}
      <p className="muted small" style={{ margin: 0 }}>Atualizado em {fmtDate(b.updated_at)}</p>
    </div>
  );
  if (b.type === "gaps") return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row"><h3 className="h2">{b.title}</h3><span className="spacer" /><Link to="/radar" className="small">Abrir radar</Link></div>
      {b.journey.length > 0 && <div className="row" style={{ gap: 6 }}>{b.journey.map((j: any) => (
        <span key={j.phase} className="badge"><span className="dot" style={{ background: STATUS_COLOR[j.status] }} />{j.phase}: {j.status}</span>))}</div>}
      {b.table.rows.length > 0 && (
        <div className="table-wrap"><table>
          <thead><tr>{b.table.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{b.table.rows.map((r: string[]) => (
            <tr key={r[0]}><td><strong>{r[0]}</strong></td><td>{r[1]}</td>
              <td style={{ color: r[2] === "0" ? "var(--danger)" : undefined, fontWeight: 700 }}>{r[2] === "0" ? "0, lacuna" : r[2]}</td>
              {r[3] !== undefined && <td>{r[3]}</td>}</tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
  return null;
}
