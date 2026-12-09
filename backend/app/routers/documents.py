import hashlib
import os
import secrets

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from ..audit import log
from ..db import get_db
from ..models import Asset, DocChunk, Document, Specialty, User
from ..security import current_user
from ..services.files import ALLOWED, chunk, extract_text, read_upload, store, stored_path
from ..services.links import KIND_LABEL, kind_from_name, parse_link
from ..textnorm import clean_text, norm

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _kind(d: Document) -> str:
    return d.file_kind or kind_from_name(d.original_name)[0]


def _out(d: Document, names: dict | None = None) -> dict:
    k = _kind(d)
    return {"id": d.id, "title": d.title, "original_name": d.original_name, "size_bytes": d.size_bytes,
            "specialty": d.specialty.name if d.specialty else None, "specialty_id": d.specialty_id,
            "asset_id": d.asset_id, "chunk_count": d.chunk_count, "extraction_note": d.extraction_note,
            "source_type": d.source_type or "file", "url": d.url if d.source_type == "link" else None,
            "file_kind": k, "kind_label": KIND_LABEL.get(k, "Arquivo"), "notes": d.notes,
            "created_at": d.created_at, "uploaded_by": (names or {}).get(d.uploaded_by)}


def _check_refs(db: Session, specialty_id: int | None, asset_id: int | None) -> None:
    if specialty_id is not None and not db.get(Specialty, specialty_id):
        raise HTTPException(400, "Especialidade inválida.")
    if asset_id is not None and not db.get(Asset, asset_id):
        raise HTTPException(400, "Ativo inválido.")


def _index_link(db: Session, d: Document) -> None:
    """Links não têm conteúdo baixado: o que fica pesquisável é o título e o resumo escrito pela equipe."""
    db.query(DocChunk).filter(DocChunk.document_id == d.id).delete()
    text = d.title + (f"\n{d.notes}" if d.notes else "")
    pieces = chunk([("Resumo do link", text)])
    for i, (loc, t) in enumerate(pieces):
        db.add(DocChunk(document_id=d.id, idx=i, location=loc[:80], text=t, text_norm=norm(t)))
    d.chunk_count = len(pieces)
    d.extraction_note = None if d.notes else "Só o título é pesquisável. Adicione um resumo ou os trechos importantes."


@router.get("")
def list_docs(specialty: str | None = Query(None, max_length=20), q: str | None = Query(None, max_length=200),
              source: str | None = Query(None, pattern="^(file|link)$"),
              _: User = Depends(current_user), db: Session = Depends(get_db)):
    query = db.query(Document).options(joinedload(Document.specialty))
    if specialty:
        query = query.join(Specialty, Specialty.id == Document.specialty_id).filter(Specialty.code == specialty)
    if source:
        query = query.filter(Document.source_type == source)
    if q:
        query = query.filter(Document.title.ilike(f"%{q.replace('%', '').replace('_', '')}%"))
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    return [_out(d, names) for d in query.order_by(Document.created_at.desc()).limit(500)]


@router.post("")
async def upload(file: UploadFile = File(...), title: str = Form("", max_length=255),
                 specialty_id: int | None = Form(None), asset_id: int | None = Form(None),
                 user: User = Depends(current_user), db: Session = Depends(get_db)):
    _check_refs(db, specialty_id, asset_id)
    data, name, ext = await read_upload(file)
    stored, sha = store(data, ext)
    dup = db.query(Document).filter(Document.sha256 == sha).first()
    if dup:
        os.remove(stored_path(stored))
        raise HTTPException(409, f"Este arquivo já foi enviado como \"{dup.title}\".")
    doc = Document(title=clean_text(title, 255) or name, original_name=name, stored_name=stored, mime=ALLOWED[ext],
                   size_bytes=len(data), sha256=sha, specialty_id=specialty_id, asset_id=asset_id, uploaded_by=user.id,
                   source_type="file", file_kind=kind_from_name(name)[0])
    db.add(doc)
    db.flush()
    try:
        pieces = chunk(extract_text(data, ext))
        for i, (loc, text) in enumerate(pieces):
            db.add(DocChunk(document_id=doc.id, idx=i, location=loc[:80], text=text, text_norm=norm(text)))
        doc.chunk_count = len(pieces)
        if not pieces:
            doc.extraction_note = "Nenhum texto encontrado. Arquivos escaneados precisam de OCR."
    except Exception:
        doc.extraction_note = "Não foi possível ler o conteúdo. O arquivo ficou salvo, mas não aparece na busca."
    log(db, user, "document", doc.id, "envio", label=doc.title)
    db.commit()
    db.refresh(doc)
    return _out(doc)


