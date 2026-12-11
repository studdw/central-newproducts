"""Preparação para machine learning: prontidão dos dados, versionamento de datasets e registro de modelos.

Nenhum modelo é treinado aqui. A tela mostra se há dados reais suficientes (dados de demonstração não contam)
e permite congelar versões de datasets para treino, validação e inferência.
"""
import csv
import gzip
import hashlib
import io
import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..audit import log
from ..db import get_db
from ..intel_models import (DatasetVersion, MarketObservation, MarketProduct, ModelVersion, Opportunity, Presentation,
                            PriceObservation)
from ..models import User
from ..security import current_user, require_admin
from ..services.connectors.registry import ensure_sources
from ..services.exporter import safe_cell
from ..textnorm import clean_text

router = APIRouter(prefix="/api/ml", tags=["ml"])
MAX_ROWS = 200_000

USE_CASES = [
    {"code": "padroes_preco", "name": "Padrões de preços", "need": "Pelo menos 30 apresentações com 24 meses de preços observados.",
     "min_series": 30, "min_months": 24, "entity": "precos"},
    {"code": "projecao_mercado", "name": "Projeção de mercado", "need": "Pelo menos 20 produtos com 36 meses de dados de mercado de fonte autorizada.",
     "min_series": 20, "min_months": 36, "entity": "mercado"},
    {"code": "similares", "name": "Comparação de produtos semelhantes", "need": "Pelo menos 200 produtos validados com substância, forma e preço.",
     "min_series": 200, "min_months": 0, "entity": "produtos"},
    {"code": "historico_oportunidades", "name": "Análise histórica de oportunidades", "need": "Pelo menos 50 oportunidades avaliadas com desfecho conhecido.",
     "min_series": 50, "min_months": 0, "entity": "oportunidades"},
]


def _real(db):
    return ensure_sources(db)["DEMO"].id


@router.get("/readiness")
def readiness(_: User = Depends(current_user), db: Session = Depends(get_db)):
    demo = _real(db)
    price_series = db.query(PriceObservation.presentation_id, func.count(func.distinct(PriceObservation.observed_on))) \
        .filter(PriceObservation.source_id != demo).group_by(PriceObservation.presentation_id).all()
    mk_series = db.query(MarketObservation.product_id, func.count(func.distinct(MarketObservation.period))) \
        .filter(MarketObservation.source_id != demo).group_by(MarketObservation.product_id).all()
    prods = db.query(MarketProduct).filter(MarketProduct.source_id != demo, MarketProduct.validation_status == "validado",
                                           MarketProduct.substance_id.isnot(None)).count()
    opps = db.query(Opportunity).filter(Opportunity.is_demo.is_(False), Opportunity.status == "Arquivada").count()
    out = []
    for uc in USE_CASES:
        if uc["entity"] == "precos":
            have = sum(1 for _, n in price_series if n >= uc["min_months"])
            detail = f"{have} apresentação(ões) com {uc['min_months']}+ meses ({len(price_series)} com algum preço real)."
        elif uc["entity"] == "mercado":
            have = sum(1 for _, n in mk_series if n >= uc["min_months"])
            detail = f"{have} produto(s) com {uc['min_months']}+ meses ({len(mk_series)} com algum dado real)."
        elif uc["entity"] == "produtos":
            have, detail = prods, f"{prods} produto(s) reais validados."
        else:
            have, detail = opps, f"{opps} oportunidade(s) reais encerradas."
        pct = min(100, round(100 * have / uc["min_series"])) if uc["min_series"] else 0
        out.append({**{k: uc[k] for k in ("code", "name", "need")}, "have": have, "min": uc["min_series"], "progress": pct, "detail": detail,
                    "ready": have >= uc["min_series"]})
    return {"casos": out, "observacao": "Dados de demonstração não contam para a prontidão. Nenhum modelo é treinado automaticamente."}


def _rows(db: Session, entity: str, include_demo: bool) -> tuple[list[str], list[list]]:
    demo = _real(db)
    if entity == "precos":
        cols = ["presentation_id", "product_id", "substance_id", "company_id", "category", "form", "strength_mg", "pack_size", "price_type",
                "tax_rate", "observed_on", "value", "source_id"]
        q = db.query(PriceObservation, Presentation, MarketProduct).join(Presentation, Presentation.id == PriceObservation.presentation_id) \
            .join(MarketProduct, MarketProduct.id == Presentation.product_id).filter(PriceObservation.validation_status == "validado")
        if not include_demo:
            q = q.filter(PriceObservation.source_id != demo)
        rows = [[r.presentation_id, p.id, m.substance_id, m.company_id, m.category, p.pharmaceutical_form, p.strength_mg, p.pack_size,
                 r.price_type, r.tax_rate, r.observed_on.isoformat(), float(r.value), r.source_id] for r, p, m in q.limit(MAX_ROWS)]
    elif entity == "mercado":
        cols = ["product_id", "substance_id", "company_id", "category", "period", "channel", "units", "revenue", "source_id"]
        q = db.query(MarketObservation, MarketProduct).join(MarketProduct, MarketProduct.id == MarketObservation.product_id)
        if not include_demo:
            q = q.filter(MarketObservation.source_id != demo)
        rows = [[o.product_id, m.substance_id, m.company_id, m.category, o.period.isoformat(), o.channel, o.units, o.revenue, o.source_id]
                for o, m in q.limit(MAX_ROWS)]
    elif entity == "oportunidades":
        cols = ["id", "substance_id", "specialty_id", "status", "scores", "weights"]
        q = db.query(Opportunity)
        if not include_demo:
            q = q.filter(Opportunity.is_demo.is_(False))
        rows = [[o.id, o.substance_id, o.specialty_id, o.status, json.dumps(o.scores), json.dumps(o.weights)] for o in q.limit(MAX_ROWS)]
    else:
        raise HTTPException(400, "Conjunto inválido.")
    return cols, rows


class DatasetIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    entity: str = Field(pattern="^(precos|mercado|oportunidades)$")
    purpose: str = Field(pattern="^(treino|validacao|inferencia)$")
    include_demo: bool = False


@router.get("/datasets")
def datasets(_: User = Depends(current_user), db: Session = Depends(get_db)):
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    return [{"id": d.id, "name": d.name, "entity": d.entity, "purpose": d.purpose, "row_count": d.row_count, "includes_demo": d.includes_demo,
             "sha256": d.sha256[:12], "created_at": d.created_at, "created_by": names.get(d.created_by)}
            for d in db.query(DatasetVersion).order_by(DatasetVersion.created_at.desc()).limit(200)]


@router.post("/datasets")
def create_dataset(body: DatasetIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    cols, rows = _rows(db, body.entity, body.include_demo)
    if not rows:
        raise HTTPException(400, "Não há dados para congelar com esses critérios.")
    raw = json.dumps({"columns": cols, "rows": rows}, default=str, ensure_ascii=False).encode()
    d = DatasetVersion(name=clean_text(body.name, 160), entity=body.entity, purpose=body.purpose, filters={"include_demo": body.include_demo},
                       columns=cols, row_count=len(rows), includes_demo=body.include_demo, sha256=hashlib.sha256(raw).hexdigest(),
                       payload=gzip.compress(raw), created_by=admin.id)
    db.add(d)
    db.flush()
    log(db, admin, "dataset", d.id, "versão criada", label=d.name, new=f"{len(rows)} linhas")
    db.commit()
    return {"id": d.id, "row_count": d.row_count, "sha256": d.sha256}


@router.get("/datasets/{did}/csv")
def dataset_csv(did: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    d = db.get(DatasetVersion, did)
    if not d:
        raise HTTPException(404, "Versão não encontrada.")
    data = json.loads(gzip.decompress(d.payload))
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow(data["columns"])
    for r in data["rows"]:
        w.writerow([safe_cell(v) for v in r])
    log(db, user, "export", d.id, "download dataset", label=d.name)
    db.commit()
    return Response(buf.getvalue().encode("utf-8-sig"), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="dataset_{d.id}_{d.entity}_{date.today():%Y%m%d}.csv"'})


class ModelIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    version: str = Field(min_length=1, max_length=30)
    task: str = Field(min_length=2, max_length=40)
    train_dataset_id: int
    validation_dataset_id: int | None = None
    metrics: dict[str, float] = Field(default_factory=dict)
    notes: str | None = Field(default=None, max_length=4000)


@router.get("/models")
def models(_: User = Depends(current_user), db: Session = Depends(get_db)):
    names = {u.id: u.name for u in db.query(User.id, User.name)}
    return [{"id": m.id, "name": m.name, "version": m.version, "task": m.task, "train_dataset_id": m.train_dataset_id,
             "validation_dataset_id": m.validation_dataset_id, "metrics": m.metrics, "status": m.status, "notes": m.notes,
             "created_at": m.created_at, "created_by": names.get(m.created_by)} for m in db.query(ModelVersion).order_by(ModelVersion.created_at.desc())]


@router.post("/models")
def register_model(body: ModelIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    tr = db.get(DatasetVersion, body.train_dataset_id)
    if not tr or tr.purpose != "treino":
        raise HTTPException(400, "Escolha uma versão de dataset de treino.")
    if body.validation_dataset_id:
        va = db.get(DatasetVersion, body.validation_dataset_id)
        if not va or va.purpose != "validacao" or va.id == tr.id:
            raise HTTPException(400, "A validação precisa usar uma versão de dataset de validação diferente da de treino.")
    if tr.includes_demo:
        raise HTTPException(400, "Datasets com dados de demonstração não podem ser usados para registrar modelos.")
    if db.query(ModelVersion).filter_by(name=body.name, version=body.version).first():
        raise HTTPException(409, "Já existe essa versão do modelo.")
    m = ModelVersion(name=clean_text(body.name, 120), version=body.version, task=body.task, train_dataset_id=tr.id,
                     validation_dataset_id=body.validation_dataset_id, metrics=body.metrics, notes=clean_text(body.notes, 4000), created_by=admin.id)
    db.add(m)
    db.flush()
    log(db, admin, "model", m.id, "registro", label=f"{m.name} {m.version}")
    db.commit()
    return {"id": m.id}


class ModelStatusIn(BaseModel):
    status: str = Field(pattern="^(validado|rejeitado|aposentado)$")


@router.post("/models/{mid}/status")
def model_status(mid: int, body: ModelStatusIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    m = db.get(ModelVersion, mid)
    if not m:
        raise HTTPException(404, "Modelo não encontrado.")
    if body.status == "validado" and not m.validation_dataset_id:
        raise HTTPException(400, "Só é possível validar um modelo com dataset de validação e métricas registradas.")
    if body.status == "validado" and not m.metrics:
        raise HTTPException(400, "Registre as métricas de validação antes.")
    log(db, admin, "model", m.id, "status", label=f"{m.name} {m.version}", old=m.status, new=body.status)
    m.status, m.validated_by = body.status, admin.id
    db.commit()
    return {"ok": True}
