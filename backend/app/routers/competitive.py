"""Inteligência Competitiva: catálogo de produtos de mercado, apresentações, comparação e painéis."""
import io
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from openpyxl import Workbook
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from ..audit import log
from ..db import get_db
from ..intel_models import (Company, DataSource, MarketObservation, MarketProduct, Presentation, PriceObservation, RegulatoryEvent,
                            Substance)
from ..models import AuditLog, CompetitiveEvent, Specialty, User
from ..security import current_user, require_admin
from ..services.connectors.registry import ensure_sources
from ..services.exporter import safe_cell
from ..services.normalize import Matcher, form_canonical, parse_pack, parse_strength
from ..textnorm import clean_text, norm

router = APIRouter(prefix="/api/ci", tags=["competitive"])
CATEGORIES = ["Referência", "Novo", "Genérico", "Similar", "Biológico", "Específico", "Fitoterápico", "Outro"]
REG_STATUS = ["Válido", "Vencido", "Cancelado", "Caduco", "Em análise", "Indeferido", "Desconhecido"]


def _sources(db: Session) -> dict[int, DataSource]:
    return {s.id: s for s in db.query(DataSource)}


def _p_out(p: MarketProduct, srcs: dict, specs: dict) -> dict:
    s = srcs.get(p.source_id)
    return {"id": p.id, "brand_name": p.brand_name, "substance": p.substance.name if p.substance else None, "substance_id": p.substance_id,
            "company": p.company.name if p.company else None, "company_id": p.company_id, "is_libbs": p.is_libbs,
            "specialty": specs.get(p.specialty_id), "specialty_id": p.specialty_id, "therapeutic_class": p.therapeutic_class,
            "category": p.category, "registration_number": p.registration_number, "registration_status": p.registration_status,
            "registration_date": p.registration_date, "expiry_date": p.expiry_date, "indication": p.indication, "notes": p.notes,
            "source": s.name if s else None, "source_code": s.code if s else None, "batch_id": p.batch_id,
            "collected_at": p.collected_at, "updated_at": p.updated_at, "validation_status": p.validation_status,
            "validated_at": p.validated_at, "version": p.version, "asset_id": p.asset_id}


def _filtered(db: Session, q=None, specialty=None, company_id=None, substance_id=None, status=None, category=None, source=None, validation=None):
    query = db.query(MarketProduct).options(joinedload(MarketProduct.substance), joinedload(MarketProduct.company))
    if specialty:
        query = query.join(Specialty, Specialty.id == MarketProduct.specialty_id).filter(Specialty.code == specialty)
    if company_id:
        query = query.filter(MarketProduct.company_id == company_id)
    if substance_id:
        query = query.filter(MarketProduct.substance_id == substance_id)
    if status:
        query = query.filter(MarketProduct.registration_status == status)
    if category:
        query = query.filter(MarketProduct.category == category)
    if validation:
        query = query.filter(MarketProduct.validation_status == validation)
    if source:
        query = query.join(DataSource, DataSource.id == MarketProduct.source_id).filter(DataSource.code == source)
    if q:
        t = f"%{norm(q)}%"
        query = query.outerjoin(Substance, Substance.id == MarketProduct.substance_id).outerjoin(Company, Company.id == MarketProduct.company_id) \
            .filter(or_(Substance.name_norm.like(t), Company.name_norm.like(t), MarketProduct.dedupe_key.like(t),
                        MarketProduct.registration_number.like(f"%{q.strip()}%")))
    return query


@router.get("/products")
def products(q: str | None = Query(None, max_length=100), specialty: str | None = Query(None, max_length=20),
             company_id: int | None = None, substance_id: int | None = None, status: str | None = Query(None, max_length=30),
             category: str | None = Query(None, max_length=30), source: str | None = Query(None, max_length=40),
             validation: str | None = Query(None, pattern="^(pendente|validado|rejeitado)$"),
             page: int = Query(1, ge=1, le=5000), size: int = Query(50, ge=1, le=200),
             _: User = Depends(current_user), db: Session = Depends(get_db)):
    query = _filtered(db, q, specialty, company_id, substance_id, status, category, source, validation)
    total = query.count()
    items = query.order_by(MarketProduct.updated_at.desc(), MarketProduct.id.desc()).offset((page - 1) * size).limit(size).all()
    srcs, specs = _sources(db), {s.id: s.name for s in db.query(Specialty)}
    return {"total": total, "items": [_p_out(p, srcs, specs) for p in items]}


