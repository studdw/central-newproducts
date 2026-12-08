import { FileKind, KIND_META } from "../fileTypes";

/** Selo do tipo de arquivo: quadradinho colorido com a sigla (XLS, PPT, PDF...). */
export default function FileBadge({ kind, size = "md", link }: { kind?: string | null; size?: "sm" | "md" | "lg"; link?: boolean }) {
  const meta = KIND_META[(kind as FileKind) || "arquivo"] || KIND_META.arquivo;
  return (
    <span className={`fbadge ${size}`} style={{ ["--fc" as any]: meta.color }} title={meta.label + (link ? " no SharePoint" : "")} aria-label={meta.label}>
      <span className="fbadge-code">{meta.code}</span>
      {link && <span className="fbadge-link" aria-hidden="true" />}
    </span>
  );
}
