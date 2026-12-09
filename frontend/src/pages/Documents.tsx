import { DragEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, download, qs } from "../api";
import { useApp } from "../context";
import { fmtDate, fmtSize } from "../format";
import { KIND_META, kindFromName, LinkPreview, previewLink } from "../fileTypes";
import FileBadge from "../components/FileBadge";
import Icon from "../components/Icon";
import Select from "../components/Select";
import { Confirm, Empty, ErrorState, Field, Loading, LoadingButton, Modal, useToast } from "../components/ui";

type Mode = "file" | "link";
const NOTES_HINT = "É isso que o assistente usa para encontrar o link nas buscas. Cole a conclusão, números-chave ou os trechos mais importantes.";

export default function Documents() {
  const { meta, user } = useApp();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("file");
  const [list, setList] = useState<any[] | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [sp, setSp] = useState("");
  const [source, setSource] = useState("");
  const [q, setQ] = useState("");
  const [del, setDel] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const [downloading, setDownloading] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoadErr("");
    api.get(`/api/documents${qs({ specialty: sp, q, source })}`).then(setList).catch((e: any) => setLoadErr(e.message));
  }, [sp, q, source]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const remove = async (d: any) => {
    try { await api.del(`/api/documents/${d.id}`); toast("Documento removido"); load(); } catch (e: any) { toast(e.message, "error"); }
  };
  const get = async (d: any) => {
    setDownloading(d.id);
    try { await download(`/api/documents/${d.id}/download`, d.original_name); } catch (e: any) { toast(e.message, "error"); } finally { setDownloading(null); }
  };
  const specialtyOptions = (meta?.specialties || []).map((s: any) => ({ value: String(s.id), label: s.name }));

  return (
    <>
      <section className="section">
        <div className="wrap split-5-7" style={{ alignItems: "center" }}>
          <div className="stack">
            <h1 className="h1">Documentos</h1>
            <p className="lead">Planos estratégicos, Warzones, pareceres, FVs e apresentações. Envie o arquivo ou cole o link do SharePoint: tudo vira fonte para o assistente.</p>
            {meta?.demo_mode && <div className="notice">Ambiente de demonstração na nuvem. Use apenas dados fictícios, nunca documentos ou links reais da Libbs.</div>}
            <div className="doc-compare">
              <div><strong>Arquivo enviado</strong><span>O Hub lê o conteúdo inteiro. Ideal para versões finais.</span></div>
              <div><strong>Link do SharePoint</strong><span>Fica sempre na versão atual, com as permissões do SharePoint. O Hub pesquisa o título e o resumo que você escrever.</span></div>
            </div>
          </div>
          <div className="card stack">
            <div className="view-toggle" role="tablist" aria-label="Como adicionar" style={{ alignSelf: "flex-start" }}>
              <button type="button" role="tab" aria-selected={mode === "file"} className={mode === "file" ? "on" : ""} onClick={() => setMode("file")}>Enviar arquivo</button>
              <button type="button" role="tab" aria-selected={mode === "link"} className={mode === "link" ? "on" : ""} onClick={() => setMode("link")}>Link do SharePoint</button>
            </div>
            <div key={mode} className="page">
              {mode === "file" ? <FileForm options={specialtyOptions} onDone={load} /> : <LinkForm options={specialtyOptions} onDone={load} />}
            </div>
          </div>
        </div>
      </section>

      <section className="section alt">
        <div className="wrap stack">
          <div className="row">
            <h2 className="h2">Biblioteca</h2><span className="spacer" />
            <div className="seg" role="group" aria-label="Origem">
              {[["", "Todos"], ["file", "Arquivos"], ["link", "Links"]].map(([v, l]) => (
                <button type="button" key={v} className={source === v ? "on" : ""} onClick={() => setSource(v)}>{l}</button>
              ))}
            </div>
            <input type="search" placeholder="Buscar por título" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} maxLength={200} aria-label="Buscar por título" />
            <Select value={sp} onChange={setSp} options={(meta?.specialties || []).map((s: any) => ({ value: s.code, label: s.name }))} placeholder="Todas especialidades" ariaLabel="Especialidade" style={{ width: 200 }} />
          </div>
          {loadErr && !list ? <ErrorState text={loadErr} onRetry={load} /> : !list ? <Loading /> : list.length === 0 ? (
            <Empty title="Nenhum documento" text="Comece pelo plano estratégico ou pelo one page de uma especialidade. Pode ser arquivo ou link do SharePoint." />
          ) : (
            <div className="table-wrap"><table>
              <thead><tr><th style={{ width: 64 }}>Tipo</th><th>Documento</th><th>Especialidade</th><th>Pesquisável</th><th>Adicionado</th><th></th></tr></thead>
              <tbody>{list.map((d) => {
                const isLink = d.source_type === "link";
                return (
                  <tr key={d.id}>
                    <td><FileBadge kind={d.file_kind} link={isLink} /></td>
                    <td>
                      <strong style={{ color: "var(--ink)" }}>{d.title}</strong>
                      <div className="muted small">{isLink ? <>{d.kind_label} no SharePoint</> : <>{d.kind_label} · {fmtSize(d.size_bytes)}</>}</div>
                      {isLink && d.notes && <div className="small doc-notes">{d.notes}</div>}
                      {d.extraction_note && <div className="small" style={{ color: "var(--warn)" }}>{d.extraction_note}</div>}
                    </td>
                    <td>{d.specialty || "Geral"}</td>
                    <td>{isLink && !d.notes ? <span className="badge amber">Só título</span> : <span className="badge green">{d.chunk_count} trecho(s)</span>}</td>
                    <td className="small">{fmtDate(d.created_at)}<div className="muted">{d.uploaded_by}</div></td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {isLink ? (
                        <>
                          <a className="btn ghost sm" href={d.url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={15} /> Abrir</a>{" "}
                          <button type="button" className="btn ghost sm" onClick={() => setEdit(d)}><Icon name="edit" size={15} /> Resumo</button>{" "}
                        </>
                      ) : (
                        <><LoadingButton className="btn ghost sm" icon="download" loading={downloading === d.id} onClick={() => get(d)} aria-label="Baixar">Baixar</LoadingButton>{" "}</>
                      )}
                      {(user?.role === "admin" || d.uploaded_by === user?.name) && <button type="button" className="btn danger sm" onClick={() => setDel(d)} aria-label="Excluir"><Icon name="trash" size={15} /></button>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
        </div>
      </section>
      {del && <Confirm danger confirmLabel="Excluir" title="Excluir documento" text={`Excluir "${del.title}"? Ele deixa de aparecer nas respostas do assistente.${del.source_type === "link" ? " O arquivo no SharePoint não é afetado." : ""}`} onYes={() => remove(del)} onClose={() => setDel(null)} />}
      {edit && <EditLink doc={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </>
  );
}

/* ---------------------------------------------------------------- enviar arquivo */
function FileForm({ options, onDone }: { options: { value: string; label: string }[]; onDone: () => void }) {
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [spId, setSpId] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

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
      onDone();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const kind = file ? kindFromName(file.name) : null;

  return (
    <div className="stack">
      <div className={`dropzone ${over ? "over" : ""}`} onClick={() => ref.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
        role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && ref.current?.click()}>
        {kind ? <FileBadge kind={kind} size="lg" /> : <Icon name="upload" size={34} />}
        <div><strong style={{ color: "var(--ink)" }}>{file ? file.name : "Arraste um arquivo ou clique para escolher"}</strong>
          <div className="muted small">{file && kind ? `${KIND_META[kind].label} · ${fmtSize(file.size)}` : "PDF, Word, PowerPoint, Excel, CSV ou TXT, até 50 MB"}</div></div>
      </div>
      <input ref={ref} type="file" hidden accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.csv,.txt" onChange={(e) => pick(e.target.files?.[0])} />
      {file && (
        <div className="form-grid">
          <Field label="Título" className="c-8"><input type="text" maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Especialidade" className="c-4"><Select value={spId} onChange={setSpId} options={options} placeholder="Geral" ariaLabel="Especialidade" /></Field>
          <div className="c-12 row">
            <LoadingButton loading={busy} loadingText="Enviando e lendo o conteúdo" onClick={send}>Enviar documento</LoadingButton>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setFile(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- link do SharePoint */
function LinkForm({ options, onDone }: { options: { value: string; label: string }[]; onDone: () => void }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [spId, setSpId] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState<any>(null);
  const local: LinkPreview | null = previewLink(url);

  /* confirmação no servidor (tipo oficial, duplicados e nome sugerido), 400 ms depois de parar de digitar */
  useEffect(() => {
    setServer(null);
    if (!local || !local.ok) return;
    const t = setTimeout(() => {
      api.post("/api/documents/link/check", { url: url.trim() }).then((r: any) => {
        setServer(r);
        if (r.ok && r.suggested_title && !titleTouched) setTitle(r.suggested_title);
      }).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const ok = local?.ok && (!server || server.ok);
  const kind = server?.ok ? server.kind : local?.ok ? local.kind : null;
  const error = local && !local.ok ? local.error : server && !server.ok ? server.error : "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    try {
      await api.post("/api/documents/link", { url: url.trim(), title, specialty_id: spId ? Number(spId) : null, notes: notes || null });
      toast(notes ? "Link adicionado e indexado" : "Link adicionado. Adicione um resumo para ele aparecer melhor nas buscas.");
      setUrl(""); setTitle(""); setTitleTouched(false); setNotes(""); setServer(null);
      onDone();
    } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field label="Link do SharePoint ou OneDrive" error={error || undefined} hint="No SharePoint: Compartilhar > Copiar link, ou copie o endereço do navegador.">
        <input type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)}
          placeholder="https://empresa.sharepoint.com/..." aria-invalid={error ? true : undefined} />
      </Field>

      {ok && kind && (
        <div className="link-preview">
          <FileBadge kind={kind} size="lg" link />
          <div style={{ minWidth: 0 }}>
            <strong style={{ color: "var(--ink)" }}>{KIND_META[kind as keyof typeof KIND_META]?.label || "Arquivo"}</strong>
            <div className="muted small link-preview-name">{(server?.name || (local?.ok && local.name)) || "Link de compartilhamento, o nome do arquivo não vem no link"}</div>
            <div className="muted small">{local?.ok && local.host}{local?.ok && local.onedrive ? " · OneDrive pessoal" : ""}</div>
          </div>
        </div>
      )}
      {local?.ok && local.onedrive && <div className="notice small">Este link é do seu OneDrive pessoal. Confira se ele está compartilhado com a equipe, senão os colegas não vão conseguir abrir.</div>}
      {server?.ok && server.duplicate_of && <div className="notice small">Este link já está na biblioteca como "{server.duplicate_of}".</div>}

      {ok && (
        <div className="form-grid">
          <Field label="Título" className="c-8" hint={server?.ok && !server.suggested_title ? "Links de compartilhamento não trazem o nome: escreva um título." : undefined}>
            <input type="text" maxLength={255} value={title} onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); }} />
          </Field>
          <Field label="Especialidade" className="c-4"><Select value={spId} onChange={setSpId} options={options} placeholder="Geral" ariaLabel="Especialidade" /></Field>
          <Field label="Resumo ou trechos importantes (recomendado)" className="c-12" hint={NOTES_HINT}>
            <textarea rows={4} maxLength={20000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="c-12 row">
            <LoadingButton type="submit" loading={busy} loadingText="Adicionando" icon="link" disabled={!title.trim() || !!server?.duplicate_of}>Adicionar link</LoadingButton>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { setUrl(""); setTitle(""); setNotes(""); setTitleTouched(false); }}>Limpar</button>
          </div>
        </div>
      )}
    </form>
  );
}

/* ---------------------------------------------------------------- editar resumo do link */
function EditLink({ doc, onClose, onSaved }: { doc: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(doc.title);
  const [notes, setNotes] = useState(doc.notes || "");
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await api.patch(`/api/documents/${doc.id}`, { title, notes }); toast("Resumo salvo e indexado"); onSaved(); }
    catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  return (
    <Modal title="Resumo do link" onClose={() => !busy && onClose()} size="lg">
      <form onSubmit={save} className="stack">
        <div className="link-preview">
          <FileBadge kind={doc.file_kind} size="lg" link />
          <div style={{ minWidth: 0 }}><strong style={{ color: "var(--ink)" }}>{doc.kind_label}</strong>
            <div className="small"><a href={doc.url} target="_blank" rel="noopener noreferrer">Abrir no SharePoint</a></div></div>
        </div>
        <Field label="Título"><input type="text" maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Resumo ou trechos importantes" hint={NOTES_HINT}><textarea rows={10} maxLength={20000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
          <LoadingButton type="submit" loading={busy} loadingText="Salvando" disabled={!title.trim()}>Salvar</LoadingButton>
        </div>
      </form>
    </Modal>
  );
}
