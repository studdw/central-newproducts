"""Monitoramento regulatório e automações: execuções, agendamento seguro, eventos e lista monitorada."""
import hmac
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..audit import log
from ..db import get_db
from ..intel_models import DataSource, JobRun, MarketProduct, RegulatoryEvent, WatchItem
from ..models import User
from ..security import current_user, limiter, require_admin
from ..services import jobs
from ..services.normalize import company_key, substance_key
from ..textnorm import clean_text

router = APIRouter(prefix="/api/automations", tags=["automations"])
EVENT_LABEL = {"novo_registro": "Novo registro", "mudanca_status": "Mudança de situação", "cancelamento": "Cancelamento",
               "vencimento_proximo": "Vencimento próximo", "atualizacao": "Atualização"}


def _cron_token() -> str:
    return os.getenv("CRON_TOKEN", "").strip()


def _run_out(r: JobRun, names: dict) -> dict:
    dur = (r.finished_at - r.started_at).total_seconds() if r.finished_at and r.started_at else None
    return {"id": r.id, "job": r.job, "trigger": r.trigger, "status": r.status, "started_at": r.started_at, "finished_at": r.finished_at,
            "duration_s": round(dur, 1) if dur is not None else None, "processed": r.processed, "created": r.created, "updated": r.updated,
            "skipped": r.skipped, "errors": (r.errors or [])[:20], "error_count": len(r.errors or []), "message": r.message,
            "triggered_by": names.get(r.triggered_by)}


@router.get("/jobs")
def list_jobs(_: User = Depends(current_user), db: Session = Depends(get_db)):
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    scheduled = bool(_cron_token())
    out = []
    for code, spec in jobs.JOBS.items():
        last = db.query(JobRun).filter(JobRun.job == code).order_by(JobRun.started_at.desc()).first()
        out.append({"code": code, "name": spec["name"], "description": spec["desc"], "last_run": _run_out(last, names) if last else None,
                    "next_run": jobs.next_run(code, scheduled),
                    "schedule": f"Diário às {spec['hour']:02d}:00 (Brasília)" if scheduled else "Sem agendamento configurado: execução manual"})
    return {"jobs": out, "agendamento_configurado": scheduled}


