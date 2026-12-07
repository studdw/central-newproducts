import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, qs } from "../api";
import { fmtDateTime } from "../format";
import { Loading, useToast } from "../components/ui";

const ENT: Record<string, string> = { asset: "Ativos", strategy: "Estratégia", document: "Documentos", import: "Importação e exportação", user: "Usuários" };

export default function HistoryPage() {
  const toast = useToast();
  const [entity, setEntity] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  useEffect(() => { setData(null); api.get(`/api/history${qs({ entity, page, size: 50 })}`).then(setData).catch((e) => toast(e.message, "error")); }, [entity, page, toast]);
  const pages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;
  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}><h1 className="h1">Histórico</h1><p className="lead" style={{ margin: 0 }}>Toda criação, edição, importação e exclusão, com autor e horário. Não pode ser apagado pela interface.</p></div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack">
          <div className="seg">
            <button type="button" className={!entity ? "on" : ""} onClick={() => { setEntity(""); setPage(1); }}>Tudo</button>
            {Object.entries(ENT).map(([k, v]) => <button type="button" key={k} className={entity === k ? "on" : ""} onClick={() => { setEntity(k); setPage(1); }}>{v}</button>)}
          </div>
          {!data ? <Loading rows={8} /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Quando</th><th>Quem</th><th>Onde</th><th>O que</th><th>Antes</th><th>Depois</th></tr></thead>
              <tbody>{data.items.map((h: any) => (
                <tr key={h.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(h.at)}</td><td>{h.user_name}</td>
                  <td>{h.entity === "asset" && h.entity_id ? <Link to={`/ativos/${h.entity_id}`}>{h.entity_label}</Link> : h.entity_label}</td>
                  <td><strong>{h.action}</strong>{h.field ? ` · ${h.field}` : ""}</td>
                  <td className="small muted" style={{ maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis" }}>{h.old_value}</td>
                  <td className="small" style={{ maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis" }}>{h.new_value}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {pages > 1 && <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
            <span className="small muted">Página {page} de {pages}</span>
            <button type="button" className="btn ghost sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button></div>}
        </div>
      </section>
    </>
  );
}
