from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from ..constants import ACTIVE_PHASES
from ..db import get_db
from ..intel_models import MarketProduct, RegulatoryEvent
from ..models import AlertDismissal, Asset, Specialty, Strategy, User
from ..security import current_user

router = APIRouter(prefix="/api/alerts", tags=["alerts"])
REG_LABEL = {"novo_registro": "Novo registro", "mudanca_status": "Mudança de situação", "cancelamento": "Cancelamento",
             "vencimento_proximo": "Vencimento de registro", "atualizacao": "Atualização regulatória"}


def _aware(dt):
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def compute(db: Session, user: User) -> list[dict]:
    today = date.today()
    now = datetime.now(timezone.utc)
    alerts = []
    assets = db.query(Asset).options(joinedload(Asset.specialty)).filter(
        Asset.libbs_phase.notin_(["Lançado", "Descontinuado"])).all()
    for a in assets:
        if a.next_review:
            days = (a.next_review - today).days
            if days < 0:
                alerts.append({"key": f"rev:{a.id}:{a.next_review}", "level": "alta", "kind": "Revisão vencida",
                               "title": a.name, "detail": f"Revisão prevista para {a.next_review.strftime('%d/%m/%Y')}, há {-days} dia(s).",
                               "asset_id": a.id, "specialty": a.specialty.name, "owner": a.owner})
            elif days <= 7:
                alerts.append({"key": f"rev:{a.id}:{a.next_review}", "level": "media", "kind": "Revisão próxima",
                               "title": a.name, "detail": f"Revisão em {days} dia(s), {a.next_review.strftime('%d/%m/%Y')}.",
                               "asset_id": a.id, "specialty": a.specialty.name, "owner": a.owner})
        if a.libbs_phase in ACTIVE_PHASES and _aware(a.updated_at) < now - timedelta(days=90):
            alerts.append({"key": f"stale:{a.id}:{a.version}", "level": "media", "kind": "Sem atualização",
                           "title": a.name, "detail": f"Em {a.libbs_phase} e sem edição há mais de 90 dias.",
                           "asset_id": a.id, "specialty": a.specialty.name, "owner": a.owner})
        if a.priority in ("P0", "P0c", "P1", "P1c") and not a.owner:
            alerts.append({"key": f"owner:{a.id}", "level": "baixa", "kind": "Sem responsável",
                           "title": a.name, "detail": f"Ativo {a.priority} sem responsável definido.",
                           "asset_id": a.id, "specialty": a.specialty.name, "owner": None})
    for st in db.query(Strategy).options(joinedload(Strategy.specialty)).all():
        if (st.problem or st.territories) and _aware(st.updated_at) < now - timedelta(days=90):
            alerts.append({"key": f"st:{st.id}:{st.version}", "level": "media", "kind": "One page desatualizado",
                           "title": f"Estratégia {st.specialty.name}", "detail": "Revisão trimestral pendente.",
                           "strategy": st.specialty.code, "specialty": st.specialty.name})
        for t in st.triggers or []:
            d = t.get("date")
            if not d:
                continue
            try:
                dd = date.fromisoformat(d)
            except ValueError:
                continue
            delta = (dd - today).days
            if -15 <= delta <= 30:
                alerts.append({"key": f"tr:{st.id}:{t.get('text')}:{d}"[:120], "level": "alta" if delta <= 7 else "media",
                               "kind": "Gatilho estratégico", "title": t.get("text"),
                               "detail": ("Aconteceu em " if delta < 0 else "Previsto para ") + dd.strftime("%d/%m/%Y") + f". Avalie impacto em {st.specialty.name}.",
                               "strategy": st.specialty.code, "specialty": st.specialty.name})
    # eventos regulatórios ainda sem ciência (últimos 30 dias)
    specs = {s.id: s.name for s in db.query(Specialty)}
    since = now - timedelta(days=30)
    rows = db.query(RegulatoryEvent, MarketProduct).outerjoin(MarketProduct, MarketProduct.id == RegulatoryEvent.product_id) \
        .filter(RegulatoryEvent.acknowledged.is_(False), RegulatoryEvent.detected_at >= since) \
        .order_by(RegulatoryEvent.detected_at.desc()).limit(30).all()
    for e, p in rows:
        alerts.append({"key": f"reg:{e.id}", "level": "alta" if e.kind in ("novo_registro", "cancelamento") else "media",
                       "kind": REG_LABEL.get(e.kind, "Evento regulatório"), "title": e.title,
                       "detail": f"Detectado em {_aware(e.detected_at).strftime('%d/%m/%Y')}. Registre ciência em Monitoramento.",
                       "link": "/monitoramento?aba=eventos", "specialty": specs.get(p.specialty_id) if p else "Mercado"})
    dismissed = {d.alert_key for d in db.query(AlertDismissal).filter(AlertDismissal.user_id == user.id,
                                                                       AlertDismissal.until >= today)}
    order = {"alta": 0, "media": 1, "baixa": 2}
    out = [a for a in alerts if a["key"] not in dismissed]
    out.sort(key=lambda a: order[a["level"]])
    return out


@router.get("")
def list_alerts(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return compute(db, user)


class DismissIn(BaseModel):
    key: str = Field(max_length=120)
    days: int = Field(default=7, ge=1, le=90)


@router.post("/dismiss")
def dismiss(body: DismissIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not body.key:
        raise HTTPException(400, "Alerta inválido.")
    until = date.today() + timedelta(days=body.days)
    d = db.query(AlertDismissal).filter_by(user_id=user.id, alert_key=body.key).first()
    if d:
        d.until = until
    else:
        db.add(AlertDismissal(user_id=user.id, alert_key=body.key, until=until))
    db.commit()
    return {"ok": True}
