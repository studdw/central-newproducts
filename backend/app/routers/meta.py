from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from .. import constants as C
from ..config import get_settings
from ..db import get_db
from ..models import Asset, AuditLog, Document, Specialty, User
from ..security import current_user
from ..services.assets import summary

router = APIRouter(prefix="/api", tags=["meta"])


@router.get("/meta")
def meta(_: User = Depends(current_user), db: Session = Depends(get_db)):
    sps = db.query(Specialty).order_by(Specialty.id).all()
    return {
        "specialties": [{"id": s.id, "code": s.code, "name": s.name} for s in sps],
        "phases": C.PHASES, "active_phases": C.ACTIVE_PHASES, "priorities": C.PRIORITIES, "routes": C.ROUTES,
        "interest": C.INTEREST, "decisions": C.DECISIONS, "journey_status": C.JOURNEY_STATUS,
        "default_journey": C.DEFAULT_JOURNEY, "event_kinds": C.EVENT_KINDS, "fields": C.ASSET_FIELDS,
        "demo_mode": get_settings().demo_mode,
    }


@router.get("/home")
def home(_: User = Depends(current_user), db: Session = Depends(get_db)):
    total = db.query(func.count(Asset.id)).scalar() or 0
    active = db.query(func.count(Asset.id)).filter(Asset.libbs_phase.in_(C.ACTIVE_PHASES)).scalar() or 0
    prio = db.query(func.count(Asset.id)).filter(Asset.priority.in_(["P0", "P0c", "P1", "P1c"])).scalar() or 0
    docs = db.query(func.count(Document.id)).scalar() or 0
    by_sp = dict(db.query(Specialty.code, func.count(Asset.id)).outerjoin(Asset, Asset.specialty_id == Specialty.id)
                 .group_by(Specialty.code).all())
    by_phase = dict(db.query(Asset.libbs_phase, func.count(Asset.id)).group_by(Asset.libbs_phase).all())
    since = datetime.now(timezone.utc) - timedelta(days=7)
    week_changes = db.query(func.count(AuditLog.id)).filter(AuditLog.at >= since).scalar() or 0
    recent = db.query(Asset).options(joinedload(Asset.specialty)).order_by(Asset.updated_at.desc()).limit(6).all()
    activity = db.query(AuditLog).filter(AuditLog.entity.in_(["asset", "strategy", "document"])).order_by(AuditLog.at.desc()).limit(8).all()
    return {
        "totals": {"assets": total, "active": active, "priority": prio, "documents": docs, "week_changes": week_changes},
        "by_specialty": by_sp, "by_phase": by_phase,
        "recent_assets": [summary(a) for a in recent],
        "activity": [{"at": h.at, "user_name": h.user_name, "action": h.action, "field": h.field,
                      "entity": h.entity, "entity_id": h.entity_id, "entity_label": h.entity_label} for h in activity],
    }
