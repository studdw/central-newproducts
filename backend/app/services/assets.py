from datetime import date

from sqlalchemy.orm import Session

from ..constants import ASSET_FIELDS
from ..models import Asset, Specialty
from ..textnorm import norm

SEARCH_FIELDS = ["name", "molecule", "brand_reference", "territory", "indication", "company", "country",
                 "mechanism", "pharmaceutical_form", "innovation_type", "owner", "notes", "status_note",
                 "libbs_phase", "priority", "route", "business_model", "clinical_phase"]


def refresh_derived(a: Asset, specialty: Specialty | None = None) -> None:
    sp = specialty or a.specialty
    parts = [getattr(a, f) or "" for f in SEARCH_FIELDS]
    if sp:
        parts += [sp.name, sp.code]
    a.search_blob = norm(" | ".join(parts))[:20000]
    a.dedupe_key = dedupe_key(a.molecule or a.name, a.company, a.specialty_id)


def dedupe_key(molecule: str | None, company: str | None, specialty_id: int | None) -> str:
    return f"{specialty_id}|{norm(molecule)[:200]}|{norm(company)[:150]}"


def to_dict(a: Asset, users: dict[int, str] | None = None) -> dict:
    d = {k: getattr(a, k) for k in ASSET_FIELDS}
    d.update({
        "id": a.id,
        "specialty_id": a.specialty_id,
        "specialty": a.specialty.name if a.specialty else None,
        "specialty_code": a.specialty.code if a.specialty else None,
        "source": a.source,
        "version": a.version,
        "created_at": a.created_at,
        "updated_at": a.updated_at,
        "updated_by_name": (users or {}).get(a.updated_by) if a.updated_by else None,
    })
    if isinstance(d.get("next_review"), date):
        d["next_review"] = d["next_review"].isoformat()
    return d


def summary(a: Asset) -> dict:
    return {
        "id": a.id, "name": a.name, "molecule": a.molecule, "company": a.company,
        "specialty": a.specialty.name if a.specialty else None,
        "specialty_code": a.specialty.code if a.specialty else None,
        "territory": a.territory, "libbs_phase": a.libbs_phase, "priority": a.priority,
        "route": a.route, "owner": a.owner, "expected_launch": a.expected_launch,
        "next_review": a.next_review.isoformat() if a.next_review else None,
        "updated_at": a.updated_at, "interest": a.interest, "clinical_phase": a.clinical_phase,
        # versao permite mover no pipeline sem buscar o ativo antes (atualizacao otimista mais rapida)
        "version": a.version,
    }


def user_names(db: Session) -> dict[int, str]:
    from ..models import User
    return {u.id: u.name for u in db.query(User.id, User.name).all()}
