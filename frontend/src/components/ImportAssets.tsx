import { DragEvent, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, download } from "../api";
import { useApp } from "../context";
import Icon from "./Icon";
import Select from "./Select";
import { Field, LoadingButton, useToast } from "./ui";

const MODES = [
  { v: "fill_blanks", t: "Completar o que está vazio", d: "Recomendado. Cria os novos e só preenche campos vazios dos que já existem." },
  { v: "create_only", t: "Só criar novos", d: "Ignora ativos que já existem no Hub." },
  { v: "overwrite", t: "Atualizar com a planilha", d: "Os valores da planilha substituem os do Hub quando preenchidos." },
];

/** Importação de ativos por Excel em 3 passos: escolher, conferir a prévia e gravar. */
export default function ImportAssets() {
  const { meta } = useApp();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [sp, setSp] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [mode, setMode] = useState("fill_blanks");
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [tplBusy, setTplBusy] = useState(false);

  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/\.(xlsx|xlsm)$/i.test(f.name)) { toast("Use um arquivo .xlsx ou .xlsm.", "error"); return; }
    setFile(f); setPreview(null); setResult(null);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); };
  const reset = () => { setFile(null); setPreview(null); setResult(null); if (ref.current) ref.current.value = ""; };

  const analyze = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    if (sp) fd.append("specialty", sp);
    setBusy(true); setPreview(null);
    try { setPreview(await api.upload("/api/io/import/preview", fd)); } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const commit = async () => {
    setBusy(true);
    try {
      const r = await api.post("/api/io/import/commit", { token: preview.token, mode });
      setResult(r); setPreview(null); setFile(null); if (ref.current) ref.current.value = "";
      toast(`${r.created} ativos criados e ${r.updated} atualizados`);
    } catch (e: any) {
      toast(e.message, "error");
      if (e.status === 410) setPreview(null);
    } finally { setBusy(false); }
  };
  const template = async () => {
    setTplBusy(true);
    try { await download("/api/io/template", "Modelo_Importacao_Hub.xlsx"); } catch (e: any) { toast(e.message, "error"); } finally { setTplBusy(false); }
  };

  if (result) {
    return (
      <div className="card stack imp-done">
        <div className="row" style={{ gap: 14 }}>
          <span className="imp-check"><Icon name="check" size={26} /></span>
          <div><h2 className="h2">Importação concluída</h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>{result.created} criados, {result.updated} atualizados e {result.skipped} sem mudança. Tudo ficou registrado no histórico.</p></div>
        </div>
        <div className="row">
          <Link to="/ativos" className="btn primary">Ver ativos</Link>
          <Link to="/pipeline" className="btn ghost">Abrir pipeline</Link>
          <button type="button" className="btn link" onClick={reset}>Importar outra planilha</button>
        </div>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="split-7-5">
        <div className="card stack">
          <div className="row"><span className="imp-step">1</span><h2 className="h2">Escolha a planilha</h2></div>
          <div className={`dropzone ${over ? "over" : ""}`} onClick={() => ref.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)} onDrop={onDrop} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && ref.current?.click()}>
            <Icon name="upload" size={30} />
            <div><strong style={{ color: "var(--ink)" }}>{file ? file.name : "Arraste o Excel aqui ou clique para escolher"}</strong>
              <div className="muted small">{file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : ".xlsx ou .xlsm. Macros nunca são executadas."}</div></div>
          </div>
          <input ref={ref} type="file" hidden accept=".xlsx,.xlsm" onChange={(e) => pick(e.target.files?.[0])} />
          <Field label="Especialidade padrão" hint="Usada nas linhas sem a coluna Especialidade.">
            <Select value={sp} onChange={setSp} options={(meta?.specialties || []).map((s: any) => ({ value: s.code, label: s.name }))} placeholder="Ler da planilha" ariaLabel="Especialidade padrão" />
          </Field>
          <div className="row">
            <LoadingButton loading={busy && !preview} loadingText="Lendo planilha" disabled={!file} onClick={analyze}>Analisar planilha</LoadingButton>
            {file && <button type="button" className="btn ghost" disabled={busy} onClick={reset}>Trocar arquivo</button>}
          </div>
        </div>
        <div className="card soft flat stack" style={{ gap: 8 }}>
          <h3 className="h3">Formatos reconhecidos</h3>
          <span className="small">Modelo do Hub, com uma linha por ativo</span>
          <span className="small">Mapeamento de Oportunidades SNC, todas as abas</span>
          <span className="small">Projetos GOB, aba Plano de Novos</span>
          <span className="small">Compilado de Mapeamento de Longo Prazo</span>
          <span className="small muted">O Hub encontra o cabeçalho sozinho. Obrigatório: Nome do projeto ou Molécula.</span>
          <LoadingButton className="btn ghost sm" icon="download" loading={tplBusy} onClick={template}>Baixar modelo do Hub</LoadingButton>
        </div>
      </div>

      {preview && (
        <div className="card stack imp-preview">
          <div className="row"><span className="imp-step">2</span><h2 className="h2">Confira antes de gravar</h2></div>
          <div className="imp-stats">
            <div><strong>{preview.total}</strong><span>linhas válidas</span></div>
            <div className="ok"><strong>{preview.new}</strong><span>novos ativos</span></div>
            <div><strong>{preview.existing}</strong><span>já existem</span></div>
            <div><strong>{preview.sheets.length}</strong><span>aba(s) lidas</span></div>
          </div>
          {(preview.error_count > 0 || preview.warnings.length > 0 || preview.duplicates_in_file > 0) && (
            <div className="notice small stack" style={{ gap: 4 }}>
              {preview.error_count > 0 && <span>{preview.error_count} linha(s) sem especialidade serão ignoradas. Escolha uma especialidade padrão e analise de novo.</span>}
              {preview.duplicates_in_file > 0 && <span>{preview.duplicates_in_file} linha(s) repetidas na planilha serão unificadas.</span>}
              {preview.warnings.map((w: string) => <span key={w}>{w}</span>)}
            </div>
          )}
          <div className="table-wrap"><table>
            <thead><tr><th>Esp.</th><th>Nome</th><th>Molécula</th><th>Empresa</th><th>Território</th><th>Fase</th><th></th></tr></thead>
            <tbody>{preview.sample.map((r: any, i: number) => (
              <tr key={i}><td>{r.specialty}</td><td><strong>{r.name}</strong></td><td className="small">{r.molecule}</td><td>{r.company}</td><td>{r.territory}</td><td>{r.libbs_phase}</td>
                <td>{r.exists ? <span className="badge amber">Existe</span> : <span className="badge green">Novo</span>}</td></tr>
            ))}</tbody>
          </table></div>
          {preview.total > preview.sample.length && <p className="small muted" style={{ margin: 0 }}>Mostrando {preview.sample.length} de {preview.total} linhas.</p>}
          <details className="small"><summary style={{ cursor: "pointer", fontWeight: 600 }}>Colunas reconhecidas</summary>
            {preview.sheets.map((s: any) => (
              <div key={s.sheet} style={{ marginTop: 8 }}><strong>{s.sheet}</strong> <span className="muted">{s.rows} linhas</span>
                <div className="row" style={{ gap: 6, marginTop: 6 }}>{Object.keys(s.columns).map((c) => <span key={c} className="badge gray">{c}</span>)}</div></div>
            ))}
          </details>

          <div className="row"><span className="imp-step">3</span><h2 className="h2">Como gravar</h2></div>
          <div className="imp-modes">
            {MODES.map((m) => (
              <label key={m.v} className={`imp-mode ${mode === m.v ? "on" : ""}`}>
                <input type="radio" name="imp-mode" checked={mode === m.v} onChange={() => setMode(m.v)} />
                <span><strong>{m.t}</strong><span className="small muted">{m.d}</span></span>
              </label>
            ))}
          </div>
          <div className="row">
            <LoadingButton loading={busy} loadingText="Gravando" onClick={commit} disabled={preview.total === 0}>Importar {preview.total} linha(s)</LoadingButton>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
