import json
import os
import re
import secrets
import time
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..audit import log
from ..config import get_settings
from ..constants import ASSET_FIELDS
from ..db import get_db
from ..models import Asset, CompetitiveEvent, Specialty, User
from ..security import current_user
from ..services.assets import dedupe_key, refresh_derived, to_dict
from ..services.exporter import export_assets, template
from ..services.files import read_upload
from ..services.importer import parse_competitive, parse_workbook
from ..services.ppt import asset_sheet
from .assets import _get, filtered
from .strategy import LOGO

router = APIRouter(prefix="/api/io", tags=["io"])
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
TTL = 1800


def _dir():
    d = os.path.join(get_settings().upload_dir, "imports")
    os.makedirs(d, exist_ok=True)
    now = time.time()
    for f in os.listdir(d):
        p = os.path.join(d, f)
        if now - os.path.getmtime(p) > TTL:
            os.remove(p)
    return d


def _save(payload: dict) -> str:
    token = secrets.token_hex(16)
    with open(os.path.join(_dir(), token + ".json"), "w", encoding="utf-8") as f:
        json.dump(payload, f, default=str)
    return token


def _load(token: str, user: User) -> dict:
    if not re.fullmatch(r"[0-9a-f]{32}", token):
        raise HTTPException(400, "Importação inválida.")
    p = os.path.join(_dir(), token + ".json")
    if not os.path.exists(p):
        raise HTTPException(410, "A pré-visualização expirou. Envie o arquivo novamente.")
    with open(p, encoding="utf-8") as f:
        data = json.load(f)
    if data.get("user_id") != user.id:
        raise HTTPException(403, "Importação pertence a outro usuário.")
    os.remove(p)
    return data


@router.get("/template")
def get_template(_: User = Depends(current_user)):
    return Response(template(), media_type=XLSX, headers={"Content-Disposition": 'attachment; filename="Modelo_Importacao_Hub.xlsx"'})


