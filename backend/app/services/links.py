"""Links de SharePoint/OneDrive: validação segura e detecção do tipo de arquivo pela URL.

O Hub não baixa o conteúdo do link (isso exige integração com o Microsoft Graph e login Microsoft).
Ele guarda o link, identifica o tipo e indexa o título e o resumo escritos pela equipe."""
import os
import re
from urllib.parse import parse_qs, unquote, urlencode, urlparse, urlunparse

MAX_URL = 2000

# códigos dos links de compartilhamento: https://empresa.sharepoint.com/:x:/s/site/...
SHARE_CODE = {"x": "excel", "w": "word", "p": "powerpoint", "b": "pdf", "f": "pasta", "v": "video", "i": "imagem", "o": "onenote", "u": "arquivo"}
EXT_KIND = {
    ".xlsx": "excel", ".xlsm": "excel", ".xls": "excel", ".xlsb": "excel", ".csv": "excel",
    ".docx": "word", ".doc": "word", ".rtf": "word",
    ".pptx": "powerpoint", ".ppt": "powerpoint", ".ppsx": "powerpoint",
    ".pdf": "pdf", ".txt": "texto", ".md": "texto",
    ".loop": "loop", ".fluid": "loop", ".one": "onenote",
    ".mp4": "video", ".mov": "video", ".png": "imagem", ".jpg": "imagem", ".jpeg": "imagem",
    ".zip": "zip", ".msg": "email", ".eml": "email",
}
KIND_LABEL = {
    "excel": "Planilha Excel", "word": "Documento Word", "powerpoint": "Apresentação PowerPoint", "pdf": "PDF",
    "texto": "Texto", "loop": "Componente Loop", "onenote": "OneNote", "video": "Vídeo", "imagem": "Imagem",
    "zip": "Arquivo compactado", "email": "E-mail", "pasta": "Pasta do SharePoint", "pagina": "Página do SharePoint",
    "lista": "Lista do SharePoint", "arquivo": "Arquivo",
}
DROP_PARAMS = {"e", "web", "csf", "cid", "action", "mobileredirect", "defaultitemopen", "ct", "wdlor", "wdorigin", "at", "nav"}


def kind_from_name(name: str | None) -> tuple[str, str | None]:
    if not name:
        return "arquivo", None
    m = re.search(r"(\.[A-Za-z0-9]{1,6})$", name.strip())
    ext = m.group(1).lower() if m else None
    return EXT_KIND.get(ext or "", "arquivo"), ext


def _allowed_host(host: str) -> bool:
    tenant = os.getenv("SHAREPOINT_TENANT", "").strip().lower()
    if tenant:
        return host in {f"{tenant}.sharepoint.com", f"{tenant}-my.sharepoint.com"}
    return host.endswith(".sharepoint.com")


def parse_link(raw: str) -> dict:
    url = (raw or "").strip()
    if not url:
        return {"ok": False, "error": "Cole o link do SharePoint."}
    if len(url) > MAX_URL:
        return {"ok": False, "error": "Link muito longo."}
    if any(ord(c) < 32 for c in url):
        return {"ok": False, "error": "Link inválido."}
    try:
        u = urlparse(url)
    except ValueError:
        return {"ok": False, "error": "Link inválido."}
    host = (u.hostname or "").lower()
    if u.scheme != "https":
        return {"ok": False, "error": "Use um link que comece com https://."}
    if u.username or u.password or u.port not in (None, 443):
        return {"ok": False, "error": "Link inválido."}
    if not _allowed_host(host):
        tenant = os.getenv("SHAREPOINT_TENANT", "").strip()
        return {"ok": False, "error": f"Aceito apenas links do SharePoint ou OneDrive{' da ' + tenant if tenant else ''}."}

    path = unquote(u.path)
    q = {k.lower(): v for k, v in parse_qs(u.query).items()}
    name = None
    for key in ("file", "id"):
        if q.get(key):
            name = unquote(q[key][0]).rstrip("/").split("/")[-1]
            break
    if not name:
        last = path.rstrip("/").split("/")[-1]
        if "." in last and not last.lower().endswith(".aspx"):
            name = last

    kind, ext = kind_from_name(name)
    code = re.match(r"^/:([a-z]):/", u.path)
    if kind == "arquivo" and code:
        kind = SHARE_CODE.get(code.group(1), "arquivo")
    low = path.lower()
    if kind == "arquivo" and not ext:
        if "/forms/allitems.aspx" in low or "/_layouts/15/onedrive.aspx" in low:
            kind = "pasta"
        elif "/sitepages/" in low:
            kind = "pagina"
        elif "/lists/" in low:
            kind = "lista"

    clean_q = {k: v for k, v in parse_qs(u.query).items() if k.lower() not in DROP_PARAMS}
    normalized = urlunparse(("https", host, u.path.rstrip("/"), "", urlencode(clean_q, doseq=True), ""))
    title = re.sub(r"\.[A-Za-z0-9]{1,6}$", "", name).strip() if name else None
    return {"ok": True, "url": url, "normalized": normalized, "host": host, "kind": kind, "kind_label": KIND_LABEL[kind],
            "ext": ext, "name": name, "suggested_title": (title or None) and title[:255],
            "onedrive": host.endswith("-my.sharepoint.com")}
