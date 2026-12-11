"""Central de Dados: fontes, importações com validação, dicionário (de-para), qualidade e dados de demonstração."""
import hashlib
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..audit import log
from ..config import get_settings
from ..db import get_db
from ..intel_models import (Alias, Company, DataSource, ImportBatch, MarketObservation, MarketProduct, Presentation,
                            PriceObservation, RegulatoryEvent, Substance)
from ..models import User
from ..security import current_user, require_admin
from ..services import data_import, demo_intel
from ..services.connectors.registry import ensure_sources
from ..services.files import read_upload
from ..services.normalize import company_key, substance_key
from ..services.quality import run_checks
from ..textnorm import clean_text, norm

router = APIRouter(prefix="/api/data", tags=["data"])
SOURCE_STATUS = {"ativo", "pendente_licenca", "pendente_autorizacao", "planejado", "desativado"}


def _names(db: Session) -> dict[int, str]:
    return {u.id: u.name for u in db.query(User.id, User.name)}


# ---------------------------------------------------------------- visão geral e fontes

@router.get("/overview")
def overview(_: User = Depends(current_user), db: Session = Depends(get_db)):
    srcs = ensure_sources(db)
    db.commit()
    demo_id = srcs["DEMO"].id

    def by_status(model):
        return dict(db.query(model.validation_status, func.count()).group_by(model.validation_status).all())

    return {
        "totais": {
            "substancias": db.query(func.count(Substance.id)).scalar(), "empresas": db.query(func.count(Company.id)).scalar(),
            "produtos": db.query(func.count(MarketProduct.id)).scalar(), "apresentacoes": db.query(func.count(Presentation.id)).scalar(),
            "precos": db.query(func.count(PriceObservation.id)).scalar(), "mercado": db.query(func.count(MarketObservation.id)).scalar(),
            "eventos": db.query(func.count(RegulatoryEvent.id)).scalar(),
            "aliases_pendentes": db.query(func.count(Alias.id)).filter(Alias.status == "sugerido").scalar(),
            "lotes_em_validacao": db.query(func.count(ImportBatch.id)).filter(ImportBatch.status == "em_validacao").scalar(),
        },
        "validacao_produtos": by_status(MarketProduct),
        "por_fonte": [{"fonte": n, "codigo": c, "produtos": q} for n, c, q in db.query(DataSource.name, DataSource.code, func.count(MarketProduct.id))
                      .outerjoin(MarketProduct, MarketProduct.source_id == DataSource.id).group_by(DataSource.id).all()],
        "tem_demo": db.query(MarketProduct.id).filter(MarketProduct.source_id == demo_id).first() is not None,
        "demo_permitido": get_settings().demo_mode,
    }


@router.get("/sources")
def sources(_: User = Depends(current_user), db: Session = Depends(get_db)):
    ensure_sources(db)
    db.commit()
    return [{"id": s.id, "code": s.code, "name": s.name, "kind": s.kind, "status": s.status, "url": s.url, "requires": s.requires,
             "notes": s.notes, "last_sync_at": s.last_sync_at} for s in db.query(DataSource).order_by(DataSource.id)]


class SourceIn(BaseModel):
    status: str
    notes: str | None = Field(default=None, max_length=2000)


