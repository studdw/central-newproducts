import { FormEvent, Fragment, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, download } from "../api";
import { useApp } from "../context";
import { fmtDate } from "../format";
import Icon from "../components/Icon";
import { DECISION_COLOR, PhaseBadge, PriorityBadge, STATUS_COLOR, useToast } from "../components/ui";

const GROUPS = [
  { title: "Encontrar", items: ["Quais produtos temos para obesidade?", "O que temos em pré-viabilidade?", "Ativos P0 em Cardio"] },
  { title: "Entender", items: ["Me explique nossa estratégia em Cardio", "Quais são nossos principais gaps em SNC?"] },
  { title: "Acompanhar", items: ["Quais projetos parecem atrasados?", "Compare Projeto A e Projeto B", "Resuma tudo sobre Projeto A"] },
];

type Turn = { q: string; res?: any; err?: string };

export default function Assistant() {
  const [params, setParams] = useSearchParams();
  const { meta } = useApp();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [sp, setSp] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const ask = async (text: string) => {
    const t = text.trim();
    if (t.length < 2 || busy) return;
    setBusy(true);
    setTurns((s) => [...s, { q: t }]);
    setQ("");
    try {
      const res = await api.post("/api/assistant", { q: t, specialty: sp || null });
      setTurns((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, res } : x)));
    } catch (e: any) {
      setTurns((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, err: e.message } : x)));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const init = params.get("q");
    if (init) {
      ask(init);
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [turns]);

  const submit = (e: FormEvent) => { e.preventDefault(); ask(q); };

  return (
    <section className="section">
      <div className="wrap split-5-7" style={{ alignItems: "start" }}>
        <aside className="stack" style={{ position: "sticky", top: 96 }}>
          <h1 className="h1">Assistente</h1>
          <p className="lead">Responde com base no que a equipe cadastrou e enviou. Nada é inventado: cada resposta mostra os ativos e trechos de documentos usados.</p>
          <div className="seg" role="group" aria-label="Filtrar especialidade">
            <button type="button" className={!sp ? "on" : ""} onClick={() => setSp("")}>Todas</button>
            {meta?.specialties.map((s) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => setSp(s.code)}>{s.name}</button>)}
          </div>
          {GROUPS.map((g) => (
            <div key={g.title} className="stack" style={{ gap: 8 }}>
              <h3 className="h3">{g.title}</h3>
              <div className="chips">{g.items.map((i) => <button type="button" key={i} className="chip" onClick={() => ask(i)}>{i}</button>)}</div>
            </div>
          ))}
          <p className="muted small">Busca inteligente por regras, sem envio de dados para IA externa. Quando houver uma IA corporativa aprovada, ela poderá ser conectada aqui.</p>
        </aside>

        <div className="stack" style={{ minHeight: "60vh" }}>
          {turns.length === 0 && (
            <div className="card soft flat" style={{ padding: 32 }}>
              <h2 className="h2">Faça sua primeira pergunta</h2>
              <p className="muted" style={{ marginBottom: 0 }}>Use nomes de moléculas, empresas, patologias, fases ou prioridades. Exemplo: ativos P1 de SNC em viabilidade.</p>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className="stack" style={{ gap: 12 }}>
              <div className="q-bubble">{t.q}</div>
              {!t.res && !t.err && <div className="card"><div className="row"><Icon name="refresh" className="spin" /> Procurando nos ativos e documentos</div></div>}
              {t.err && <div className="card"><span className="error-text">{t.err}</span></div>}
              {t.res && <Answer res={t.res} onToast={toast} />}
            </div>
          ))}
          <div ref={endRef} />
          <form onSubmit={submit} className="ask" style={{ position: "sticky", bottom: 16 }}>
            <Icon name="spark" size={22} />
            <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Pergunte sobre ativos, estratégia ou documentos" aria-label="Pergunta" />
            <button className="btn primary" disabled={busy}>Perguntar</button>
          </form>
        </div>
      </div>
    </section>
  );
}

function Answer({ res, onToast }: { res: any; onToast: (t: string, k?: "ok" | "error") => void }) {
  const f = res.filters || {};
  const chips = [f.especialidade && `Especialidade: ${f.especialidade}`, f.fase && `Fase: ${f.fase}`,
    f.prioridade && `Prioridade: ${f.prioridade.join(", ")}`, f.termos?.length && `Termos: ${f.termos.join(", ")}`].filter(Boolean);
  return (
    <div className="card answer stack">
      {chips.length > 0 && <div className="row small muted" style={{ gap: 6 }}>Entendi: {chips.map((c: string) => <span key={c} className="badge gray">{c}</span>)}</div>}
      {res.blocks.map((b: any, i: number) => <Block key={i} b={b} />)}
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
                <button type="button" className="btn link small" onClick={() => download(`/api/documents/${d.document_id}/download`, d.title).catch((e) => onToast(e.message, "error"))}>Abrir arquivo</button>
              </div>
              <p className="small" style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{d.snippet}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Block({ b }: { b: any }) {
  if (b.type === "text") return <div><h3 className="h3">{b.title}</h3><p className="muted" style={{ margin: "4px 0 0" }}>{b.text}</p></div>;
  if (b.type === "note") return <p className="muted small" style={{ margin: 0 }}>{b.text}</p>;
  if (b.type === "stats") return (
    <div className="stack" style={{ gap: 10 }}>
      <h3 className="h2">{b.title}</h3>
      <div className="stat-row">{b.items.map((s: any) => <div key={s.label} className="stat-pill"><strong>{s.value}</strong><span className="small muted">{s.label}</span></div>)}</div>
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
      <dl className="kv">{b.fields.map(([k, v]: string[]) => <Fragment key={k}><dt>{k}</dt><dd>{v || "Sem informação"}</dd></Fragment>)}</dl>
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
      <h3 className="h2">{b.title}</h3>
      {b.journey.length > 0 && <div className="row" style={{ gap: 6 }}>{b.journey.map((j: any) => (
        <span key={j.phase} className="badge"><span className="dot" style={{ background: STATUS_COLOR[j.status] }} />{j.phase}: {j.status}</span>))}</div>}
      {b.table.rows.length > 0 && (
        <div className="table-wrap"><table>
          <thead><tr>{b.table.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{b.table.rows.map((r: string[]) => <tr key={r[0]}><td><strong>{r[0]}</strong></td><td>{r[1]}</td><td style={{ color: r[2] === "0" ? "var(--danger)" : undefined, fontWeight: 700 }}>{r[2] === "0" ? "0, lacuna" : r[2]}</td></tr>)}</tbody>
        </table></div>
      )}
      {b.journey.length === 0 && b.table.rows.length === 0 && <p className="muted" style={{ margin: 0 }}>O one page desta especialidade ainda não tem fases marcadas como Ausente ou Parcial, nem territórios para atacar.</p>}
    </div>
  );
  return null;
}
