import { FormEvent, useState } from "react";
import { useApp } from "../context";
import { Field } from "../components/ui";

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

export default function AssetForm({ initial, onSubmit, onCancel, submitLabel }: { initial: AssetDraft; onSubmit: (d: AssetDraft) => Promise<void>; onCancel?: () => void; submitLabel: string }) {
  const { meta } = useApp();
  const [d, setD] = useState<AssetDraft>({ ...initial });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!meta) return null;
  const set = (k: string, v: any) => setD((s) => ({ ...s, [k]: v }));
  const choices: Record<string, string[]> = { libbs_phase: meta.phases, priority: meta.priorities, route: meta.routes, interest: meta.interest };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!d.specialty_id) return setErr("Escolha a especialidade.");
    if (!d.name || String(d.name).trim().length < 2) return setErr("Informe o nome do projeto.");
    setBusy(true);
    try {
      const clean: AssetDraft = {};
      Object.entries(d).forEach(([k, v]) => (clean[k] = v === "" ? null : v));
      clean.specialty_id = Number(d.specialty_id);
      await onSubmit(clean);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack" style={{ gap: 28 }}>
      <div className="card stack">
        <h3 className="h3">Especialidade</h3>
        <div className="seg" role="radiogroup">
          {meta.specialties.map((s) => (
            <button type="button" key={s.id} role="radio" aria-checked={Number(d.specialty_id) === s.id}
              className={Number(d.specialty_id) === s.id ? "on" : ""} onClick={() => set("specialty_id", s.id)}>{s.name}</button>
          ))}
        </div>
      </div>
      {SECTIONS.map((sec) => (
        <div key={sec.title} className="card">
          <div style={{ marginBottom: 18 }}>
            <h3 className="h2">{sec.title}</h3>
            <p className="muted small" style={{ margin: "4px 0 0" }}>{sec.text}</p>
          </div>
          <div className="form-grid">
            {sec.fields.map(([k, col, req]) => (
              <Field key={k} label={meta.fields[k] + (req ? " *" : "")} hint={HINTS[k]} className={col}>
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
                  <input type="text" value={d[k] ?? ""} onChange={(e) => set(k, e.target.value)} maxLength={k === "molecule" || k === "patent" ? 300 : 200} required={!!req} />
                )}
              </Field>
            ))}
          </div>
        </div>
      ))}
      {err && <div className="error-text" role="alert">{err}</div>}
      <div className="row" style={{ position: "sticky", bottom: 0, background: "rgba(255,255,255,0.92)", padding: "14px 0", backdropFilter: "blur(8px)" }}>
        <button className="btn primary" disabled={busy}>{busy ? "Salvando" : submitLabel}</button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancelar</button>}
      </div>
    </form>
  );
}
