"""Assistente: perguntas, feedback e treinamento."""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

import json
import logging

from ..assistant_models import AssistantLog, AssistantTerm
from ..audit import log
from ..db import get_db
from ..models import User
from ..schemas import SearchIn
from ..security import current_user, limiter, require_admin
from ..services.nlu import get_brain, invalidate
from ..services.smartsearch import answer
from ..textnorm import clean_text, norm

router = APIRouter(prefix="/api/assistant", tags=["assistant"])
KINDS = {"sinonimo", "gatilho", "exemplo"}
LOW_CONF = 55


def snapshot(res: dict) -> dict:
    """Cópia enxuta da resposta para revisão posterior (limita tamanho no banco)."""
    blocks = []
    for b in res.get("blocks", [])[:12]:
        b = dict(b)
        if isinstance(b.get("rows"), list):
            b["rows"] = b["rows"][:40]
        if isinstance(b.get("links"), list):
            b["links"] = b["links"][:40]
        blocks.append(b)
    data = {
        "intent": res.get("intent"), "intent_label": res.get("intent_label"), "confidence": res.get("confidence"),
        "filters": res.get("filters", {}), "corrections": res.get("corrections", []), "blocks": blocks,
        "assets": res.get("assets", [])[:30], "documents": res.get("documents", [])[:10],
        "suggestions": res.get("suggestions", [])[:8], "result_count": res.get("result_count", 0),
    }
    # datas e outros tipos viram texto, para o banco conseguir gravar como JSON
    return json.loads(json.dumps(data, default=str))

