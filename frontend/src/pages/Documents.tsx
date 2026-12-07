import { DragEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, download, qs } from "../api";
import { useApp } from "../context";
import { fmtDate, fmtSize } from "../format";
import Icon from "../components/Icon";
import { Confirm, Empty, Field, Loading, useToast } from "../components/ui";

export default function Documents() {
  const { meta, user } = useApp();
  const toast = useToast();
  const [list, setList] = useState<any[] | null>(null);
  const [sp, setSp] = useState("");
  const [q, setQ] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [spId, setSpId] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [del, setDel] = useState<any>(null);
  const ref = useRef<HTMLInputElement>(null);

  const load = useCallback(() => { api.get(`/api/documents${qs({ specialty: sp, q })}`).then(setList).catch((e) => toast(e.message, "error")); }, [sp, q, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const pick = (f?: File) => { if (f) { setFile(f); setTitle(f.name.replace(/\.[^.]+$/, "")); } };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); };
  const send = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("title", title);
    if (spId) fd.append("specialty_id", spId);
    setBusy(true);
    try {
      const d = await api.upload("/api/documents", fd);
      toast(d.extraction_note || `Documento indexado em ${d.chunk_count} trecho(s)`, d.extraction_note ? "error" : "ok");
      setFile(null); setTitle(""); if (ref.current) ref.current.value = "";
      load();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const remove = async (d: any) => {
    try { await api.del(`/api/documents/${d.id}`); toast("Documento excluído"); load(); } catch (e: any) { toast(e.message, "error"); }
  };

  return (
    <>
      <section className="section">
        <div className="wrap split-5-7" style={{ alignItems: "center" }}>
          <div className="stack">
            <h1 className="h1">Documentos</h1>
            <p className="lead">Planos estratégicos, Warzones, pareceres, FVs e apresentações. Tudo que for enviado vira fonte para o assistente.</p>
            {meta?.demo_mode && <div className="notice">Ambiente de demonstração na nuvem. Use apenas dados fictícios, nunca documentos ou planilhas reais da Libbs.</div>}
            <p className="muted small">Aceita PDF, Word, PowerPoint, Excel, CSV e TXT. PDFs escaneados não têm texto pesquisável. Uso interno: não envie dados pessoais de pacientes.</p>
          </div>
          <div className="card stack">
            <div className={`dropzone ${over ? "over" : ""}`} onClick={() => ref.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
              role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && ref.current?.click()}>
              <Icon name="upload" size={34} />
              <div><strong style={{ color: "var(--ink)" }}>{file ? file.name : "Arraste um arquivo ou clique para escolher"}</strong>
                <div className="muted small">{file ? fmtSize(file.size) : "Até 50 MB por arquivo"}</div></div>
            </div>
            <input ref={ref} type="file" hidden accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.csv,.txt" onChange={(e) => pick(e.target.files?.[0])} />
            {file && (
              <div className="form-grid">
                <Field label="Título" className="c-8"><input type="text" maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <Field label="Especialidade" className="c-4"><select value={spId} onChange={(e) => setSpId(e.target.value)}><option value="">Geral</option>{meta?.specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
                <div className="c-12 row"><button type="button" className="btn primary" disabled={busy} onClick={send}>{busy ? "Enviando e lendo o conteúdo" : "Enviar documento"}</button>
                  <button type="button" className="btn ghost" onClick={() => setFile(null)}>Cancelar</button></div>
              </div>
            )}
          </div>
        </div>
      </section>
      <section className="section alt">
        <div className="wrap stack">
          <div className="row">
            <h2 className="h2">Biblioteca</h2><span className="spacer" />
            <input type="search" placeholder="Buscar por título" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} maxLength={200} />
            <select value={sp} onChange={(e) => setSp(e.target.value)} style={{ width: 180 }}><option value="">Todas especialidades</option>{meta?.specialties.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</select>
          </div>
          {!list ? <Loading /> : list.length === 0 ? <Empty title="Nenhum documento" text="Comece pelo plano estratégico ou pelo one page de uma especialidade." /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Documento</th><th>Especialidade</th><th>Trechos</th><th>Enviado</th><th></th></tr></thead>
              <tbody>{list.map((d) => (
                <tr key={d.id}>
                  <td><strong style={{ color: "var(--ink)" }}>{d.title}</strong><div className="muted small">{d.original_name} · {fmtSize(d.size_bytes)}</div>
                    {d.extraction_note && <div className="small" style={{ color: "var(--warn)" }}>{d.extraction_note}</div>}</td>
                  <td>{d.specialty || "Geral"}</td><td>{d.chunk_count}</td>
                  <td className="small">{fmtDate(d.created_at)}<div className="muted">{d.uploaded_by}</div></td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn ghost sm" aria-label="Baixar" onClick={() => download(`/api/documents/${d.id}/download`, d.original_name).catch((e) => toast(e.message, "error"))}><Icon name="download" size={15} /></button>{" "}
                    {(user?.role === "admin" || d.uploaded_by === user?.name) && <button type="button" className="btn danger sm" onClick={() => setDel(d)} aria-label="Excluir"><Icon name="trash" size={15} /></button>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </section>
      {del && <Confirm danger title="Excluir documento" text={`Excluir "${del.title}"? Ele deixa de aparecer nas respostas do assistente.`} onYes={() => remove(del)} onClose={() => setDel(null)} />}
    </>
  );
}
