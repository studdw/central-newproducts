from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from ..audit import log
from ..constants import ASSET_FIELDS, PHASES
from ..db import get_db
from ..models import Asset, AuditLog, CompetitiveEvent, Document, FVSummary, Specialty, User
from ..schemas import AssetCreate, AssetUpdate, EventIn, FVIn
from ..security import current_user, require_admin
from ..services.assets import refresh_derived, summary, to_dict, user_names
from ..textnorm import norm

router = APIRouter(prefix="/api/assets", tags=["assets"])


def _get(db: Session, asset_id: int) -> Asset:
    a = db.query(Asset).options(joinedload(Asset.specialty)).filter(Asset.id == asset_id).first()
    if not a:
        raise HTTPException(404, "Ativo não encontrado.")
    return a


def filtered(db: Session, specialty: str | None, phase: str | None, priority: str | None, q: str | None,
             territory: str | None = None, owner: str | None = None):
    query = db.query(Asset).options(joinedload(Asset.specialty))
    if specialty:
        query = query.join(Specialty).filter(Specialty.code == specialty)
    if phase:
        query = query.filter(Asset.libbs_phase == phase)
    if priority:
        query = query.filter(Asset.priority == priority)
    if territory:
        query = query.filter(Asset.territory == territory)
    if owner:
        query = query.filter(Asset.owner == owner)
    if q:
        for t in norm(q).split()[:6]:
            query = query.filter(Asset.search_blob.like(f"%{t}%"))
    return query


@router.get("")
def list_assets(specialty: str | None = Query(None, max_length=20), phase: str | None = Query(None, max_length=40),
                priority: str | None = Query(None, max_length=20), q: str | None = Query(None, max_length=200),
                territory: str | None = Query(None, max_length=150), owner: str | None = Query(None, max_length=120),
                sort: str = Query("updated", pattern="^(updated|name|phase|priority)$"),
                page: int = Query(1, ge=1, le=10000), size: int = Query(50, ge=1, le=500),
                _: User = Depends(current_user), db: Session = Depends(get_db)):
    query = filtered(db, specialty, phase, priority, q, territory, owner)
    total = query.count()
    order = {"updated": Asset.updated_at.desc(), "name": Asset.name.asc(),
             "phase": Asset.libbs_phase.asc(), "priority": Asset.priority.asc()}[sort]
    items = query.order_by(order, Asset.id.desc()).offset((page - 1) * size).limit(size).all()
    return {"total": total, "page": page, "size": size, "items": [summary(a) for a in items]}


@router.get("/pipeline")
def pipeline(specialty: str | None = Query(None, max_length=20), q: str | None = Query(None, max_length=200),
             priority: str | None = Query(None, max_length=20),
             _: User = Depends(current_user), db: Session = Depends(get_db)):
    items = filtered(db, specialty, None, priority, q).order_by(Asset.priority.asc(), Asset.name.asc()).limit(3000).all()
    cols = {p: [] for p in PHASES}
    for a in items:
        cols.setdefault(a.libbs_phase, []).append(summary(a))
    return {"phases": PHASES, "columns": cols}


@router.get("/facets")
def facets(_: User = Depends(current_user), db: Session = Depends(get_db)):
    terr = db.query(Specialty.code, Asset.territory, func.count()).join(Asset.specialty).filter(
        Asset.territory.isnot(None)).group_by(Specialty.code, Asset.territory).all()
    owners = [o for (o,) in db.query(Asset.owner).filter(Asset.owner.isnot(None)).distinct().order_by(Asset.owner).limit(300)]
    out: dict[str, list] = {}
    for code, t, n in terr:
        out.setdefault(code, []).append({"name": t, "count": n})
    for v in out.values():
        v.sort(key=lambda x: -x["count"])
    return {"territories": out, "owners": owners}


