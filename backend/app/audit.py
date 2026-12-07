from datetime import date, datetime

from sqlalchemy.orm import Session

from .models import AuditLog, User


def _s(v) -> str | None:
    if v is None:
        return None
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    return str(v)[:2000]


def log(db: Session, user: User | None, entity: str, entity_id: int | None, action: str,
        label: str | None = None, field: str | None = None, old=None, new=None) -> None:
    db.add(AuditLog(user_id=user.id if user else None, user_name=user.name if user else "Sistema",
                    entity=entity, entity_id=entity_id, entity_label=(label or "")[:255] or None,
                    action=action, field=field, old_value=_s(old), new_value=_s(new)))
