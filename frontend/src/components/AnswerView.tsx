import { Fragment } from "react";
import { Link, useNavigate } from "react-router-dom";
import { download } from "../api";
import { fmtDate } from "../format";
import { DECISION_COLOR, PhaseBadge, PriorityBadge, STATUS_COLOR, useToast } from "./ui";

/** Mostra uma resposta do assistente (usada na revisão do treinamento). Sem botões de avaliação. */
const FILTER_LABEL: Record<string, string> = { especialidade: "Especialidade", fase: "Fase", prioridade: "Prioridade", ano: "Ano", rota: "Rota",
  interesse: "Interesse", responsavel: "Responsável", empresa: "Empresa", territorio: "Território", conceitos: "Assunto", termos: "Termos" };

export default function AnswerView({ res, onAsk }: { res: any; onAsk?: (q: string) => void }) {
  const toast = useToast();
  if (!res) return null;
  const f = res.filters || {};
  const chips = Object.entries(f).map(([k, v]) => `${FILTER_LABEL[k] || k}: ${Array.isArray(v) ? (v as string[]).join(", ") : v}`);
  const conf = res.confidence ?? 50;
  const confColor = conf >= 75 ? "var(--brand)" : conf >= 55 ? "var(--warn)" : "var(--danger)";
  const assets = res.assets || [];
  const documents = res.documents || [];
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="understood">
        <span>Entendido como</span><span className="badge green">{res.intent_label || res.intent}</span>
        <span className="conf" title="Confiança na interpretação"><span className="conf-bar"><span style={{ width: `${conf}%`, background: confColor }} /></span>{conf}%</span>
        {chips.map((c) => <span key={c} className="badge gray">{c}</span>)}
      </div>
      {res.corrections?.length > 0 && <p className="small muted" style={{ margin: 0 }}>Correções: {res.corrections.map((c: any) => `${c.de} para ${c.para}`).join(", ")}.</p>}
      {(res.blocks || []).map((b: any, i: number) => <Block key={i} b={b} onAsk={onAsk} />)}
      {res.suggestions?.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small muted">Sugestões mostradas:</span>
          <div className="chips">{res.suggestions.map((s: string) => <span key={s} className="chip">{s}</span>)}</div>
        </div>
      )}
      {assets.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="h3">Ativos ({assets.length})</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Ativo</th><th>Especialidade</th><th>Território</th><th>Fase</th><th>Prioridade</th></tr></thead>
            <tbody>{assets.map((a: any, i: number) => (
              <tr key={a.id + "-" + i}>
                <td><Link to={`/ativos/${a.id}`}><strong>{a.name}</strong></Link><div className="muted small">{a.molecule}</div></td>
                <td>{a.specialty}</td><td>{a.territory}</td><td><PhaseBadge phase={a.libbs_phase} /></td><td><PriorityBadge p={a.priority} /></td>
              </tr>))}</tbody>
          </table></div>
        </div>
      )}
      {documents.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="h3">Trechos de documentos</h3>
          {documents.map((d: any, i: number) => (
            <div key={i} className="source">
              <div className="row small"><strong style={{ color: "var(--ink)" }}>{d.title}</strong><span className="muted">{d.location}</span><span className="spacer" />
                {d.url ? <a className="btn link small" href={d.url} target="_blank" rel="noopener noreferrer">Abrir no SharePoint</a>
                  : <button type="button" className="btn link small" onClick={() => download(`/api/documents/${d.document_id}/download`, d.title).catch((e: any) => toast(e.message, "error"))}>Abrir arquivo</button>}
              </div>
              <p className="small" style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{d.snippet}</p>
            </div>
          ))}
        </div>
      )}
      {!res.blocks?.length && !assets.length && !documents.length && <p className="muted" style={{ margin: 0 }}>Resposta vazia.</p>}
    </div>
  );
}

