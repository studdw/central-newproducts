import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, download } from "../api";
import { useApp } from "../context";
import Icon from "../components/Icon";
import { Field, Reveal, useToast } from "../components/ui";

const MODES = [
  { v: "fill_blanks", t: "Completar o que está vazio", d: "Recomendado. Cria os novos e só preenche campos vazios dos que já existem." },
  { v: "create_only", t: "Só criar novos", d: "Ignora ativos que já existem no Hub." },
  { v: "overwrite", t: "Atualizar com a planilha", d: "Valores da planilha substituem os do Hub quando preenchidos." },
];

export default function Import() {
  const { meta } = useApp();
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [sp, setSp] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [mode, setMode] = useState("fill_blanks");
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const analyze = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    if (sp) fd.append("specialty", sp);
    setBusy(true); setPreview(null); setResult(null);
    try { setPreview(await api.upload("/api/io/import/preview", fd)); } catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };
  const commit = async () => {
    setBusy(true);
    try { setResult(await api.post("/api/io/import/commit", { token: preview.token, mode })); setPreview(null); setFile(null); if (ref.current) ref.current.value = ""; }
    catch (e: any) { toast(e.message, "error"); } finally { setBusy(false); }
  };

  return (
    <>
      <section className="section">
        <div className="wrap split-5-7">
          <div className="stack">
            <h1 className="h1">Importar planilha</h1>
            {meta?.demo_mode && <div className="notice">Ambiente de demonstração na nuvem. Use apenas dados fictícios, nunca documentos ou planilhas reais da Libbs.</div>}
            <p className="lead">Traga as bases que a equipe já usa. O Hub encontra o cabeçalho sozinho e mostra uma prévia antes de gravar.</p>
            <div className="card soft flat stack" style={{ gap: 6 }}>
              <strong style={{ color: "var(--ink)" }}>Planilhas reconhecidas</strong>
              <span className="small">Mapeamento de Oportunidades SNC (Wish List e abas por indicação)</span>
              <span className="small">Projetos GOB, aba Plano de Novos</span>
              <span className="small">Compilado de Mapeamento de Longo Prazo</span>
              <span className="small">Modelo de importação do Hub</span>
              <span className="small muted">Análise Competitiva por molécula entra pela aba Competitivo de cada ativo.</span>
            </div>
            <button type="button" className="btn ghost" style={{ alignSelf: "flex-start" }} onClick={() => download("/api/io/template", "modelo.xlsx").catch((e) => toast(e.message, "error"))}><Icon name="download" size={18} /> Baixar modelo do Hub</button>
          </div>
          <div className="card stack">
            <h2 className="h2">1. Escolha o arquivo</h2>
            <Field label="Especialidade padrão" hint="Usada quando a planilha não tem a coluna Especialidade.">
              <select value={sp} onChange={(e) => setSp(e.target.value)}><option value="">Ler da planilha</option>{meta?.specialties.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</select>
            </Field>
            <div className="dropzone" onClick={() => ref.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && ref.current?.click()}>
              <Icon name="upload" size={30} />
              <div><strong style={{ color: "var(--ink)" }}>{file ? file.name : "Clique para escolher .xlsx ou .xlsm"}</strong><div className="muted small">Macros nunca são executadas.</div></div>
            </div>
            <input ref={ref} type="file" hidden accept=".xlsx,.xlsm" onChange={(e) => { setFile(e.target.files?.[0] || null); setPreview(null); setResult(null); }} />
            <button type="button" className="btn primary" disabled={!file || busy} onClick={analyze}>{busy && !preview ? "Lendo planilha" : "Analisar planilha"}</button>
          </div>
        </div>
      </section>

      {preview && (
        <section className="section alt">
          <div className="wrap stack" style={{ gap: 22 }}>
            <Reveal><h2 className="h1">2. Confira antes de gravar</h2></Reveal>
            <div className="bento">
              <div className="card dark b-wide"><div className="num-xl">{preview.total}</div><h3 className="h3">linhas válidas em {preview.sheets.length} aba(s)</h3></div>
              <div className="card brand b-mid"><div className="num">{preview.new}</div><p style={{ margin: "6px 0 0" }}>novos ativos</p></div>
              <div className="card b-small"><div className="num">{preview.existing}</div><p className="small" style={{ margin: "6px 0 0" }}>já existem</p></div>
            </div>
            {(preview.error_count > 0 || preview.warnings.length > 0 || preview.duplicates_in_file > 0) && (
              <div className="notice stack" style={{ gap: 4 }}>
                {preview.error_count > 0 && <span>{preview.error_count} linha(s) sem especialidade identificada serão ignoradas. Escolha uma especialidade padrão e analise de novo.</span>}
                {preview.duplicates_in_file > 0 && <span>{preview.duplicates_in_file} linha(s) repetidas dentro da planilha serão unificadas.</span>}
                {preview.warnings.map((w: string) => <span key={w}>{w}</span>)}
              </div>
            )}
            <div className="split-7-5">
              <div className="stack">
                <h3 className="h2">Amostra</h3>
                <div className="table-wrap"><table>
                  <thead><tr><th>Esp.</th><th>Nome</th><th>Empresa</th><th>Território</th><th>Fase</th><th></th></tr></thead>
                  <tbody>{preview.sample.map((r: any, i: number) => (
                    <tr key={i}><td>{r.specialty}</td><td><strong>{r.name}</strong></td><td>{r.company}</td><td>{r.territory}</td><td>{r.libbs_phase}</td>
                      <td>{r.exists ? <span className="badge amber">Existe</span> : <span className="badge green">Novo</span>}</td></tr>
                  ))}</tbody>
                </table></div>
              </div>
              <div className="stack">
                <h3 className="h2">Colunas reconhecidas</h3>
                {preview.sheets.map((s: any) => (
                  <div key={s.sheet} className="card flat"><strong style={{ color: "var(--ink)" }}>{s.sheet}</strong> <span className="muted small">{s.rows} linhas</span>
                    <div className="row" style={{ gap: 6, marginTop: 8 }}>{Object.keys(s.columns).map((c) => <span key={c} className="badge gray">{c}</span>)}</div></div>
                ))}
                <h3 className="h2" style={{ marginTop: 10 }}>3. Como gravar</h3>
                {MODES.map((m) => (
                  <label key={m.v} className={`card flat ${mode === m.v ? "soft" : ""}`} style={{ cursor: "pointer", padding: 16 }}>
                    <div className="row"><input type="radio" name="mode" checked={mode === m.v} onChange={() => setMode(m.v)} /><strong style={{ color: "var(--ink)" }}>{m.t}</strong></div>
                    <div className="small muted" style={{ marginTop: 4 }}>{m.d}</div>
                  </label>
                ))}
                <button type="button" className="btn primary" disabled={busy} onClick={commit}>{busy ? "Gravando" : `Importar ${preview.total} linhas`}</button>
              </div>
            </div>
          </div>
        </section>
      )}

      {result && (
        <section className="section deep">
          <div className="wrap split-7-5" style={{ alignItems: "center" }}>
            <Reveal className="stack">
              <h2 className="display">Importação concluída.</h2>
              <p className="lead" style={{ color: "#b9d6c0" }}>{result.created} criados, {result.updated} atualizados e {result.skipped} sem mudança. Tudo ficou registrado no histórico.</p>
            </Reveal>
            <div className="row"><Link to="/ativos" className="btn primary">Ver ativos</Link><Link to="/pipeline" className="btn ghost">Abrir pipeline</Link></div>
          </div>
        </section>
      )}
    </>
  );
}
