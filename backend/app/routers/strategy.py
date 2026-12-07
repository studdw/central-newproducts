import os
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..audit import log
from ..constants import DEFAULT_JOURNEY
from ..db import get_db
from ..models import Asset, Specialty, Strategy, User
from ..schemas import StrategyIn
from ..security import current_user
from ..services.ppt import onepage

router = APIRouter(prefix="/api/strategy", tags=["strategy"])
LOGO = os.path.join(os.path.dirname(__file__), "..", "assets", "libbs-logo.png")
PRIO_ORDER = {"P0": 0, "P0c": 1, "P1": 2, "P1c": 3}


def _sp(db: Session, code: str) -> Specialty:
    sp = db.query(Specialty).filter(Specialty.code == code).first()
    if not sp:
        raise HTTPException(404, "Especialidade não encontrada.")
    return sp


def _get_or_create(db: Session, sp: Specialty) -> Strategy:
    st = db.query(Strategy).filter(Strategy.specialty_id == sp.id).first()
    if not st:
        st = Strategy(specialty_id=sp.id, kpis=[], territories=[], triggers=[],
                      journey=[{"phase": p, "status": "Ausente", "note": None} for p in DEFAULT_JOURNEY])
        db.add(st)
        db.commit()
    return st


def _out(st: Strategy, sp: Specialty, db: Session) -> dict:
    prios = (db.query(Asset).filter(Asset.specialty_id == sp.id, Asset.priority.in_(list(PRIO_ORDER)),
                                    Asset.libbs_phase != "Descontinuado").all())
    prios.sort(key=lambda a: (PRIO_ORDER.get(a.priority, 9), a.name))
    return {"specialty": sp.name, "specialty_code": sp.code, "headline": st.headline, "problem": st.problem,
            "choice": st.choice, "action": st.action, "kpis": st.kpis or [], "journey": st.journey or [],
            "territories": st.territories or [], "triggers": st.triggers or [], "source_note": st.source_note,
            "version": st.version, "updated_at": st.updated_at,
            "priorities": [{"id": a.id, "name": a.name, "priority": a.priority, "route": a.route,
                            "expected_launch": a.expected_launch, "territory": a.territory} for a in prios]}


@router.get("/{code}")
def get_strategy(code: str, _: User = Depends(current_user), db: Session = Depends(get_db)):
    sp = _sp(db, code)
    return _out(_get_or_create(db, sp), sp, db)


@router.put("/{code}")
def put_strategy(code: str, body: StrategyIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sp = _sp(db, code)
    st = _get_or_create(db, sp)
    if body.version != st.version:
        raise HTTPException(409, "O one page foi alterado por outra pessoa. Recarregue para ver a versão atual.")
    data = body.model_dump(mode="json")
    data.pop("version")
    for k, v in data.items():
        if getattr(st, k) != v:
            log(db, user, "strategy", sp.id, "alteração", label=f"One page {sp.name}", field=k,
                old=str(getattr(st, k))[:500], new=str(v)[:500])
            setattr(st, k, v)
    st.version += 1
    st.updated_at = datetime.now(timezone.utc)
    st.updated_by = user.id
    db.commit()
    return _out(st, sp, db)


@router.get("/{code}/ppt")
def ppt(code: str, _: User = Depends(current_user), db: Session = Depends(get_db)):
    sp = _sp(db, code)
    data = _out(_get_or_create(db, sp), sp, db)
    content = onepage(data, data["priorities"], LOGO if os.path.exists(LOGO) else None)
    fname = f"OnePage_{sp.code}_{datetime.now().strftime('%Y%m%d')}.pptx"
    return Response(content, media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    headers={"Content-Disposition": f'attachment; filename="{fname}"'})