function Block({ b, onAsk }: { b: any; onAsk?: (q: string) => void }) {
  const nav = useNavigate();
  if (b.type === "text") return <div><h3 className="h3">{b.title}</h3><p className="muted" style={{ margin: "4px 0 0" }}>{b.text}</p></div>;
  if (b.type === "note") return <p className="muted small" style={{ margin: 0 }}>{b.text}</p>;
  if (b.type === "stats") return (
    <div className="stack" style={{ gap: 10 }}>
      {b.title && <h3 className="h3">{b.title}</h3>}
      {b.items?.length > 0 && <div className="stat-row">{b.items.map((s: any) => <div key={s.label} className="stat-pill"><strong>{s.value}</strong><span className="small muted">{s.label}</span></div>)}</div>}
    </div>
  );
  if (b.type === "table") return (
    <div className="stack" style={{ gap: 8 }}>
      <h3 className="h3">{b.title}</h3>
      <div className="table-wrap"><table>
        <thead><tr>{b.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{b.rows.map((r: string[], i: number) => {
          const id = b.links?.[i];
          return <tr key={i} className={id ? "click" : ""} onClick={() => id && nav(`/ativos/${id}`)}>{r.map((c, j) => <td key={j} className={j > 2 ? "small" : ""} style={j === 0 ? { fontWeight: 700, color: "var(--ink)" } : undefined}>{c}</td>)}</tr>;
        })}</tbody>
      </table></div>
      {b.note && <p className="muted small" style={{ margin: 0 }}>{b.note}</p>}
    </div>
  );
  if (b.type === "help") return (
    <div className="stack" style={{ gap: 10 }}>
      <h3 className="h3">{b.title}</h3>
      {b.groups.map((g: any) => (
        <div key={g.title} className="stack" style={{ gap: 6 }}>
          <strong style={{ color: "var(--ink)" }}>{g.title}</strong>
          <div className="chips">{g.items.map((q: string) => onAsk
            ? <button type="button" key={q} className="chip" onClick={() => onAsk(q)}>{q}</button>
            : <span key={q} className="chip">{q}</span>)}</div>
        </div>
      ))}
    </div>
  );
  if (b.type === "compare") return (
    <div className="stack" style={{ gap: 8 }}>
      <h3 className="h3">{b.title}</h3>
      <div className="table-wrap"><table>
        <thead><tr><th></th>{b.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{b.rows.map((r: string[]) => <tr key={r[0]}>{r.map((c, i) => <td key={i} style={i === 0 ? { fontWeight: 700, color: "var(--ink)" } : undefined}>{c}</td>)}</tr>)}</tbody>
      </table></div>
    </div>
  );
  if (b.type === "asset") return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row"><h3 className="h3">{b.title}</h3><span className="spacer" /><Link to={`/ativos/${b.asset_id}`} className="btn ghost sm">Abrir ficha</Link></div>
      <dl className="kv">{b.fields.filter(([, v]: string[]) => v).map(([k, v]: string[]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
    </div>
  );
  if (b.type === "strategy") return (
    <div className="stack" style={{ gap: 10 }}>
      <h3 className="h3">{b.title}</h3>
      {b.headline && <p style={{ margin: 0, color: "var(--ink)", fontWeight: 600 }}>{b.headline}</p>}
      <div className="grid-3">
        {[["Problema", b.problem], ["Escolha", b.choice], ["Ação", b.action]].map(([k, v]) => (
          <div key={k} className="card soft flat"><strong style={{ color: "var(--ink)" }}>{k}</strong><p className="small" style={{ margin: "6px 0 0" }}>{v || "A preencher"}</p></div>
        ))}
      </div>
      {b.territories?.length > 0 && <div className="row" style={{ gap: 6 }}>{b.territories.map((t: any) => (
        <span key={t.name} className="badge"><span className="dot" style={{ background: DECISION_COLOR[t.decision] }} />{t.name}: {t.decision}</span>))}</div>}
      {b.updated_at && <p className="muted small" style={{ margin: 0 }}>Atualizado em {fmtDate(b.updated_at)}</p>}
    </div>
  );
  if (b.type === "gaps") return (
    <div className="stack" style={{ gap: 10 }}>
      <h3 className="h3">{b.title}</h3>
      {b.journey?.length > 0 && <div className="row" style={{ gap: 6 }}>{b.journey.map((j: any) => (
        <span key={j.phase} className="badge"><span className="dot" style={{ background: STATUS_COLOR[j.status] }} />{j.phase}: {j.status}</span>))}</div>}
      {b.table?.rows?.length > 0 && (
        <div className="table-wrap"><table>
          <thead><tr>{b.table.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{b.table.rows.map((r: string[]) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
  return null;
}
