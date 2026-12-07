from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AuditLog, User
from ..security import current_user

router = APIRouter(prefix="/api/history", tags=["history"])


@router.get("")
def history(entity: str | None = Query(None, pattern="^(asset|strategy|document|user|import)$"),
            user_name: str | None = Query(None, max_length=120),
            page: int = Query(1, ge=1, le=5000), size: int = Query(50, ge=1, le=200),
            user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(AuditLog)
    if user.role != "admin":
        q = q.filter(AuditLog.entity != "user")
    if entity:
        q = q.filter(AuditLog.entity == entity)
    if user_name:
        q = q.filter(AuditLog.user_name == user_name)
    total = q.count()
    rows = q.order_by(AuditLog.at.desc()).offset((page - 1) * size).limit(size).all()
    return {"total": total, "items": [{"id": h.id, "at": h.at, "user_name": h.user_name, "entity": h.entity,
                                       "entity_id": h.entity_id, "entity_label": h.entity_label, "action": h.action,
                                       "field": h.field, "old_value": h.old_value, "new_value": h.new_value} for h in rows]}