@router.post("")
def create_asset(body: AssetCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sp = db.get(Specialty, body.specialty_id)
    if not sp:
        raise HTTPException(400, "Especialidade inválida.")
    data = body.model_dump(exclude_unset=False)
    a = Asset(**{k: v for k, v in data.items() if k in ASSET_FIELDS or k == "specialty_id"})
    a.libbs_phase = a.libbs_phase or "Wish list"
    a.created_by = a.updated_by = user.id
    a.source = "Cadastro manual"
    a.specialty = sp
    refresh_derived(a, sp)
    dup = db.query(Asset).filter(Asset.dedupe_key == a.dedupe_key).first()
    if dup and norm(a.molecule or a.name):
        raise HTTPException(409, f"Já existe um ativo igual nesta especialidade: {dup.name} (ID {dup.id}).")
    db.add(a)
    db.flush()
    log(db, user, "asset", a.id, "criação", label=a.name)
    db.commit()
    return to_dict(a)


@router.get("/{asset_id}")
def get_asset(asset_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _get(db, asset_id)
    names = user_names(db)
    d = to_dict(a, names)
    d["events"] = [_ev(e) for e in sorted(a.events, key=lambda e: (e.event_date or date.min), reverse=True)]
    d["fv"] = _fv(a.fv) if a.fv else None
    d["documents"] = [{"id": doc.id, "title": doc.title, "created_at": doc.created_at, "size_bytes": doc.size_bytes}
                      for doc in db.query(Document).filter(Document.asset_id == a.id).order_by(Document.created_at.desc())]
    d["history"] = [_hist(h) for h in db.query(AuditLog).filter(AuditLog.entity == "asset", AuditLog.entity_id == a.id)
                    .order_by(AuditLog.at.desc()).limit(200)]
    d["created_by_name"] = names.get(a.created_by) if a.created_by else None
    return d


@router.patch("/{asset_id}")
def update_asset(asset_id: int, body: AssetUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _get(db, asset_id)
    if body.version != a.version:
        raise HTTPException(409, "Este ativo foi alterado por outra pessoa enquanto você editava. Recarregue para ver a versão atual.")
    data = body.model_dump(exclude_unset=True)
    data.pop("version", None)
    if "name" in data and not data["name"]:
        raise HTTPException(400, "O nome do projeto é obrigatório.")
    if "specialty_id" in data:
        if data["specialty_id"] is None or not db.get(Specialty, data["specialty_id"]):
            raise HTTPException(400, "Especialidade inválida.")
    if "libbs_phase" in data and not data["libbs_phase"]:
        data["libbs_phase"] = "Wish list"
    changed = False
    for k, v in data.items():
        if k not in ASSET_FIELDS and k != "specialty_id":
            continue
        old = getattr(a, k)
        if old != v:
            log(db, user, "asset", a.id, "alteração", label=a.name, field=ASSET_FIELDS.get(k, "Especialidade"), old=old, new=v)
            setattr(a, k, v)
            changed = True
    if changed:
        a.version += 1
        a.updated_at = datetime.now(timezone.utc)
        a.updated_by = user.id
        db.flush()
        db.refresh(a)
        refresh_derived(a)
    db.commit()
    return to_dict(a, user_names(db))


@router.delete("/{asset_id}")
def delete_asset(asset_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    a = _get(db, asset_id)
    log(db, admin, "asset", a.id, "exclusão", label=a.name)
    db.delete(a)
    db.commit()
    return {"ok": True}


def _ev(e: CompetitiveEvent) -> dict:
    return {"id": e.id, "kind": e.kind, "company": e.company, "category": e.category,
            "event_date": e.event_date.isoformat() if e.event_date else None,
            "description": e.description, "source": e.source, "created_at": e.created_at}


def _touch(a: Asset, user: User):
    a.updated_at = datetime.now(timezone.utc)
    a.updated_by = user.id


@router.post("/{asset_id}/events")
def add_event(asset_id: int, body: EventIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _get(db, asset_id)
    e = CompetitiveEvent(asset_id=a.id, created_by=user.id, **body.model_dump())
    db.add(e)
    _touch(a, user)
    log(db, user, "asset", a.id, "evento competitivo", label=a.name, new=f"{e.kind} · {e.company or ''}")
    db.commit()
    return _ev(e)


@router.delete("/{asset_id}/events/{event_id}")
def del_event(asset_id: int, event_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    e = db.get(CompetitiveEvent, event_id)
    if not e or e.asset_id != asset_id:
        raise HTTPException(404, "Evento não encontrado.")
    a = _get(db, asset_id)
    log(db, user, "asset", asset_id, "evento removido", label=a.name, old=f"{e.kind} · {e.company or ''}")
    db.delete(e)
    _touch(a, user)
    db.commit()
    return {"ok": True}


def _fv(f: FVSummary) -> dict:
    return {"gate": f.gate, "category": f.category, "business_model": f.business_model, "risks": f.risks,
            "conclusion": f.conclusion, "fv_date": f.fv_date.isoformat() if f.fv_date else None, "updated_at": f.updated_at}


@router.put("/{asset_id}/fv")
def put_fv(asset_id: int, body: FVIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _get(db, asset_id)
    f = a.fv or FVSummary(asset_id=a.id)
    for k, v in body.model_dump().items():
        setattr(f, k, v)
    f.updated_at = datetime.now(timezone.utc)
    f.updated_by = user.id
    db.add(f)
    _touch(a, user)
    log(db, user, "asset", a.id, "resumo FV atualizado", label=a.name, new=body.gate)
    db.commit()
    return _fv(f)


def _hist(h: AuditLog) -> dict:
    return {"id": h.id, "at": h.at, "user_name": h.user_name, "action": h.action, "field": h.field,
            "old_value": h.old_value, "new_value": h.new_value, "entity": h.entity,
            "entity_id": h.entity_id, "entity_label": h.entity_label}
