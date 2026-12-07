import os

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, joinedload

from ..audit import log
from ..db import get_db
from ..models import Asset, DocChunk, Document, Specialty, User
from ..security import current_user
from ..services.files import ALLOWED, chunk, extract_text, read_upload, store, stored_path
from ..textnorm import clean_text, norm

router = APIRouter(prefix="/api/documents", tags=["documents"])


def _out(d: Document, names: dict | None = None) -> dict:
    return {"id": d.id, "title": d.title, "original_name": d.original_name, "size_bytes": d.size_bytes,
            "specialty": d.specialty.name if d.specialty else None, "specialty_id": d.specialty_id,
            "asset_id": d.asset_id, "chunk_count": d.chunk_count, "extraction_note": d.extraction_note,
            "created_at": d.created_at, "uploaded_by": (names or {}).get(d.uploaded_by)}


@router.get("")
def list_docs(specialty: str | None = Query(None, max_length=20), q: str | None = Query(None, max_length=200),
              _: User = Depends(current_user), db: Session = Depends(get_db)):
    query = db.query(Document).options(joinedload(Document.specialty))
    if specialty:
        query = query.join(Specialty, Specialty.id == Document.specialty_id).filter(Specialty.code == specialty)
    if q:
        query = query.filter(Document.title.ilike(f"%{q.replace('%', '').replace('_', '')}%"))
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    return [_out(d, names) for d in query.order_by(Document.created_at.desc()).limit(500)]


@router.post("")
async def upload(file: UploadFile = File(...), title: str = Form("", max_length=255),
                 specialty_id: int | None = Form(None), asset_id: int | None = Form(None),
                 user: User = Depends(current_user), db: Session = Depends(get_db)):
    if specialty_id is not None and not db.get(Specialty, specialty_id):
        raise HTTPException(400, "Especialidade inválida.")
    if asset_id is not None and not db.get(Asset, asset_id):
        raise HTTPException(400, "Ativo inválido.")
    data, name, ext = await read_upload(file)
    stored, sha = store(data, ext)
    dup = db.query(Document).filter(Document.sha256 == sha).first()
    if dup:
        os.remove(stored_path(stored))
        raise HTTPException(409, f"Este arquivo já foi enviado como \"{dup.title}\".")
    doc = Document(title=clean_text(title, 255) or name, original_name=name, stored_name=stored, mime=ALLOWED[ext],
                   size_bytes=len(data), sha256=sha, specialty_id=specialty_id, asset_id=asset_id, uploaded_by=user.id)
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


@router.get("/{doc_id}/download")
def download(doc_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    d = db.get(Document, doc_id)
    if not d:
        raise HTTPException(404, "Documento não encontrado.")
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
        raise HTTPException(403, "Somente quem enviou ou um administrador pode excluir.")
    path = stored_path(d.stored_name)
    db.query(DocChunk).filter(DocChunk.document_id == d.id).delete()
    log(db, user, "document", d.id, "exclusão", label=d.title)
    db.delete(d)
    db.commit()
    if os.path.exists(path):
        os.remove(path)
    return {"ok": True}