@router.post("")
def ask(body: SearchIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not limiter.hit(f"ask:{user.id}", 60, 60):
        raise HTTPException(429, "Muitas perguntas em sequência. Aguarde um minuto.")
    res = answer(db, body.q, body.specialty)
    try:
        entry = AssistantLog(user_id=user.id, question=body.q[:300], question_norm=norm(body.q)[:400], intent=res["intent"],
                             confidence=res["confidence"], filters=json.loads(json.dumps(res["filters"], default=str)),
                             result_count=res["result_count"], answer=snapshot(res))
        db.add(entry)
        db.commit()
        res["log_id"] = entry.id
    except Exception:
        db.rollback()
        logging.getLogger("nph").exception("Falha ao registrar pergunta do assistente")
    return res


class FeedbackIn(BaseModel):
    log_id: int
    useful: bool
    comment: str | None = Field(default=None, max_length=1000)


@router.post("/feedback")
def feedback(body: FeedbackIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    e = db.get(AssistantLog, body.log_id)
    if not e or e.user_id != user.id:
        raise HTTPException(404, "Pergunta não encontrada.")
    e.useful = body.useful
    e.comment = clean_text(body.comment, 1000)
    e.reviewed = False
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- treinamento (administradores)

@router.get("/training/intents")
def intents(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    b = get_brain(db)
    return [{"name": k, "label": v["label"], "triggers": v["triggers"][:200]} for k, v in b.intents.items()]


@router.get("/training/stats")
def stats(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(days=30)
    base = db.query(AssistantLog).filter(AssistantLog.at >= since)
    total = base.count()
    empty = base.filter(AssistantLog.result_count == 0).count()
    rated = base.filter(AssistantLog.useful.isnot(None)).count()
    useful = base.filter(AssistantLog.useful.is_(True)).count()
    low = base.filter(AssistantLog.confidence < LOW_CONF).count()
    by_intent = dict(db.query(AssistantLog.intent, func.count()).filter(AssistantLog.at >= since).group_by(AssistantLog.intent).all())
    pending = db.query(AssistantLog).filter(AssistantLog.reviewed.is_(False),
                                            (AssistantLog.result_count == 0) | (AssistantLog.useful.is_(False)) | (AssistantLog.confidence < LOW_CONF)).count()
    return {"total": total, "empty": empty, "rated": rated, "useful": useful, "low_confidence": low,
            "pending_review": pending, "by_intent": by_intent, "terms": db.query(AssistantTerm).count()}


@router.get("/training/logs")
def logs(filter: str = Query("pendentes", pattern="^(pendentes|sem_resultado|nao_ajudou|ajudou|baixa_confianca|todas)$"),
         q: str | None = Query(None, max_length=200),
         page: int = Query(1, ge=1, le=2000), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = db.query(AssistantLog)
    if filter == "pendentes":
        query = query.filter(AssistantLog.reviewed.is_(False),
                             (AssistantLog.result_count == 0) | (AssistantLog.useful.is_(False)) | (AssistantLog.confidence < LOW_CONF))
    elif filter == "sem_resultado":
        query = query.filter(AssistantLog.result_count == 0)
    elif filter == "nao_ajudou":
        query = query.filter(AssistantLog.useful.is_(False))
    elif filter == "ajudou":
        query = query.filter(AssistantLog.useful.is_(True))
    elif filter == "baixa_confianca":
        query = query.filter(AssistantLog.confidence < LOW_CONF)
    if q:
        for t in norm(q).split()[:5]:
            query = query.filter(AssistantLog.question_norm.like(f"%{t}%"))
    total = query.count()
    rows = query.order_by(AssistantLog.at.desc()).offset((page - 1) * 50).limit(50).all()
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    return {"total": total, "page": page, "items": [{"id": r.id, "at": r.at, "user": names.get(r.user_id), "question": r.question,
                                                     "intent": r.intent, "confidence": r.confidence, "filters": r.filters,
                                                     "result_count": r.result_count, "useful": r.useful, "comment": r.comment,
                                                     "reviewed": r.reviewed, "has_answer": r.answer is not None} for r in rows]}


@router.get("/training/logs/{log_id}")
def log_detail(log_id: int, rerun: bool = False, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Pergunta com a resposta que a pessoa viu. Com rerun=true, também mostra como o assistente responderia hoje."""
    e = db.get(AssistantLog, log_id)
    if not e:
        raise HTTPException(404, "Pergunta não encontrada.")
    user = db.get(User, e.user_id) if e.user_id else None
    out = {"id": e.id, "at": e.at, "user": user.name if user else None, "question": e.question, "intent": e.intent,
           "confidence": e.confidence, "filters": e.filters, "result_count": e.result_count, "useful": e.useful,
           "comment": e.comment, "reviewed": e.reviewed, "answer": e.answer, "current": None}
    if rerun:
        out["current"] = snapshot(answer(db, e.question, None))
    return out


@router.post("/training/logs/{log_id}/reviewed")
def mark_reviewed(log_id: int, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    e = db.get(AssistantLog, log_id)
    if not e:
        raise HTTPException(404, "Pergunta não encontrada.")
    e.reviewed = True
    db.commit()
    return {"ok": True}


@router.get("/training/terms")
def list_terms(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    return [{"id": t.id, "kind": t.kind, "phrase": t.phrase, "target": t.target, "created_at": t.created_at,
             "created_by": names.get(t.created_by)} for t in db.query(AssistantTerm).order_by(AssistantTerm.created_at.desc()).limit(2000)]


class TermIn(BaseModel):
    kind: str
    phrase: str = Field(min_length=2, max_length=300)
    target: str = Field(min_length=2, max_length=120)
    log_id: int | None = None


@router.post("/training/terms")
def add_term(body: TermIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if body.kind not in KINDS:
        raise HTTPException(400, "Tipo inválido.")
    phrase = clean_text(body.phrase, 300) or ""
    target = clean_text(body.target, 120) or ""
    if len(norm(phrase)) < 2:
        raise HTTPException(400, "Escreva o termo ou a pergunta.")
    if body.kind in ("gatilho", "exemplo") and target not in get_brain(db).intents:
        raise HTTPException(400, "Intenção inválida.")
    dup = db.query(AssistantTerm).filter(AssistantTerm.kind == body.kind, AssistantTerm.target == target).all()
    if any(norm(t.phrase) == norm(phrase) for t in dup):
        raise HTTPException(409, "Esse termo já foi ensinado.")
    t = AssistantTerm(kind=body.kind, phrase=phrase, target=target, created_by=admin.id)
    db.add(t)
    if body.log_id:
        e = db.get(AssistantLog, body.log_id)
        if e:
            e.reviewed = True
    log(db, admin, "assistant", None, "treinamento", label=f"{body.kind}: {phrase}", new=target)
    db.commit()
    invalidate()
    return {"id": t.id}


@router.delete("/training/terms/{term_id}")
def del_term(term_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    t = db.get(AssistantTerm, term_id)
    if not t:
        raise HTTPException(404, "Termo não encontrado.")
    log(db, admin, "assistant", None, "treinamento removido", label=f"{t.kind}: {t.phrase}", old=t.target)
    db.delete(t)
    db.commit()
    invalidate()
    return {"ok": True}


@router.post("/training/test")
def test(body: SearchIn, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Mostra como o assistente entende e responde uma pergunta, sem registrar no histórico."""
    res = answer(db, body.q, body.specialty)
    from ..services.nlu import get_vocab, parse
    p = parse(body.q, get_brain(db), get_vocab(db), body.specialty)
    return {"intent": res["intent"], "intent_label": res["intent_label"], "confidence": res["confidence"], "scores": p.scores,
            "filters": res["filters"], "corrections": res["corrections"], "result_count": res["result_count"], "normalized": p.text,
            "answer": snapshot(res)}