# ---------------------------------------------------------------- links do SharePoint

class LinkCheckIn(BaseModel):
    url: str = Field(max_length=2000)


@router.post("/link/check")
def check_link(body: LinkCheckIn, _: User = Depends(current_user), db: Session = Depends(get_db)):
    """Valida o link e devolve o tipo detectado, sem salvar."""
    info = parse_link(body.url)
    if info["ok"]:
        dup = db.query(Document).filter(Document.sha256 == hashlib.sha256(info["normalized"].encode()).hexdigest()).first()
        info["duplicate_of"] = dup.title if dup else None
    return info


class LinkIn(BaseModel):
    url: str = Field(max_length=2000)
    title: str = Field(default="", max_length=255)
    specialty_id: int | None = None
    asset_id: int | None = None
    notes: str | None = Field(default=None, max_length=20000)


@router.post("/link")
def add_link(body: LinkIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    info = parse_link(body.url)
    if not info["ok"]:
        raise HTTPException(400, info["error"])
    _check_refs(db, body.specialty_id, body.asset_id)
    sha = hashlib.sha256(info["normalized"].encode()).hexdigest()
    dup = db.query(Document).filter(Document.sha256 == sha).first()
    if dup:
        raise HTTPException(409, f"Este link já foi adicionado como \"{dup.title}\".")
    title = clean_text(body.title, 255) or info["suggested_title"]
    if not title:
        raise HTTPException(400, "Dê um título ao documento. Links de compartilhamento não trazem o nome do arquivo.")
    doc = Document(title=title, original_name=(info["name"] or title)[:255], stored_name=f"link-{secrets.token_hex(16)}",
                   mime="text/uri-list", size_bytes=0, sha256=sha, specialty_id=body.specialty_id, asset_id=body.asset_id,
                   uploaded_by=user.id, source_type="link", url=info["url"], file_kind=info["kind"],
                   notes=clean_text(body.notes, 20000))
    db.add(doc)
    db.flush()
    _index_link(db, doc)
    log(db, user, "document", doc.id, "link adicionado", label=doc.title, new=info["kind_label"])
    db.commit()
    db.refresh(doc)
    return _out(doc)


class DocUpdateIn(BaseModel):
    title: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None, max_length=20000)
    specialty_id: int | None = None


@router.patch("/{doc_id}")
def update_doc(doc_id: int, body: DocUpdateIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    d = db.get(Document, doc_id)
    if not d:
        raise HTTPException(404, "Documento não encontrado.")
    data = body.model_dump(exclude_unset=True)
    if "specialty_id" in data:
        _check_refs(db, data["specialty_id"], None)
        d.specialty_id = data["specialty_id"]
    if "title" in data:
        t = clean_text(data["title"], 255)
        if not t:
            raise HTTPException(400, "O título não pode ficar vazio.")
        d.title = t
    if "notes" in data:
        d.notes = clean_text(data["notes"], 20000)
    if d.source_type == "link":
        _index_link(db, d)
    log(db, user, "document", d.id, "alteração", label=d.title)
    db.commit()
    db.refresh(d)
    return _out(d)


@router.get("/{doc_id}/download")
def download(doc_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    d = db.get(Document, doc_id)
    if not d:
        raise HTTPException(404, "Documento não encontrado.")
    if d.source_type == "link":
        raise HTTPException(400, "Este documento é um link do SharePoint. Abra pelo botão Abrir.")
    path = stored_path(d.stored_name)
    if not os.path.exists(path):
        raise HTTPException(404, "Arquivo não está mais disponível no armazenamento.")
    return FileResponse(path, media_type="application/octet-stream", filename=d.original_name,
                        headers={"X-Content-Type-Options": "nosniff"})


@router.delete("/{doc_id}")
def delete(doc_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    d = db.get(Document, doc_id)
    if not d:
        raise HTTPException(404, "Documento não encontrado.")
    if user.role != "admin" and d.uploaded_by != user.id:
        raise HTTPException(403, "Somente quem adicionou ou um administrador pode excluir.")
    path = stored_path(d.stored_name) if d.source_type != "link" else None
    db.query(DocChunk).filter(DocChunk.document_id == d.id).delete()
    log(db, user, "document", d.id, "exclusão", label=d.title)
    db.delete(d)
    db.commit()
    if path and os.path.exists(path):
        os.remove(path)
    return {"ok": True}
