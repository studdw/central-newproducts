"""Validacao de uploads e extracao de texto para a busca."""
import hashlib
import io
import os
import re
import secrets
import zipfile

from fastapi import HTTPException, UploadFile

from ..config import get_settings

ALLOWED = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
    ".csv": "text/csv",
    ".txt": "text/plain",
}
OOXML_MARK = {".docx": "word/", ".pptx": "ppt/", ".xlsx": "xl/", ".xlsm": "xl/"}
MAX_UNZIPPED = 400 * 1024 * 1024


def safe_filename(name: str) -> str:
    base = os.path.basename(name or "arquivo")
    base = re.sub(r"[^\w.\- ()À-ÿ]", "_", base).strip(" .")
    return (base or "arquivo")[:180]


async def read_upload(file: UploadFile, allowed_ext: set[str] | None = None) -> tuple[bytes, str, str]:
    s = get_settings()
    name = safe_filename(file.filename or "")
    ext = os.path.splitext(name)[1].lower()
    allowed = allowed_ext or set(ALLOWED)
    if ext not in allowed:
        raise HTTPException(400, f"Formato não permitido. Use: {', '.join(sorted(allowed))}")
    limit = s.max_upload_mb * 1024 * 1024
    buf = io.BytesIO()
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        buf.write(chunk)
        if buf.tell() > limit:
            raise HTTPException(413, f"Arquivo maior que {s.max_upload_mb} MB.")
    data = buf.getvalue()
    if not data:
        raise HTTPException(400, "Arquivo vazio.")
    validate_content(data, ext)
    return data, name, ext


def validate_content(data: bytes, ext: str) -> None:
    if ext == ".pdf":
        if not data[:1024].lstrip().startswith(b"%PDF"):
            raise HTTPException(400, "O conteúdo não corresponde a um PDF.")
    elif ext in OOXML_MARK:
        if not data.startswith(b"PK\x03\x04"):
            raise HTTPException(400, "O conteúdo não corresponde a um arquivo Office.")
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                names = z.namelist()
                total = sum(i.file_size for i in z.infolist())
        except zipfile.BadZipFile:
            raise HTTPException(400, "Arquivo Office corrompido.")
        if "[Content_Types].xml" not in names or not any(n.startswith(OOXML_MARK[ext]) for n in names):
            raise HTTPException(400, "O conteúdo não corresponde à extensão do arquivo.")
        if total > MAX_UNZIPPED:
            raise HTTPException(400, "Arquivo muito grande depois de descompactado.")
    elif ext in (".csv", ".txt"):
        if b"\x00" in data[:4096]:
            raise HTTPException(400, "Arquivo de texto inválido.")


def store(data: bytes, ext: str) -> tuple[str, str]:
    s = get_settings()
    folder = os.path.join(s.upload_dir, "docs")
    os.makedirs(folder, exist_ok=True)
    stored = secrets.token_hex(16) + ext
    path = os.path.join(folder, stored)
    with open(path, "wb") as f:
        f.write(data)
    return stored, hashlib.sha256(data).hexdigest()


def stored_path(stored_name: str) -> str:
    if not re.fullmatch(r"[0-9a-f]{32}\.[a-z]{3,4}", stored_name):
        raise HTTPException(404, "Arquivo não encontrado.")
    return os.path.join(get_settings().upload_dir, "docs", stored_name)


# ---------- extracao ----------
def _decode_text(data: bytes) -> str:
    for enc in ("utf-8-sig", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return ""


def extract_text(data: bytes, ext: str) -> list[tuple[str, str]]:
    """Retorna lista de (localizacao, texto)."""
    out: list[tuple[str, str]] = []
    bio = io.BytesIO(data)
    if ext == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(bio)
        for i, page in enumerate(reader.pages[:400]):
            out.append((f"Página {i + 1}", page.extract_text() or ""))
    elif ext == ".docx":
        import docx
        d = docx.Document(bio)
        buf, section = [], "Documento"
        for p in d.paragraphs:
            t = p.text.strip()
            if not t:
                continue
            if p.style is not None and p.style.name.lower().startswith(("heading", "título")):
                if buf:
                    out.append((section, "\n".join(buf)))
                    buf = []
                section = t[:70]
            buf.append(t)
        if buf:
            out.append((section, "\n".join(buf)))
        for ti, table in enumerate(d.tables[:200]):
            rows = [" | ".join(c.text.strip() for c in r.cells) for r in table.rows]
            out.append((f"Tabela {ti + 1}", "\n".join(rows)))
    elif ext == ".pptx":
        from pptx import Presentation
        prs = Presentation(bio)
        for i, slide in enumerate(prs.slides):
            texts = []
            for shape in slide.shapes:
                if shape.has_text_frame:
                    texts.append(shape.text_frame.text)
                if getattr(shape, "has_table", False) and shape.has_table:
                    for r in shape.table.rows:
                        texts.append(" | ".join(c.text for c in r.cells))
            if slide.has_notes_slide:
                texts.append(slide.notes_slide.notes_text_frame.text)
            out.append((f"Slide {i + 1}", "\n".join(t for t in texts if t.strip())))
    elif ext in (".xlsx", ".xlsm"):
        from openpyxl import load_workbook
        wb = load_workbook(bio, read_only=True, data_only=True)
        for ws in wb.worksheets[:40]:
            lines = []
            for r_i, row in enumerate(ws.iter_rows(values_only=True)):
                if r_i >= 3000:
                    break
                vals = [str(v).strip() for v in row[:60] if v not in (None, "")]
                if vals:
                    lines.append(" | ".join(vals))
            out.append((f"Aba {ws.title}"[:80], "\n".join(lines)))
        wb.close()
    else:
        out.append(("Texto", _decode_text(data)))
    return out


def chunk(sections: list[tuple[str, str]], size: int = 1100, overlap: int = 150, max_chunks: int = 4000):
    res = []
    for loc, text in sections:
        text = re.sub(r"[ \t]+", " ", text or "").strip()
        if not text:
            continue
        start = 0
        while start < len(text) and len(res) < max_chunks:
            piece = text[start:start + size]
            if start + size < len(text):
                cut = max(piece.rfind("\n"), piece.rfind(". "))
                if cut > size * 0.5:
                    piece = piece[:cut + 1]
            res.append((loc, piece.strip()))
            if start + len(piece) >= len(text):
                break
            start += max(len(piece) - overlap, 1)
    return res