@router.get("/export")
def export(specialty: str | None = Query(None, max_length=20), phase: str | None = Query(None, max_length=40),
           priority: str | None = Query(None, max_length=20), q: str | None = Query(None, max_length=200),
           user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = [to_dict(a) for a in filtered(db, specialty, phase, priority, q).order_by(Asset.name).limit(20000)]
    log(db, user, "import", None, "exportação", label=f"{len(rows)} ativos")
    db.commit()
    fname = f"Ativos_Hub_{datetime.now().strftime('%Y%m%d_%H%M')}.xlsx"
    return Response(export_assets(rows), media_type=XLSX, headers={"Content-Disposition": f'attachment; filename="{fname}"'})


@router.get("/asset/{asset_id}/ppt")
def asset_ppt(asset_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _get(db, asset_id)
    d = to_dict(a)
    events = [{"kind": e.kind, "company": e.company, "event_date": e.event_date, "description": e.description}
              for e in sorted(a.events, key=lambda e: e.event_date or date.min, reverse=True)]
    fv = {"gate": a.fv.gate, "conclusion": a.fv.conclusion} if a.fv else None
    content = asset_sheet(d, events, fv, LOGO if os.path.exists(LOGO) else None)
    safe = re.sub(r"[^A-Za-z0-9_-]+", "_", a.name)[:60] or "ativo"
    return Response(content, media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    headers={"Content-Disposition": f'attachment; filename="Ficha_{safe}.pptx"'})


@router.post("/import/preview")
async def import_preview(file: UploadFile = File(...), specialty: str | None = Form(None, max_length=20),
                         user: User = Depends(current_user), db: Session = Depends(get_db)):
    data, name, _ = await read_upload(file, {".xlsx", ".xlsm"})
    if specialty and not db.query(Specialty).filter(Specialty.code == specialty).first():
        raise HTTPException(400, "Especialidade inválida.")
    try:
        parsed = parse_workbook(data, specialty)
    except Exception:
        raise HTTPException(400, "Não consegui ler esta planilha. Confira se ela abre normalmente no Excel.")
    sp_ids = {s.code: s.id for s in db.query(Specialty)}
    rows, errors = [], []
    for r in parsed["rows"]:
        if "_error" in r:
            errors.append({"sheet": r.get("_sheet"), "name": r.get("name") or r.get("molecule"), "error": r["_error"]})
            continue
        r["specialty_id"] = sp_ids[r.pop("_specialty")]
        r["_key"] = dedupe_key(r.get("molecule") or r.get("name"), r.get("company"), r["specialty_id"])
        rows.append(r)
    keys = {r["_key"] for r in rows}
    existing = {a.dedupe_key for a in db.query(Asset.dedupe_key).filter(Asset.dedupe_key.in_(list(keys)))} if keys else set()
    seen, dup_in_file = set(), 0
    for r in rows:
        r["_exists"] = r["_key"] in existing
        if r["_key"] in seen:
            dup_in_file += 1
        seen.add(r["_key"])
    if not rows and not errors:
        raise HTTPException(400, "Não encontrei colunas reconhecíveis. Use o modelo do Hub ou uma planilha com a coluna Molécula.")
    token = _save({"user_id": user.id, "file": name, "rows": rows})
    code_by_id = {v: k for k, v in sp_ids.items()}
    return {"token": token, "file": name, "sheets": parsed["sheets"], "warnings": parsed["warnings"],
            "errors": errors[:50], "error_count": len(errors), "total": len(rows),
            "new": sum(1 for r in rows if not r["_exists"]), "existing": sum(1 for r in rows if r["_exists"]),
            "duplicates_in_file": dup_in_file,
            "sample": [{"specialty": code_by_id[r["specialty_id"]], **{k: r.get(k) for k in
                        ("name", "molecule", "company", "territory", "libbs_phase", "clinical_phase")}, "exists": r["_exists"]}
                       for r in rows[:25]]}


class CommitIn(BaseModel):
    token: str = Field(max_length=40)
    mode: str = Field(pattern="^(create_only|fill_blanks|overwrite)$")


@router.post("/import/commit")
def import_commit(body: CommitIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    payload = _load(body.token, user)
    sps = {s.id: s for s in db.query(Specialty)}
    created = updated = skipped = 0
    now = datetime.now(timezone.utc)
    cache: dict[str, Asset] = {}
    for r in payload["rows"]:
        key = r.pop("_key")
        r.pop("_exists", None)
        r.pop("_sheet", None)
        if r.get("next_review"):
            try:
                r["next_review"] = date.fromisoformat(str(r["next_review"])[:10])
            except ValueError:
                r["next_review"] = None
        a = cache.get(key) or db.query(Asset).filter(Asset.dedupe_key == key).first()
        if a is None:
            a = Asset(specialty_id=r["specialty_id"], name=r.get("name") or "Sem nome", created_by=user.id,
                      updated_by=user.id, source=f"Importação: {payload['file']}"[:255])
            for k in ASSET_FIELDS:
                if r.get(k) is not None:
                    setattr(a, k, r[k])
            a.libbs_phase = a.libbs_phase or "Wish list"
            refresh_derived(a, sps[a.specialty_id])
            db.add(a)
            created += 1
            cache[key] = a
            continue
        if body.mode == "create_only":
            skipped += 1
            continue
        changed = False
        for k in ASSET_FIELDS:
            v = r.get(k)
            if v in (None, ""):
                continue
            cur = getattr(a, k)
            if body.mode == "fill_blanks" and cur not in (None, "") and not (k == "libbs_phase" and cur == "Wish list"):
                continue
            if cur != v:
                setattr(a, k, v)
                changed = True
        if changed:
            a.version += 1
            a.updated_at = now
            a.updated_by = user.id
            refresh_derived(a, sps[a.specialty_id])
            updated += 1
        else:
            skipped += 1
        cache[key] = a
    log(db, user, "import", None, "importação", label=payload["file"],
        new=f"{created} criados, {updated} atualizados, {skipped} ignorados")
    db.commit()
    return {"created": created, "updated": updated, "skipped": skipped}


@router.post("/competitive/{asset_id}")
async def import_competitive(asset_id: int, file: UploadFile = File(...), user: User = Depends(current_user),
                             db: Session = Depends(get_db)):
    a = _get(db, asset_id)
    data, name, _ = await read_upload(file, {".xlsx", ".xlsm"})
    try:
        events = parse_competitive(data)
    except Exception:
        raise HTTPException(400, "Não consegui ler esta planilha.")
    if not events:
        raise HTTPException(400, "Não encontrei o modelo de análise competitiva (colunas Laboratório, Entrada na fila da Anvisa, Data do deferimento).")
    existing = {(e.kind, e.company, e.event_date) for e in a.events}
    added = 0
    for e in events:
        if (e["kind"], e["company"], e["event_date"]) in existing:
            continue
        db.add(CompetitiveEvent(asset_id=a.id, created_by=user.id, **e))
        added += 1
    a.updated_at = datetime.now(timezone.utc)
    a.updated_by = user.id
    log(db, user, "asset", a.id, "importação competitiva", label=a.name, new=f"{added} eventos de {name}")
    db.commit()
    return {"added": added, "found": len(events)}
