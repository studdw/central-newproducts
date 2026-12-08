import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, download } from "../api";
import { useApp } from "../context";
import { fmtDateTime } from "../format";
import Icon from "../components/Icon";
import Select from "../components/Select";
import { DECISION_COLOR, ErrorState, Field, Loading, LoadingButton, SaveStatus, STATUS_COLOR, useToast, useUnsavedWarning } from "../components/ui";

const words = (s?: string) => (s || "").trim().split(/\s+/).filter(Boolean).length;

export default function Strategy() {
  const { meta } = useApp();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const sp = params.get("sp") || "CARDIO";
  const [st, setSt] = useState<any>(null);
  const [loadErr, setLoadErr] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pptBusy, setPptBusy] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useUnsavedWarning(dirty);

  const load = () => {
    setSt(null);
    setLoadErr("");
    setSavedAt(null);
    api.get(`/api/strategy/${sp}`).then((d) => { setSt(d); setDirty(false); }).catch((e) => setLoadErr(e.message));
  };
  useEffect(load, [sp]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: string, v: any) => { setSt((s: any) => ({ ...s, [k]: v })); setDirty(true); setSavedAt(null); };
  const setItem = (list: string, i: number, k: string, v: any) => set(list, st[list].map((x: any, j: number) => (j === i ? { ...x, [k]: v } : x)));
  const addItem = (list: string, item: any) => set(list, [...st[list], item]);
  const delItem = (list: string, i: number) => set(list, st[list].filter((_: any, j: number) => j !== i));

  /** Retorna true se salvou. */
  const save = async (): Promise<boolean> => {
    if (!st || busy) return false;
    setBusy(true);
    try {
      const body: any = {};
      ["version", "headline", "problem", "choice", "action", "kpis", "journey", "territories", "triggers", "source_note"].forEach((k) => (body[k] = st[k]));
      body.triggers = body.triggers.filter((t: any) => t.text?.trim()).map((t: any) => ({ ...t, date: t.date || null }));
      body.journey = body.journey.filter((j: any) => j.phase?.trim());
      body.territories = body.territories.filter((t: any) => t.name?.trim());
      body.kpis = body.kpis.filter((k: any) => k.value || k.label);
      const d = await api.put(`/api/strategy/${sp}`, body);
      setSt(d);
      setDirty(false);
      setSavedAt(Date.now());
      return true;
    } catch (e: any) {
      toast(e.status === 409 ? "Outra pessoa salvou este one page antes de você. Recarregue para ver a versão atual." : e.message, "error",
        e.status === 409 ? { action: { label: "Recarregar", onClick: load } } : undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /* Ctrl+S salva de qualquer lugar da página */
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveRef.current(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const ppt = async () => {
    setPptBusy(true);
    try {
      if (dirty && !(await save())) return;
      await download(`/api/strategy/${sp}/ppt`, `OnePage_${sp}.pptx`);
      toast("PowerPoint gerado e baixado");
    } catch (e: any) { toast(e.message, "error"); } finally { setPptBusy(false); }
  };
  const switchSp = (code: string) => {
    if (code === sp) return;
    if (dirty && !window.confirm("Há alterações não salvas. Trocar de especialidade e descartar?")) return;
    setParams({ sp: code });
  };

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Estratégia da especialidade</h1>
            <p className="lead" style={{ margin: 0 }}>Modelo One Page Warzone: tese, jornada, territórios, prioridades e gatilhos. Gera o PowerPoint pronto para reunião.</p>
          </div>
          <div className="actions">
            <LoadingButton className="btn ghost" icon="ppt" loading={pptBusy} loadingText="Gerando" onClick={ppt} disabled={!st}>Gerar PowerPoint</LoadingButton>
            <LoadingButton loading={busy} loadingText="Salvando" onClick={save} disabled={!dirty}>{dirty ? "Salvar alterações" : "Tudo salvo"}</LoadingButton>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap stack" style={{ gap: 28 }}>
          <div className="row">
            <div className="seg">{meta?.specialties.map((s) => <button type="button" key={s.code} className={sp === s.code ? "on" : ""} onClick={() => switchSp(s.code)}>{s.name}</button>)}</div>
            <SaveStatus dirty={dirty} saving={busy} savedAt={savedAt} />
            <span className="spacer" />
            {st?.updated_at && <span className="small muted">Última atualização {fmtDateTime(st.updated_at)}</span>}
            <span className="kbd-hint">Ctrl S para salvar</span>
          </div>
          {loadErr ? <ErrorState text={loadErr} onRetry={load} /> : !st || !meta ? <Loading rows={6} /> : (
            <>
              <div className="split-7-5">
                <div className="card stack">
                  <h2 className="h2">Tese em três frases</h2>
                  <Field label="Frase síntese" hint="Aparece no topo do slide."><input type="text" maxLength={200} value={st.headline || ""} onChange={(e) => set("headline", e.target.value)} /></Field>
                  {[["problem", "Problema"], ["choice", "Escolha"], ["action", "Ação de DN"]].map(([k, l]) => {
                    const n = words(st[k]);
                    return (
                      <Field key={k} label={l} hint={n > 25 ? `${n} palavras. Tente resumir para até 25.` : `${n} de 25 palavras recomendadas`}>
                        <textarea rows={2} maxLength={400} value={st[k] || ""} onChange={(e) => set(k, e.target.value)} style={n > 25 ? { borderColor: "#F46B06" } : undefined} />
                      </Field>
                    );
                  })}
                </div>
                <div className="stack">
                  <div className="card dark stack">
                    <h2 className="h2">Números de destaque</h2>
                    <p className="muted small" style={{ margin: 0 }}>Até 4. Todo número precisa de fonte no rodapé.</p>
                    {st.kpis.map((k: any, i: number) => (
                      <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
                        <input type="text" maxLength={30} placeholder="R$ 9 bi" value={k.value} onChange={(e) => setItem("kpis", i, "value", e.target.value)} style={{ width: 120 }} aria-label="Número" />
                        <input type="text" maxLength={120} placeholder="Descrição" value={k.label} onChange={(e) => setItem("kpis", i, "label", e.target.value)} aria-label="Descrição" />
                        <button type="button" className="icon-btn" style={{ color: "#EAEEF0" }} onClick={() => delItem("kpis", i)} aria-label="Remover"><Icon name="x" size={16} /></button>
                      </div>
                    ))}
                    {st.kpis.length < 4 && <button type="button" className="btn ghost sm" style={{ alignSelf: "flex-start" }} onClick={() => addItem("kpis", { value: "", label: "" })}><Icon name="plus" size={16} /> Adicionar número</button>}
                  </div>
                  <div className="card stack">
                    <Field label="Fonte e dono" hint="Ex.: Plano Estratégico v8, dono GDNN Varejo"><input type="text" maxLength={400} value={st.source_note || ""} onChange={(e) => set("source_note", e.target.value)} /></Field>
                  </div>
                </div>
              </div>

              <div className="card stack">
                <div className="row"><h2 className="h2">Jornada do paciente</h2><span className="spacer" />
                  {st.journey.length < 10 && <button type="button" className="btn ghost sm" onClick={() => addItem("journey", { phase: "", status: "Ausente" })}><Icon name="plus" size={16} /> Fase</button>}</div>
                <div className="journey edit">
                  {st.journey.map((j: any, i: number) => (
                    <div key={i} className="jstep stack" style={{ gap: 8 }}>
                      <div className="bar" style={{ background: STATUS_COLOR[j.status], marginBottom: 0, transition: "background 0.3s" }} />
                      <input type="text" maxLength={80} value={j.phase} onChange={(e) => setItem("journey", i, "phase", e.target.value)} aria-label="Fase" />
                      <Select value={j.status} onChange={(v) => setItem("journey", i, "status", v)} allowEmpty={false} ariaLabel="Status" options={meta.journey_status.map((s) => ({ value: s, label: s, color: STATUS_COLOR[s] }))} />
                      <button type="button" className="btn link small" style={{ alignSelf: "flex-start", color: "var(--muted)" }} onClick={() => delItem("journey", i)}>Remover</button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="split-7-5">
                <div className="card stack">
                  <div className="row"><h2 className="h2">Decisão por território</h2><span className="spacer" />
                    <button type="button" className="btn ghost sm" onClick={() => addItem("territories", { name: "", decision: "Atacar" })}><Icon name="plus" size={16} /> Território</button></div>
                  {st.territories.length === 0 && <p className="muted" style={{ margin: 0 }}>Adicione as patologias e a decisão para cada uma.</p>}
                  {st.territories.map((t: any, i: number) => (
                    <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
                      <span className="dot" style={{ background: DECISION_COLOR[t.decision], transition: "background 0.3s" }} />
                      <input type="text" maxLength={120} placeholder="Ex.: Obesidade" value={t.name} onChange={(e) => setItem("territories", i, "name", e.target.value)} aria-label="Território" />
                      <Select value={t.decision} onChange={(v) => setItem("territories", i, "decision", v)} allowEmpty={false} ariaLabel="Decisão" style={{ width: 170, flex: "none" }} options={meta.decisions.map((d) => ({ value: d, label: d, color: DECISION_COLOR[d] }))} />
                      <button type="button" className="icon-btn" onClick={() => delItem("territories", i)} aria-label="Remover"><Icon name="x" size={16} /></button>
                    </div>
                  ))}
                </div>
                <div className="stack">
                  <div className="card stack">
                    <div className="row"><h2 className="h2">Gatilhos</h2><span className="spacer" />
                      {st.triggers.length < 12 && <button type="button" className="btn ghost sm" onClick={() => addItem("triggers", { text: "", date: "" })}><Icon name="plus" size={16} /> Gatilho</button>}</div>
                    <p className="muted small" style={{ margin: 0 }}>Eventos externos com data. Geram alerta 30 dias antes.</p>
                    {st.triggers.map((t: any, i: number) => (
                      <div key={i} className="row" style={{ flexWrap: "nowrap" }}>
                        <input type="date" value={t.date || ""} onChange={(e) => setItem("triggers", i, "date", e.target.value)} style={{ width: 160 }} aria-label="Data" />
                        <input type="text" maxLength={200} placeholder="Ex.: Resultado do estudo X" value={t.text} onChange={(e) => setItem("triggers", i, "text", e.target.value)} aria-label="Gatilho" />
                        <button type="button" className="icon-btn" onClick={() => delItem("triggers", i)} aria-label="Remover"><Icon name="x" size={16} /></button>
                      </div>
                    ))}
                  </div>
                  <div className="card soft flat stack" style={{ gap: 8 }}>
                    <h2 className="h3">Prioridades P0 e P1</h2>
                    <p className="small muted" style={{ margin: 0 }}>Vêm automaticamente dos ativos com essa prioridade. Para mudar, edite o ativo.</p>
                    {st.priorities.length === 0 && <p className="small" style={{ margin: 0 }}>Nenhum ativo P0 ou P1 nesta especialidade.</p>}
                    {st.priorities.map((p: any) => (
                      <Link key={p.id} to={`/ativos/${p.id}`} className="row small" style={{ gap: 8 }}>
                        <span className="badge dark">{p.priority}</span><strong>{p.name}</strong><span className="muted">{[p.route, p.expected_launch].filter(Boolean).join(" · ")}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}