@router.get("/runs")
def runs(job: str | None = Query(None, max_length=40), page: int = Query(1, ge=1, le=1000), _: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(JobRun)
    if job:
        q = q.filter(JobRun.job == job)
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    total = q.count()
    return {"total": total, "items": [_run_out(r, names) for r in q.order_by(JobRun.started_at.desc()).offset((page - 1) * 30).limit(30)]}


@router.post("/jobs/{job}/run", status_code=202)
def run_now(job: str, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if job not in jobs.JOBS:
        raise HTTPException(404, "Automação não encontrada.")
    if not limiter.hit(f"job:{job}", 6, 3600):
        raise HTTPException(429, "Muitas execuções seguidas desta automação. Aguarde.")
    try:
        r = jobs.start(db, job, "manual", admin.id)
    except ValueError as e:
        raise HTTPException(409, str(e))
    log(db, admin, "automation", r.id, "execução manual", label=jobs.JOBS[job]["name"])
    db.commit()
    jobs.execute_async(r.id)
    return {"run_id": r.id}


@router.post("/cron/{job}", status_code=202)
def cron(job: str, x_cron_token: str | None = Header(default=None), db: Session = Depends(get_db)):
    """Gatilho para agendador externo (Render Cron Job, n8n ou outro). Exige o cabeçalho X-Cron-Token."""
    token = _cron_token()
    if not token:
        raise HTTPException(404, "Agendamento não configurado.")
    if not x_cron_token or not hmac.compare_digest(x_cron_token, token):
        raise HTTPException(401, "Token inválido.")
    if job not in jobs.JOBS:
        raise HTTPException(404, "Automação não encontrada.")
    try:
        r = jobs.start(db, job, "agendado", None)
    except ValueError as e:
        raise HTTPException(409, str(e))
    jobs.execute_async(r.id)
    return {"run_id": r.id}


# ---------------------------------------------------------------- eventos regulatórios

@router.get("/events")
def events(kind: str | None = Query(None, max_length=30), pending: bool = False, days: int = Query(180, ge=1, le=3650),
           source: str | None = Query(None, max_length=40), page: int = Query(1, ge=1, le=1000),
           _: User = Depends(current_user), db: Session = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(days=days)
    q = db.query(RegulatoryEvent, MarketProduct).outerjoin(MarketProduct, MarketProduct.id == RegulatoryEvent.product_id) \
        .filter(RegulatoryEvent.detected_at >= since)
    if kind:
        q = q.filter(RegulatoryEvent.kind == kind)
    if pending:
        q = q.filter(RegulatoryEvent.acknowledged.is_(False))
    srcs = {s.id: s for s in db.query(DataSource)}
    if source:
        sid = next((i for i, s in srcs.items() if s.code == source), -1)
        q = q.filter(RegulatoryEvent.source_id == sid)
    total = q.count()
    rows = q.order_by(RegulatoryEvent.detected_at.desc()).offset((page - 1) * 50).limit(50).all()
    return {"total": total, "tipos": EVENT_LABEL,
            "items": [{"id": e.id, "kind": e.kind, "kind_label": EVENT_LABEL.get(e.kind, e.kind), "title": e.title, "old_value": e.old_value,
                       "new_value": e.new_value, "event_date": e.event_date, "detected_at": e.detected_at, "acknowledged": e.acknowledged,
                       "product_id": e.product_id, "product": p.brand_name if p else None,
                       "source": srcs[e.source_id].code if e.source_id in srcs else None, "run_id": e.run_id} for e, p in rows]}


class AckIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=200)


@router.post("/events/ack")
def ack(body: AckIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    n = db.query(RegulatoryEvent).filter(RegulatoryEvent.id.in_(body.ids), RegulatoryEvent.acknowledged.is_(False)) \
        .update({RegulatoryEvent.acknowledged: True, RegulatoryEvent.ack_by: user.id, RegulatoryEvent.ack_at: now}, synchronize_session=False)
    log(db, user, "regulatory_event", None, "ciência registrada", label=f"{n} evento(s)")
    db.commit()
    return {"updated": n}


# ---------------------------------------------------------------- lista monitorada

@router.get("/watchlist")
def watchlist(_: User = Depends(current_user), db: Session = Depends(get_db)):
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    return [{"id": w.id, "kind": w.kind, "value": w.value, "created_by": names.get(w.created_by), "created_at": w.created_at}
            for w in db.query(WatchItem).order_by(WatchItem.kind, WatchItem.value)]


class WatchIn(BaseModel):
    kind: str = Field(pattern="^(substancia|empresa)$")
    value: str = Field(min_length=2, max_length=200)


@router.post("/watchlist")
def add_watch(body: WatchIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    v = clean_text(body.value, 200) or ""
    key = substance_key(v) if body.kind == "substancia" else company_key(v)
    if not key:
        raise HTTPException(400, "Valor inválido.")
    if db.query(WatchItem).filter_by(kind=body.kind, value_norm=key).first():
        raise HTTPException(409, "Este item já está na lista monitorada.")
    if db.query(WatchItem).count() >= 300:
        raise HTTPException(400, "Limite de 300 itens monitorados atingido.")
    w = WatchItem(kind=body.kind, value=v, value_norm=key, created_by=user.id)
    db.add(w)
    db.flush()
    log(db, user, "watch_item", w.id, "inclusão", label=f"{body.kind}: {v}")
    db.commit()
    return {"id": w.id}


@router.delete("/watchlist/{wid}")
def del_watch(wid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    w = db.get(WatchItem, wid)
    if not w:
        raise HTTPException(404, "Item não encontrado.")
    log(db, user, "watch_item", w.id, "remoção", label=f"{w.kind}: {w.value}")
    db.delete(w)
    db.commit()
    return {"ok": True}