@router.patch("/sources/{sid}")
def update_source(sid: int, body: SourceIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = db.get(DataSource, sid)
    if not s:
        raise HTTPException(404, "Fonte não encontrada.")
    if body.status not in SOURCE_STATUS:
        raise HTTPException(400, "Status inválido.")
    log(db, admin, "data_source", s.id, "alteração", label=s.name, field="status", old=s.status, new=body.status)
    s.status, s.notes = body.status, clean_text(body.notes, 2000)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- importação

@router.post("/imports")
async def create_import(file: UploadFile = File(...), entity: str = Form(...), source_code: str = Form("PLANILHA"),
                        observed_on: str | None = Form(None), only_watchlist: bool = Form(False),
                        user: User = Depends(current_user), db: Session = Depends(get_db)):
    if entity not in data_import.ENTITIES:
        raise HTTPException(400, "Tipo de dado inválido.")
    data, name, ext = await read_upload(file, {".xlsx", ".xlsm", ".csv"})
    srcs = ensure_sources(db)
    src = srcs.get(source_code)
    if not src or src.kind == "demo" or src.status in ("desativado",):
        raise HTTPException(400, "Fonte inválida para importação.")
    obs = None
    if observed_on:
        try:
            obs = date.fromisoformat(observed_on[:10])
        except ValueError:
            raise HTTPException(400, "Data da lista inválida.")
        if obs > date.today():
            raise HTTPException(400, "A data da lista não pode estar no futuro.")
    sha = hashlib.sha256(data).hexdigest()
    dup = db.query(ImportBatch).filter(ImportBatch.sha256 == sha, ImportBatch.entity == entity, ImportBatch.status != "rejeitado").first()
    if dup:
        raise HTTPException(409, f"Este arquivo já foi importado no lote #{dup.id} ({dup.status.replace('_', ' ')}).")
    try:
        rows = data_import.read_table(data, ext)
        batch = data_import.build_batch(db, entity=entity, rows=rows, filename=name, sha=sha, source_id=src.id, observed_on=obs,
                                        only_watchlist=only_watchlist, user_id=user.id)
    except ValueError as e:
        db.rollback()
        raise HTTPException(400, str(e))
    log(db, user, "import_batch", batch.id, "lote criado", label=name, new=f"{batch.rows_total} linhas ({entity})")
    db.commit()
    return _batch_out(batch, _names(db), detail=False)


def _batch_out(b: ImportBatch, names: dict, detail: bool, level: str | None = None, page: int = 1) -> dict:
    out = {"id": b.id, "entity": b.entity, "filename": b.filename, "status": b.status, "observed_on": b.observed_on,
           "rows_total": b.rows_total, "rows_valid": b.rows_valid, "rows_error": b.rows_error, "rows_ambiguous": b.rows_ambiguous,
           "rows_created": b.rows_created, "rows_updated": b.rows_updated, "columns": b.columns, "options": b.options,
           "created_by": names.get(b.created_by), "created_at": b.created_at, "decided_by": names.get(b.decided_by),
           "decided_at": b.decided_at, "note": b.note, "source_id": b.source_id}
    if detail:
        rows = [r for r in (b.staged or []) if not level or r["nivel"] == level]
        out["rows_filtered"] = len(rows)
        out["rows"] = rows[(page - 1) * 100: page * 100]
    return out


@router.get("/imports")
def list_imports(_: User = Depends(current_user), db: Session = Depends(get_db)):
    names = _names(db)
    q = db.query(ImportBatch).order_by(ImportBatch.created_at.desc()).limit(200)
    return [_batch_out(b, names, detail=False) for b in q]


@router.get("/imports/{bid}")
def get_import(bid: int, level: str | None = Query(None, pattern="^(ok|erro|ambiguo)$"), page: int = Query(1, ge=1, le=1000),
               _: User = Depends(current_user), db: Session = Depends(get_db)):
    b = db.get(ImportBatch, bid)
    if not b:
        raise HTTPException(404, "Lote não encontrado.")
    return _batch_out(b, _names(db), detail=True, level=level, page=page)


@router.post("/imports/{bid}/rematch")
def rematch(bid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    b = db.get(ImportBatch, bid)
    if not b or b.status != "em_validacao":
        raise HTTPException(400, "Só é possível reprocessar lotes em validação.")
    data_import.rematch(db, b)
    log(db, user, "import_batch", b.id, "reprocessado", label=b.filename)
    db.commit()
    return _batch_out(b, _names(db), detail=False)


class DecideIn(BaseModel):
    skip_ambiguous: bool = False
    note: str | None = Field(default=None, max_length=1000)


@router.post("/imports/{bid}/approve")
def approve(bid: int, body: DecideIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    b = db.get(ImportBatch, bid)
    if not b or b.status != "em_validacao":
        raise HTTPException(400, "Este lote não está aguardando validação.")
    try:
        res = data_import.apply_batch(db, b, admin.id, body.skip_ambiguous)
    except ValueError as e:
        db.rollback()
        raise HTTPException(400, str(e))
    b.note = clean_text(body.note, 1000)
    # mantém amostra da camada bruta para auditoria sem crescer o banco indefinidamente
    keep = [r for r in b.staged if r["nivel"] != "ok"][:1500] + [r for r in b.staged if r["nivel"] == "ok"][:500]
    b.staged = keep
    src = db.get(DataSource, b.source_id) if b.source_id else None
    if src:
        src.last_sync_at = datetime.now(timezone.utc)
    log(db, admin, "import_batch", b.id, "aprovado e aplicado", label=b.filename,
        new=f"{res['created']} criados, {res['updated']} atualizados, {res['skipped']} ignorados")
    db.commit()
    return res


@router.post("/imports/{bid}/reject")
def reject(bid: int, body: DecideIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    b = db.get(ImportBatch, bid)
    if not b or b.status != "em_validacao":
        raise HTTPException(400, "Este lote não está aguardando validação.")
    b.status, b.decided_by, b.decided_at, b.note = "rejeitado", admin.id, datetime.now(timezone.utc), clean_text(body.note, 1000)
    b.staged = b.staged[:200]  # libera espaço; mantém amostra para auditoria
    log(db, admin, "import_batch", b.id, "rejeitado", label=b.filename, new=b.note)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- dicionário de dados

@router.get("/dictionary/aliases")
def aliases(status: str = Query("sugerido", pattern="^(sugerido|aprovado|rejeitado|todos)$"),
            entity: str | None = Query(None, pattern="^(substancia|empresa)$"), _: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(Alias)
    if status != "todos":
        q = q.filter(Alias.status == status)
    if entity:
        q = q.filter(Alias.entity == entity)
    names = _names(db)
    labels = {("substancia", s.id): s.name for s in db.query(Substance.id, Substance.name)}
    labels.update({("empresa", c.id): c.name for c in db.query(Company.id, Company.name)})
    return [{"id": a.id, "entity": a.entity, "raw": a.raw, "status": a.status, "score": a.score, "candidates": a.candidates,
             "occurrences": a.occurrences, "target_id": a.target_id, "target_label": labels.get((a.entity, a.target_id)),
             "decided_by": names.get(a.decided_by), "decided_at": a.decided_at, "created_at": a.created_at}
            for a in q.order_by(Alias.occurrences.desc(), Alias.created_at.desc()).limit(500)]


class AliasDecision(BaseModel):
    action: str = Field(pattern="^(aprovar|rejeitar)$")
    target_id: int | None = None


@router.post("/dictionary/aliases/{aid}")
def decide_alias(aid: int, body: AliasDecision, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    a = db.get(Alias, aid)
    if not a:
        raise HTTPException(404, "Correspondência não encontrada.")
    model = Substance if a.entity == "substancia" else Company
    if body.action == "aprovar":
        if not body.target_id or not db.get(model, body.target_id):
            raise HTTPException(400, "Escolha o registro correspondente.")
        a.status, a.target_id = "aprovado", body.target_id
    else:
        a.status, a.target_id = "rejeitado", None
    a.decided_by, a.decided_at = admin.id, datetime.now(timezone.utc)
    log(db, admin, "alias", a.id, f"de-para {a.status}", label=f"{a.entity}: {a.raw}", new=str(body.target_id or ""))
    db.commit()
    return {"ok": True}


class AliasIn(BaseModel):
    entity: str = Field(pattern="^(substancia|empresa)$")
    raw: str = Field(min_length=2, max_length=300)
    target_id: int


@router.post("/dictionary/aliases")
def add_alias(body: AliasIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    model = Substance if body.entity == "substancia" else Company
    if not db.get(model, body.target_id):
        raise HTTPException(400, "Registro de destino inválido.")
    key = substance_key(body.raw) if body.entity == "substancia" else company_key(body.raw)
    if not key:
        raise HTTPException(400, "Termo inválido.")
    a = db.query(Alias).filter_by(entity=body.entity, raw_norm=key).first() or Alias(entity=body.entity, raw_norm=key, created_by=admin.id)
    a.raw, a.target_id, a.status, a.decided_by, a.decided_at = clean_text(body.raw, 300), body.target_id, "aprovado", admin.id, datetime.now(timezone.utc)
    db.add(a)
    log(db, admin, "alias", None, "de-para cadastrado", label=f"{body.entity}: {body.raw}", new=str(body.target_id))
    db.commit()
    return {"id": a.id}


@router.get("/dictionary/{entity}")
def dictionary(entity: str, q: str | None = Query(None, max_length=100), _: User = Depends(current_user), db: Session = Depends(get_db)):
    if entity not in ("substancia", "empresa"):
        raise HTTPException(404, "Dicionário inválido.")
    model = Substance if entity == "substancia" else Company
    query = db.query(model)
    if q:
        query = query.filter(model.name_norm.like(f"%{norm(q)}%"))
    counts = dict(db.query(MarketProduct.substance_id if entity == "substancia" else MarketProduct.company_id, func.count())
                  .group_by(MarketProduct.substance_id if entity == "substancia" else MarketProduct.company_id).all())
    alias_n = dict(db.query(Alias.target_id, func.count()).filter(Alias.entity == entity, Alias.status == "aprovado").group_by(Alias.target_id).all())
    src = {s.id: s.code for s in db.query(DataSource.id, DataSource.code)}
    return [{"id": o.id, "name": o.name, "extra": getattr(o, "therapeutic_class", None) or getattr(o, "cnpj", None),
             "produtos": counts.get(o.id, 0), "aliases": alias_n.get(o.id, 0), "fonte": src.get(o.source_id)}
            for o in query.order_by(model.name).limit(1000)]


class MergeIn(BaseModel):
    keep_id: int
    remove_id: int


@router.post("/dictionary/{entity}/merge")
def merge(entity: str, body: MergeIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Une dois registros duplicados: produtos passam para o mantido e o nome removido vira de-para aprovado."""
    if entity not in ("substancia", "empresa") or body.keep_id == body.remove_id:
        raise HTTPException(400, "Pedido inválido.")
    model = Substance if entity == "substancia" else Company
    keep, rem = db.get(model, body.keep_id), db.get(model, body.remove_id)
    if not keep or not rem:
        raise HTTPException(404, "Registro não encontrado.")
    col = MarketProduct.substance_id if entity == "substancia" else MarketProduct.company_id
    moved = db.query(MarketProduct).filter(col == rem.id).update({col: keep.id}, synchronize_session=False)
    if entity == "substancia":
        from ..intel_models import Opportunity, PriceScenario
        db.query(Opportunity).filter(Opportunity.substance_id == rem.id).update({Opportunity.substance_id: keep.id}, synchronize_session=False)
        db.query(PriceScenario).filter(PriceScenario.substance_id == rem.id).update({PriceScenario.substance_id: keep.id}, synchronize_session=False)
    db.query(Alias).filter(Alias.entity == entity, Alias.target_id == rem.id).update({Alias.target_id: keep.id}, synchronize_session=False)
    a = db.query(Alias).filter_by(entity=entity, raw_norm=rem.name_norm).first() or Alias(entity=entity, raw_norm=rem.name_norm)
    a.raw, a.target_id, a.status, a.decided_by, a.decided_at = rem.name, keep.id, "aprovado", admin.id, datetime.now(timezone.utc)
    db.add(a)
    log(db, admin, entity, keep.id, "registros unidos", label=keep.name, old=rem.name, new=f"{moved} produto(s) movidos")
    db.delete(rem)
    db.commit()
    return {"moved": moved}


# ---------------------------------------------------------------- qualidade

@router.get("/quality")
def quality(_: User = Depends(current_user), db: Session = Depends(get_db)):
    issues = run_checks(db)
    return {"total": len(issues), "por_severidade": {s: sum(1 for i in issues if i["severidade"] == s) for s in ("alta", "media", "baixa")},
            "itens": issues}


# ---------------------------------------------------------------- dados de demonstração

@router.post("/demo")
def demo_load(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if not get_settings().demo_mode:
        raise HTTPException(403, "Dados de demonstração só podem ser carregados com DEMO_MODE=true.")
    if demo_intel.has_demo(db):
        raise HTTPException(409, "Os dados de demonstração já foram carregados.")
    counts = demo_intel.load_demo(db, admin.id)
    log(db, admin, "data_source", None, "demo carregada", label="Dados de demonstração", new=str(counts))
    db.commit()
    return counts


@router.delete("/demo")
def demo_remove(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    counts = demo_intel.remove_demo(db)
    log(db, admin, "data_source", None, "demo removida", label="Dados de demonstração", old=str(counts))
    db.commit()
    return counts

