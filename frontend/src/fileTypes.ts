/* Tipos de arquivo: rótulo, sigla e cor usados nos selos. A detecção oficial é feita no servidor;
   esta versão serve para mostrar o tipo na hora em que o link é colado. */
export type FileKind = "excel" | "word" | "powerpoint" | "pdf" | "texto" | "loop" | "onenote" | "video" | "imagem"
  | "zip" | "email" | "pasta" | "pagina" | "lista" | "arquivo";

export const KIND_META: Record<FileKind, { label: string; code: string; color: string }> = {
  excel: { label: "Planilha Excel", code: "XLS", color: "#23C02E" },
  word: { label: "Documento Word", code: "DOC", color: "#0049FF" },
  powerpoint: { label: "Apresentação PowerPoint", code: "PPT", color: "#F46B06" },
  pdf: { label: "PDF", code: "PDF", color: "#D82749" },
  texto: { label: "Texto", code: "TXT", color: "#516D7F" },
  loop: { label: "Componente Loop", code: "LOOP", color: "#9836C6" },
  onenote: { label: "OneNote", code: "ONE", color: "#9836C6" },
  video: { label: "Vídeo", code: "VID", color: "#38C9EE" },
  imagem: { label: "Imagem", code: "IMG", color: "#516D7F" },
  zip: { label: "Arquivo compactado", code: "ZIP", color: "#8AA9B7" },
  email: { label: "E-mail", code: "MSG", color: "#38C9EE" },
  pasta: { label: "Pasta do SharePoint", code: "PASTA", color: "#516D7F" },
  pagina: { label: "Página do SharePoint", code: "WEB", color: "#38C9EE" },
  lista: { label: "Lista do SharePoint", code: "LISTA", color: "#38C9EE" },
  arquivo: { label: "Arquivo", code: "ARQ", color: "#516D7F" },
};

const EXT: Record<string, FileKind> = {
  ".xlsx": "excel", ".xlsm": "excel", ".xls": "excel", ".xlsb": "excel", ".csv": "excel", ".docx": "word", ".doc": "word", ".rtf": "word",
  ".pptx": "powerpoint", ".ppt": "powerpoint", ".ppsx": "powerpoint", ".pdf": "pdf", ".txt": "texto", ".md": "texto",
  ".loop": "loop", ".fluid": "loop", ".one": "onenote", ".mp4": "video", ".mov": "video", ".png": "imagem", ".jpg": "imagem",
  ".jpeg": "imagem", ".zip": "zip", ".msg": "email", ".eml": "email",
};
const SHARE: Record<string, FileKind> = { x: "excel", w: "word", p: "powerpoint", b: "pdf", f: "pasta", v: "video", i: "imagem", o: "onenote", u: "arquivo" };

export function kindFromName(name?: string | null): FileKind {
  const m = (name || "").trim().match(/(\.[A-Za-z0-9]{1,6})$/);
  return (m && EXT[m[1].toLowerCase()]) || "arquivo";
}

export type LinkPreview = { ok: true; kind: FileKind; name: string | null; host: string; onedrive: boolean } | { ok: false; error: string };

/** Prévia local do link. O servidor valida de novo antes de salvar. */
export function previewLink(raw: string): LinkPreview | null {
  const s = raw.trim();
  if (!s) return null;
  let u: URL;
  try { u = new URL(s); } catch { return { ok: false, error: "Isso não parece um link." }; }
  if (u.protocol !== "https:") return { ok: false, error: "Use um link que comece com https://." };
  const host = u.hostname.toLowerCase();
  if (!host.endsWith(".sharepoint.com")) return { ok: false, error: "Aceito apenas links do SharePoint ou OneDrive." };
  const path = safeDecode(u.pathname);
  let name: string | null = null;
  const p = new URLSearchParams(u.search);
  const fromParam = p.get("file") || p.get("id");
  if (fromParam) name = safeDecode(fromParam).replace(/\/+$/, "").split("/").pop() || null;
  if (!name) {
    const last = path.replace(/\/+$/, "").split("/").pop() || "";
    if (last.includes(".") && !last.toLowerCase().endsWith(".aspx")) name = last;
  }
  let kind = kindFromName(name);
  const code = u.pathname.match(/^\/:([a-z]):\//);
  if (kind === "arquivo" && code) kind = SHARE[code[1]] || "arquivo";
  const low = path.toLowerCase();
  if (kind === "arquivo" && !name) {
    if (low.includes("/forms/allitems.aspx")) kind = "pasta";
    else if (low.includes("/sitepages/")) kind = "pagina";
    else if (low.includes("/lists/")) kind = "lista";
  }
  return { ok: true, kind, name, host, onedrive: host.endsWith("-my.sharepoint.com") };
}

function safeDecode(s: string) {
  try { return decodeURIComponent(s); } catch { return s; }
}
