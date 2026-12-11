/** Selos de rastreabilidade: fonte, validação e natureza da informação. */
const VALID: Record<string, [string, string]> = { validado: ["green", "Validado"], pendente: ["amber", "Pendente de validação"], rejeitado: ["red", "Rejeitado"] };
const NATURE: Record<string, [string, string]> = { fato: ["green", "Fato"], calculo: ["blue", "Cálculo"], estimativa: ["amber", "Estimativa"], hipotese: ["gray", "Hipótese"] };

export function SourceBadge({ code, name }: { code?: string | null; name?: string | null }) {
  if (!code && !name) return <span className="badge gray">Sem fonte</span>;
  if (code === "DEMO") return <span className="badge red" title="Dado inventado para demonstração">Fictício</span>;
  return <span className="badge blue" title={name || code || ""}>{code || name}</span>;
}

export function ValidationBadge({ status }: { status?: string | null }) {
  const [cls, label] = VALID[status || ""] || ["gray", status || "Sem status"];
  return <span className={`badge ${cls}`}>{label}</span>;
}

export function NatureBadge({ nature }: { nature: string }) {
  const [cls, label] = NATURE[nature] || ["gray", nature];
  return <span className={`badge ${cls}`}>{label}</span>;
}

export function DemoNotice({ count, total }: { count?: number; total?: number }) {
  if (!count) return null;
  return <div className="notice small">Inclui {count}{total ? ` de ${total}` : ""} registro(s) fictícios de demonstração (selo Fictício). Não use esses números em decisões.</div>;
}