@router.get("/products/export")
def export(q: str | None = Query(None, max_length=100), specialty: str | None = Query(None, max_length=20),
           status: str | None = Query(None, max_length=30), category: str | None = Query(None, max_length=30),
           source: str | None = Query(None, max_length=40), user: User = Depends(current_user), db: Session = Depends(get_db)):
    items = _filtered(db, q, specialty, None, None, status, category, source).limit(20000).all()
    srcs, specs = _sources(db), {s.id: s.name for s in db.query(Specialty)}
    wb = Workbook()
    ws = wb.active
    ws.title = "Produtos"
    cols = ["brand_name", "substance", "company", "specialty", "category", "registration_number", "registration_status",
            "registration_date", "expiry_date", "therapeutic_class", "source", "collected_at", "validation_status"]
    ws.append(["Produto", "Substância", "Empresa", "Especialidade", "Categoria", "Registro", "Situação", "Data do registro",
               "Vencimento", "Classe terapêutica", "Fonte", "Coletado em", "Validação"])
    for p in items:
        d = _p_out(p, srcs, specs)
        ws.append([safe_cell(d[c]) for c in cols])
    out = io.BytesIO()
    wb.save(out)
    log(db, user, "export", None, "exportação", label=f"{len(items)} produtos de mercado")
    db.commit()
    return Response(out.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="Produtos_mercado_{date.today():%Y%m%d}.xlsx"'})


def _latest_prices(db: Session, pres_ids: list[int]) -> dict[int, dict]:
    if not pres_ids:
        return {}
    rows = db.query(PriceObservation).filter(PriceObservation.presentation_id.in_(pres_ids)).order_by(PriceObservation.observed_on.desc()).all()
    out: dict[int, dict] = defaultdict(dict)
    for r in rows:
        k = f"{r.price_type} {r.tax_rate}".strip()
        if k not in out[r.presentation_id]:
            out[r.presentation_id][k] = {"valor": float(r.value), "data": r.observed_on.isoformat()}
    return out


@router.get("/products/{pid}")
def product(pid: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    p = db.query(MarketProduct).options(joinedload(MarketProduct.substance), joinedload(MarketProduct.company),
                                        joinedload(MarketProduct.presentations)).filter(MarketProduct.id == pid).first()
    if not p:
        raise HTTPException(404, "Produto não encontrado.")
    srcs, specs = _sources(db), {s.id: s.name for s in db.query(Specialty)}
    d = _p_out(p, srcs, specs)
    lp = _latest_prices(db, [x.id for x in p.presentations])
    d["presentations"] = [{"id": x.id, "description": x.description, "form": x.pharmaceutical_form, "strength": x.strength_text,
                           "pack_size": x.pack_size, "ean": x.ean, "ggrem": x.ggrem, "validation_status": x.validation_status,
                           "source": srcs[x.source_id].name if x.source_id in srcs else None, "prices": lp.get(x.id, {})}
                          for x in sorted(p.presentations, key=lambda x: x.description)]
    d["events"] = [{"id": e.id, "kind": e.kind, "title": e.title, "event_date": e.event_date, "detected_at": e.detected_at,
                    "source": srcs[e.source_id].name if e.source_id in srcs else None}
                   for e in db.query(RegulatoryEvent).filter(RegulatoryEvent.product_id == p.id).order_by(RegulatoryEvent.detected_at.desc()).limit(50)]
    d["history"] = [{"at": h.at, "user_name": h.user_name, "action": h.action, "field": h.field, "old_value": h.old_value, "new_value": h.new_value}
                    for h in db.query(AuditLog).filter(AuditLog.entity == "market_product", AuditLog.entity_id == p.id).order_by(AuditLog.at.desc()).limit(100)]
    mk = db.query(MarketObservation).filter(MarketObservation.product_id == p.id).order_by(MarketObservation.period).all()
    d["market"] = [{"period": m.period.isoformat()[:7], "units": m.units, "revenue": m.revenue, "source": srcs[m.source_id].code if m.source_id in srcs else None} for m in mk]
    return d


class ProductIn(BaseModel):
    brand_name: str = Field(min_length=2, max_length=200)
    substance: str = Field(min_length=2, max_length=300)
    company: str = Field(min_length=2, max_length=200)
    specialty_id: int | None = None
    category: str | None = None
    registration_number: str | None = Field(default=None, max_length=40)
    registration_status: str = "Desconhecido"
    registration_date: date | None = None
    expiry_date: date | None = None
    therapeutic_class: str | None = Field(default=None, max_length=200)
    indication: str | None = Field(default=None, max_length=2000)
    notes: str | None = Field(default=None, max_length=4000)
    presentation: str | None = Field(default=None, max_length=300)


@router.post("/products")
def create_product(body: ProductIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.category and body.category not in CATEGORIES:
        raise HTTPException(400, "Categoria inválida.")
    if body.registration_status not in REG_STATUS:
        raise HTTPException(400, "Situação inválida.")
    m = Matcher(db)
    src = ensure_sources(db)["MANUAL"]
    ids = {}
    for ent, raw in (("substancia", body.substance), ("empresa", body.company)):
        res = m.match(ent, raw)
        if res["status"] == "sugerido":
            names = ", ".join(c["label"] for c in res["candidates"])
            raise HTTPException(409, f"'{raw}' parece ser {names}. Escreva exatamente como está no dicionário ou cadastre um de-para.")
        ids[ent] = res["id"] if res["status"] == "existente" else m.ensure(ent, res["key"], res["label"], src.id)
    reg = "".join(ch for ch in (body.registration_number or "") if ch.isdigit()) or None
    if reg and db.query(MarketProduct.id).filter(MarketProduct.registration_number == reg).first():
        raise HTTPException(409, "Já existe um produto com este número de registro.")
    now = datetime.now(timezone.utc)
    p = MarketProduct(brand_name=clean_text(body.brand_name, 200), substance_id=ids["substancia"], company_id=ids["empresa"],
                      specialty_id=body.specialty_id, category=body.category, registration_number=reg,
                      registration_status=body.registration_status, registration_date=body.registration_date, expiry_date=body.expiry_date,
                      therapeutic_class=clean_text(body.therapeutic_class, 200), indication=clean_text(body.indication, 2000),
                      notes=clean_text(body.notes, 4000), source_id=src.id, collected_at=now.date(), created_by=user.id,
                      validation_status="pendente")
    p.dedupe_key = f"{norm(p.brand_name)}|{p.company_id}|{p.substance_id}"
    db.add(p)
    db.flush()
    if body.presentation:
        st, mg, unit = parse_strength(body.presentation)
        db.add(Presentation(product_id=p.id, description=clean_text(body.presentation, 300), pharmaceutical_form=form_canonical(body.presentation),
                            strength_text=st, strength_mg=mg, strength_unit=unit, pack_size=parse_pack(body.presentation),
                            dedupe_key=norm(body.presentation), source_id=src.id, created_by=user.id, collected_at=now.date()))
    log(db, user, "market_product", p.id, "criação", label=p.brand_name)
    db.commit()
    return {"id": p.id}


class ProductPatch(BaseModel):
    version: int
    brand_name: str | None = Field(default=None, max_length=200)
    specialty_id: int | None = None
    category: str | None = None
    registration_status: str | None = None
    registration_date: date | None = None
    expiry_date: date | None = None
    therapeutic_class: str | None = Field(default=None, max_length=200)
    indication: str | None = Field(default=None, max_length=2000)
    notes: str | None = Field(default=None, max_length=4000)


@router.patch("/products/{pid}")
def patch_product(pid: int, body: ProductPatch, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = db.get(MarketProduct, pid)
    if not p:
        raise HTTPException(404, "Produto não encontrado.")
    if body.version != p.version:
        raise HTTPException(409, "Outra pessoa alterou este produto. Recarregue para ver a versão atual.")
    data = body.model_dump(exclude_unset=True)
    data.pop("version")
    if data.get("category") and data["category"] not in CATEGORIES:
        raise HTTPException(400, "Categoria inválida.")
    if data.get("registration_status") and data["registration_status"] not in REG_STATUS:
        raise HTTPException(400, "Situação inválida.")
    changed = False
    for k, v in data.items():
        v = clean_text(v, 4000) if isinstance(v, str) else v
        if getattr(p, k) != v:
            log(db, user, "market_product", p.id, "alteração", label=p.brand_name, field=k, old=getattr(p, k), new=v)
            setattr(p, k, v)
            changed = True
    if changed:
        p.version += 1
        p.updated_at = datetime.now(timezone.utc)
        p.validation_status = "pendente"   # editou: volta para validação
    db.commit()
    return {"ok": True, "version": p.version}


class ValidateIn(BaseModel):
    status: str = Field(pattern="^(validado|rejeitado|pendente)$")


@router.post("/products/{pid}/validation")
def validate_product(pid: int, body: ValidateIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    p = db.get(MarketProduct, pid)
    if not p:
        raise HTTPException(404, "Produto não encontrado.")
    log(db, admin, "market_product", p.id, "validação", label=p.brand_name, field="validation_status", old=p.validation_status, new=body.status)
    p.validation_status, p.validated_by, p.validated_at = body.status, admin.id, datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.delete("/products/{pid}")
def delete_product(pid: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    p = db.get(MarketProduct, pid)
    if not p:
        raise HTTPException(404, "Produto não encontrado.")
    log(db, admin, "market_product", p.id, "exclusão", label=p.brand_name)
    db.delete(p)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- comparação

@router.get("/compare")
def compare(ids: str = Query(..., max_length=200), _: User = Depends(current_user), db: Session = Depends(get_db)):
    try:
        id_list = [int(x) for x in ids.split(",") if x.strip()][:5]
    except ValueError:
        raise HTTPException(400, "Lista de produtos inválida.")
    if len(id_list) < 2:
        raise HTTPException(400, "Escolha pelo menos dois produtos.")
    prods = db.query(MarketProduct).options(joinedload(MarketProduct.substance), joinedload(MarketProduct.company),
                                            joinedload(MarketProduct.presentations)).filter(MarketProduct.id.in_(id_list)).all()
    srcs, specs = _sources(db), {s.id: s.name for s in db.query(Specialty)}
    all_pres = [x.id for p in prods for x in p.presentations]
    lp = _latest_prices(db, all_pres)
    mk = dict(db.query(MarketObservation.product_id, func.sum(MarketObservation.units))
              .filter(MarketObservation.product_id.in_(id_list), MarketObservation.period >= date.today().replace(day=1) - timedelta(days=365))
              .group_by(MarketObservation.product_id).all())
    out = []
    for p in sorted(prods, key=lambda x: id_list.index(x.id)):
        d = _p_out(p, srcs, specs)
        unit_prices = []
        for x in p.presentations:
            pmc = next((v["valor"] for k, v in lp.get(x.id, {}).items() if k.startswith("PMC")), None)
            if pmc and x.pack_size:
                unit_prices.append(pmc / x.pack_size)
        d["forms"] = sorted({x.pharmaceutical_form or "Não identificada" for x in p.presentations})
        d["strengths"] = sorted({x.strength_text or "?" for x in p.presentations})
        d["n_presentations"] = len(p.presentations)
        d["pmc_unit_min"] = round(min(unit_prices), 2) if unit_prices else None
        d["units_12m"] = mk.get(p.id)
        out.append(d)
    return out


# ---------------------------------------------------------------- painéis

@router.get("/dashboards")
def dashboards(specialty: str | None = Query(None, max_length=20), source: str | None = Query(None, max_length=40),
               _: User = Depends(current_user), db: Session = Depends(get_db)):
    base = _filtered(db, specialty=specialty, source=source)
    prods = base.all()
    if not prods:
        return {"vazio": True, "mensagem": "Ainda não há produtos de mercado cadastrados com esses filtros. Importe dados na Central de Dados."}
    specs = {s.id: s.name for s in db.query(Specialty)}
    by_spec = Counter(specs.get(p.specialty_id, "Sem especialidade") for p in prods)
    by_comp = Counter(p.company.name if p.company else "Sem empresa" for p in prods)
    by_cat = Counter(p.category or "Sem categoria" for p in prods)
    by_status = Counter(p.registration_status for p in prods)
    by_year = Counter(p.registration_date.year for p in prods if p.registration_date)
    years = sorted(by_year)
    # concorrentes por mercado (substância): quantas empresas diferentes com registro válido
    comp_by_sub = defaultdict(set)
    for p in prods:
        if p.registration_status == "Válido" and p.substance:
            comp_by_sub[p.substance.name].add(p.company_id)
    ids = [p.id for p in prods]
    since = datetime.now(timezone.utc) - timedelta(days=180)
    ev_q = db.query(RegulatoryEvent).filter(RegulatoryEvent.product_id.in_(ids), RegulatoryEvent.detected_at >= since).order_by(RegulatoryEvent.detected_at.desc())
    events = ev_q.limit(40).all()
    ev_month = Counter(e.detected_at.strftime("%Y-%m") for e in ev_q.limit(5000).all())
    # eventos ligados aos ativos do pipeline (módulo existente)
    ce_q = db.query(CompetitiveEvent).filter(CompetitiveEvent.event_date >= date.today() - timedelta(days=180))
    if specialty:
        from ..models import Asset
        ce_q = ce_q.join(Asset, Asset.id == CompetitiveEvent.asset_id).join(Specialty, Specialty.id == Asset.specialty_id).filter(Specialty.code == specialty)
    asset_events = ce_q.order_by(CompetitiveEvent.event_date.desc()).limit(20).all()
    srcs = _sources(db)
    demo = sum(1 for p in prods if srcs.get(p.source_id) and srcs[p.source_id].code == "DEMO")
    return {
        "vazio": False, "total": len(prods), "demo": demo,
        "por_especialidade": [{"label": k, "value": v} for k, v in by_spec.most_common()],
        "por_empresa": [{"label": k, "value": v} for k, v in by_comp.most_common(12)],
        "por_categoria": [{"label": k, "value": v} for k, v in by_cat.most_common()],
        "por_situacao": [{"label": k, "value": v} for k, v in by_status.most_common()],
        "registros_por_ano": [{"label": str(y), "value": by_year[y]} for y in years[-15:]],
        "concorrentes_por_mercado": [{"label": k, "value": len(v)} for k, v in sorted(comp_by_sub.items(), key=lambda x: -len(x[1]))[:12]],
        "eventos_por_mes": [{"label": k, "value": v} for k, v in sorted(ev_month.items())],
        "movimentos": [{"tipo": e.kind, "titulo": e.title, "data": (e.event_date or e.detected_at.date()).isoformat(),
                        "produto_id": e.product_id, "fonte": srcs[e.source_id].code if e.source_id in srcs else None} for e in events],
        "movimentos_ativos": [{"tipo": e.kind, "titulo": f"{e.company or 'Concorrente'}: {e.kind}", "data": e.event_date.isoformat() if e.event_date else None,
                               "ativo_id": e.asset_id} for e in asset_events],
    }


@router.get("/presentations/compare")
def compare_presentations(substance_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    """Comparação entre apresentações de uma substância: forma, concentração, embalagem e preço por unidade."""
    rows = db.query(Presentation, MarketProduct).join(MarketProduct, MarketProduct.id == Presentation.product_id) \
        .filter(MarketProduct.substance_id == substance_id).options(joinedload(MarketProduct.company)).all()
    lp = _latest_prices(db, [p.id for p, _ in rows])
    out = []
    for pres, prod in rows:
        prices = lp.get(pres.id, {})
        pmc = next((v for k, v in prices.items() if k.startswith("PMC")), None)
        out.append({"presentation_id": pres.id, "product_id": prod.id, "product": prod.brand_name, "company": prod.company.name if prod.company else None,
                    "category": prod.category, "form": pres.pharmaceutical_form, "strength": pres.strength_text, "pack_size": pres.pack_size,
                    "pmc": pmc["valor"] if pmc else None, "pmc_date": pmc["data"] if pmc else None,
                    "pmc_unit": round(pmc["valor"] / pres.pack_size, 4) if pmc and pres.pack_size else None})
    out.sort(key=lambda r: (r["form"] or "", r["strength"] or "", r["pmc_unit"] or 1e12))
    return out


@router.get("/lookup")
def lookup(q: str = Query(..., min_length=2, max_length=100), _: User = Depends(current_user), db: Session = Depends(get_db)):
    t = f"%{norm(q)}%"
    subs = db.query(Substance).filter(Substance.name_norm.like(t)).order_by(Substance.name).limit(10).all()
    comps = db.query(Company).filter(Company.name_norm.like(t)).order_by(Company.name).limit(10).all()
    prods = db.query(MarketProduct).filter(MarketProduct.dedupe_key.like(t)).order_by(MarketProduct.brand_name).limit(10).all()
    return {"substancias": [{"id": s.id, "name": s.name} for s in subs], "empresas": [{"id": c.id, "name": c.name} for c in comps],
            "produtos": [{"id": p.id, "name": p.brand_name} for p in prods]}

