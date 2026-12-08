import { FormEvent, KeyboardEvent, useRef, useState } from "react";
import { useApp } from "../context";
import { Field, LoadingButton, SaveStatus, useUnsavedWarning } from "../components/ui";

export type AssetDraft = Record<string, any>;
export const EMPTY: AssetDraft = { specialty_id: "", name: "", libbs_phase: "Wish list" };

const SECTIONS: { title: string; text: string; fields: [string, string, string?][] }[] = [
  { title: "Identificação", text: "O mínimo para encontrar o ativo depois.", fields: [
    ["name", "c-6", "req"], ["molecule", "c-6"], ["brand_reference", "c-4"], ["territory", "c-4"], ["company", "c-4"],
    ["country", "c-3"], ["indication", "c-9"]] },
  { title: "Posição no pipeline", text: "Onde o ativo está e como pretendemos chegar ao mercado.", fields: [
    ["libbs_phase", "c-3"], ["priority", "c-3"], ["route", "c-3"], ["expected_launch", "c-3"], ["clinical_phase", "c-3"],
    ["business_model", "c-3"], ["owner", "c-3"], ["next_review", "c-3"]] },
  { title: "Características do produto", text: "Detalhes técnicos usados em benchmarks e comparações.", fields: [
    ["pharmaceutical_form", "c-4"], ["administration_route", "c-4"], ["innovation_type", "c-4"], ["mechanism", "c-8"], ["patent", "c-4"]] },
  { title: "Avaliação e próximos passos", text: "Contexto para quem pegar o assunto depois de você.", fields: [
    ["interest", "c-3"], ["idea_origin", "c-9"], ["interest_reason", "c-12"], ["status_note", "c-6"], ["next_action", "c-6"], ["notes", "c-12"]] },
];
const LONG = new Set(["indication", "mechanism", "interest_reason", "status_note", "next_action", "notes"]);
const HINTS: Record<string, string> = {
  priority: "P0c e P1c significam condicionado a diligência.", next_review: "Gera alerta quando a data chegar.",
  territory: "Ex.: Obesidade, Depressão, Acne.", expected_launch: "Ano ou trimestre, ex.: 2028 ou 2T28.",
};

type Errors = Record<string, string>;

export default function AssetForm({ initial, onSubmit, onCancel, submitLabel }: { initial: AssetDraft; onSubmit: (d: AssetDraft) => Promise<void>; onCancel?: () => void; submitLabel: string }) {
  const { meta } = useApp();
  const [d, setD] = useState<AssetDraft>({ ...initial });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const baseline = useRef(JSON.stringify(initial));
  const formRef = useRef<HTMLFormElement>(null);
  const dirty = JSON.stringify(d) !== baseline.current;
  useUnsavedWarning(dirty && !busy);
  if (!meta) return null;

  const set = (k: string, v: any) => {
    setD((s) => ({ ...s, [k]: v }));
    if (errors[k]) setErrors((e) => { const n = { ...e }; delete n[k]; return n; });
  };
  const choices: Record<string, string[]> = { libbs_phase: meta.phases, priority: meta.priorities, route: meta.routes, interest: meta.interest };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!d.specialty_id) e.specialty_id = "Escolha a especialidade.";
    if (!d.name || String(d.name).trim().length < 2) e.name = "Informe o nome do projeto, com pelo menos 2 caracteres.";
    return e;
  };

  const focusFirstError = () => requestAnimationFrame(() => {
    const el = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  });

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setErr("");
    const v = validate();
    setErrors(v);
    if (Object.keys(v).length) { focusFirstError(); return; }
    setBusy(true);
    try {
      const clean: AssetDraft = {};
      Object.entries(d).forEach(([k, val]) => (clean[k] = typeof val === "string" && val.trim() === "" ? null : val));
      clean.specialty_id = Number(d.specialty_id);
      await onSubmit(clean);
      baseline.current = JSON.stringify(d);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); submit(); }
  };

  const cancel = () => {
    if (dirty && !window.confirm("Descartar as alterações que ainda não foram salvas?")) return;
    onCancel?.();
  };

  return (
    <form ref={formRef} onSubmit={submit} onKeyDown={onKeyDown} className="stack" style={{ gap: 28 }} noValidate>
      <div className="card stack">
        <h3 className="h3">Especialidade *</h3>
        <div className={`seg ${errors.specialty_id ? "invalid" : ""}`} role="radiogroup" aria-label="Especialidade">
          {meta.specialties.map((s, i) => (
            <button type="button" key={s.id} role="radio" aria-checked={Number(d.specialty_id) === s.id}
              aria-invalid={errors.specialty_id && i === 0 ? true : undefined}
              className={Number(d.specialty_id) === s.id ? "on" : ""} onClick={() => set("specialty_id", s.id)}>{s.name}</button>
          ))}
        </div>
        {errors.specialty_id && <span className="field-error" role="alert">{errors.specialty_id}</span>}
      </div>
      {SECTIONS.map((sec) => (
        <div key={sec.title} className="card">
          <div style={{ marginBottom: 18 }}>
            <h3 className="h2">{sec.title}</h3>
            <p className="muted small" style={{ margin: "4px 0 0" }}>{sec.text}</p>
          </div>
          <div className="form-grid">
            {sec.fields.map(([k, col, req]) => (
              <Field key={k} label={meta.fields[k] + (req ? " *" : "")} hint={HINTS[k]} error={errors[k]} className={col}>
                {choices[k] ? (
                  <select value={d[k] ?? ""} onChange={(e) => set(k, e.target.value)}>
                    {k !== "libbs_phase" && <option value="">Não definido</option>}
                    {choices[k].map((c) => <option key={c}>{c}</option>)}
                  </select>
                ) : k === "next_review" ? (
                  <input type="date" value={d[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
                ) : LONG.has(k) ? (
                  <textarea value={d[k] ?? ""} onChange={(e) => set(k, e.target.value)} maxLength={k === "notes" ? 8000 : 4000} rows={k === "notes" ? 4 : 3} />
                ) : (
                  <input type="text" value={d[k] ?? ""} onChange={(e) => set(k, e.target.value)} maxLength={k === "molecule" || k === "patent" ? 300 : 200}
                    aria-invalid={errors[k] ? true : undefined} aria-required={req ? true : undefined}
                    onBlur={() => k === "name" && d.name && String(d.name).trim().length < 2 && setErrors((x) => ({ ...x, name: "Use pelo menos 2 caracteres." }))} />
                )}
              </Field>
            ))}
          </div>
        </div>
      ))}
      {err && <div className="error-state empty" role="alert" style={{ padding: 18 }}><strong style={{ color: "var(--danger)" }}>Não foi possível salvar.</strong> <span className="muted">{err}</span></div>}
      <div className="save-bar">
        <LoadingButton type="submit" loading={busy} loadingText="Salvando">{submitLabel}</LoadingButton>
        {onCancel && <button type="button" className="btn ghost" onClick={cancel} disabled={busy}>Cancelar</button>}
        <SaveStatus dirty={dirty} saving={false} />
        <span className="spacer" />
        <span className="kbd-hint">Ctrl S para salvar</span>
      </div>
    </form>
  );
}
