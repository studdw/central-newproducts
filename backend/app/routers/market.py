"""Análises de Mercado: concorrência por substância, estudos de preço e avaliação preliminar de oportunidades.

Toda resposta separa a natureza da informação:
- fato: dado registrado, com fonte
- calculo: resultado de conta sobre fatos (média, mediana, variação)
- estimativa / hipotese: valores informados pela equipe (cenários e premissas)
"""
import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session, joinedload

from ..audit import log
from ..db import get_db
from ..intel_models import (DataSource, MarketObservation, MarketProduct, Opportunity, Presentation, PriceObservation, PriceScenario,
                            RegulatoryEvent, Substance)
from ..models import Asset, Document, Specialty, User
from ..security import current_user
from ..textnorm import clean_text

router = APIRouter(prefix="/api/market", tags=["market"])
CRITERIA = {"mercado": "Atratividade do mercado", "concorrencia": "Intensidade competitiva (5 = pouca)", "regulatorio": "Facilidade regulatória",
            "dados": "Disponibilidade de dados", "preco": "Espaço de preço", "risco": "Risco (5 = baixo)"}
NATURES = {"fato", "calculo", "estimativa", "hipotese"}


def _srcs(db):
    return {s.id: s for s in db.query(DataSource)}


def _quart(vals: list[float]) -> tuple[float, float]:
    if len(vals) < 4:
        return min(vals), max(vals)
    q = statistics.quantiles(vals, n=4, method="inclusive")
    return q[0], q[2]


# ---------------------------------------------------------------- concorrência

@router.get("/competition/{substance_id}")
def competition(substance_id: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    s = db.get(Substance, substance_id)
    if not s:
        raise HTTPException(404, "Substância não encontrada.")
    srcs = _srcs(db)
    prods = db.query(MarketProduct).options(joinedload(MarketProduct.company), joinedload(MarketProduct.presentations)) \
        .filter(MarketProduct.substance_id == s.id).all()
    if not prods:
        return {"substancia": s.name, "vazio": True, "mensagem": "Nenhum produto cadastrado com esta substância. Importe dados na Central de Dados."}
    pres_ids = [x.id for p in prods for x in p.presentations]
    prices = db.query(PriceObservation).filter(PriceObservation.presentation_id.in_(pres_ids)).order_by(PriceObservation.observed_on).all() if pres_ids else []
    latest = {}
    for r in prices:
        if r.price_type == "PMC":
            latest[r.presentation_id] = r
    pres_rows = []
    for p in prods:
        for x in p.presentations:
            r = latest.get(x.id)
            pres_rows.append({"produto": p.brand_name, "produto_id": p.id, "empresa": p.company.name if p.company else None, "categoria": p.category,
                              "apresentacao": x.description, "forma": x.pharmaceutical_form, "concentracao": x.strength_text, "embalagem": x.pack_size,
                              "pmc": float(r.value) if r else None, "pmc_data": r.observed_on.isoformat() if r else None,
                              "pmc_unidade": round(float(r.value) / x.pack_size, 4) if r and x.pack_size else None,
                              "fonte": srcs[r.source_id].code if r and r.source_id in srcs else None})
    companies = defaultdict(lambda: {"produtos": 0, "validos": 0, "categorias": set()})
    for p in prods:
        c = companies[p.company.name if p.company else "Sem empresa"]
        c["produtos"] += 1
        c["validos"] += p.registration_status == "Válido"
        c["categorias"].add(p.category or "?")
    events = db.query(RegulatoryEvent).filter(RegulatoryEvent.product_id.in_([p.id for p in prods])).order_by(RegulatoryEvent.detected_at.desc()).limit(30).all()
    series = defaultdict(float)
    for m in db.query(MarketObservation).filter(MarketObservation.product_id.in_([p.id for p in prods])):
        series[m.period.isoformat()[:7]] += m.units or 0
    demo = sum(1 for p in prods if p.source_id in srcs and srcs[p.source_id].code == "DEMO")
    return {
        "substancia": s.name, "classe": s.therapeutic_class, "vazio": False, "produtos_demo": demo,
        "resumo": {"produtos": len(prods), "empresas": len(companies), "validos": sum(1 for p in prods if p.registration_status == "Válido"),
                   "apresentacoes": len(pres_rows), "com_preco": sum(1 for r in pres_rows if r["pmc"] is not None)},
        "empresas": [{"empresa": k, "produtos": v["produtos"], "registros_validos": v["validos"], "categorias": sorted(v["categorias"])}
                     for k, v in sorted(companies.items(), key=lambda x: -x[1]["produtos"])],
        "produtos": [{"id": p.id, "produto": p.brand_name, "empresa": p.company.name if p.company else None, "categoria": p.category,
                      "situacao": p.registration_status, "registro": p.registration_number,
                      "data_registro": p.registration_date.isoformat() if p.registration_date else None,
                      "fonte": srcs[p.source_id].code if p.source_id in srcs else None, "validacao": p.validation_status} for p in prods],
        "apresentacoes": sorted(pres_rows, key=lambda r: (r["forma"] or "", r["concentracao"] or "", r["pmc_unidade"] or 1e12)),
        "eventos": [{"tipo": e.kind, "titulo": e.title, "data": (e.event_date or e.detected_at.date()).isoformat()} for e in events],
        "mercado_unidades": [{"label": k, "value": round(v)} for k, v in sorted(series.items())],
    }


# ---------------------------------------------------------------- estudo de preços

@router.get("/prices")
def price_study(substance_id: int, form: str | None = Query(None, max_length=120), strength: str | None = Query(None, max_length=120),
                price_type: str = Query("PMC", pattern="^(PF|PMC|PMVG|Praticado|Compra pública)$"), tax_rate: str | None = Query(None, max_length=20),
                _: User = Depends(current_user), db: Session = Depends(get_db)):
    s = db.get(Substance, substance_id)
    if not s:
        raise HTTPException(404, "Substância não encontrada.")
    q = db.query(PriceObservation, Presentation, MarketProduct).join(Presentation, Presentation.id == PriceObservation.presentation_id) \
        .join(MarketProduct, MarketProduct.id == Presentation.product_id).options(joinedload(MarketProduct.company)) \
        .filter(MarketProduct.substance_id == s.id, PriceObservation.price_type == price_type)
    if form:
        q = q.filter(Presentation.pharmaceutical_form == form)
    if strength:
        q = q.filter(Presentation.strength_text == strength)
    rows = q.order_by(PriceObservation.observed_on).all()
    rates = sorted({r.tax_rate for r, _, _ in rows})
    if rows and tax_rate is None:
        tax_rate = max(rates, key=lambda t: sum(1 for r, _, _ in rows if r.tax_rate == t))
    rows = [x for x in rows if x[0].tax_rate == (tax_rate or "")]
    forms = sorted({p.pharmaceutical_form for _, p, _ in db.query(PriceObservation, Presentation, MarketProduct)
                    .join(Presentation, Presentation.id == PriceObservation.presentation_id)
                    .join(MarketProduct, MarketProduct.id == Presentation.product_id).filter(MarketProduct.substance_id == s.id).limit(5000) if p.pharmaceutical_form})
    strengths = sorted({p.strength_text for _, p, _ in rows if p.strength_text})
    srcs = _srcs(db)
    scen = db.query(PriceScenario).filter(PriceScenario.substance_id == s.id).order_by(PriceScenario.created_at.desc()).all()
    base = {"substancia": s.name, "tipo": price_type, "aliquota": tax_rate, "aliquotas": rates, "formas": forms, "concentracoes": strengths,
            "cenarios": [{"id": c.id, "nome": c.name, "forma": c.pharmaceutical_form, "valor_unidade": c.unit_value, "natureza": c.nature,
                          "justificativa": c.rationale} for c in scen]}
    if not rows:
        return {**base, "vazio": True, "mensagem": "Não há preços observados para esta combinação. Importe a lista CMED ou outra fonte na Central de Dados."}

    latest: dict[int, tuple] = {}
    hist: dict[str, list[float]] = defaultdict(list)
    first_last: dict[int, list] = {}
    for r, p, prod in rows:
        latest[p.id] = (r, p, prod)
        if p.pack_size:
            hist[r.observed_on.isoformat()[:7]].append(float(r.value) / p.pack_size)
        fl = first_last.setdefault(p.id, [r, r])
        fl[1] = r
    table = []
    for pid, (r, p, prod) in latest.items():
        unit = float(r.value) / p.pack_size if p.pack_size else None
        per_mg = unit / p.strength_mg if unit and p.strength_mg else None
        f, l = first_last[pid]
        var = (float(l.value) / float(f.value) - 1) * 100 if float(f.value) and f.observed_on != l.observed_on else None
        table.append({"presentation_id": pid, "produto_id": prod.id, "produto": prod.brand_name, "empresa": prod.company.name if prod.company else None,
                      "categoria": prod.category, "apresentacao": p.description, "forma": p.pharmaceutical_form, "concentracao": p.strength_text,
                      "embalagem": p.pack_size, "valor": float(r.value), "data": r.observed_on.isoformat(),
                      "valor_unidade": round(unit, 4) if unit else None, "valor_mg": round(per_mg, 5) if per_mg else None,
                      "variacao_pct": round(var, 1) if var is not None else None, "desde": f.observed_on.isoformat(),
                      "fonte": srcs[r.source_id].code if r.source_id in srcs else None})
    units = [t["valor_unidade"] for t in table if t["valor_unidade"]]
    stats = None
    if units:
        q1, q3 = _quart(units)
        iqr = q3 - q1
        lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
        for t in table:
            v = t["valor_unidade"]
            t["discrepante"] = bool(v and len(units) >= 4 and (v < lo or v > hi))
        stats = {"n": len(units), "media": round(statistics.mean(units), 4), "mediana": round(statistics.median(units), 4),
                 "minimo": round(min(units), 4), "maximo": round(max(units), 4), "q1": round(q1, 4), "q3": round(q3, 4),
                 "desvio_padrao": round(statistics.pstdev(units), 4), "discrepantes": sum(1 for t in table if t.get("discrepante")),
                 "natureza": "calculo", "base": "Preço por unidade (comprimido, cápsula, frasco...) da observação mais recente de cada apresentação."}
        for c in base["cenarios"]:
            c["vs_mediana_pct"] = round((c["valor_unidade"] / stats["mediana"] - 1) * 100, 1) if stats["mediana"] else None
    table.sort(key=lambda t: (t["valor_unidade"] is None, t["valor_unidade"] or 0))
    history = [{"label": k, "value": round(statistics.median(v), 4)} for k, v in sorted(hist.items())]
    demo = sum(1 for t in table if t["fonte"] == "DEMO")
    return {**base, "vazio": False, "estatisticas": stats, "tabela": table, "historico_mediana_unidade": history, "observacoes_demo": demo}


class ScenarioIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    substance_id: int
    pharmaceutical_form: str | None = Field(default=None, max_length=120)
    price_type: str = Field(default="PMC", pattern="^(PF|PMC|PMVG|Praticado|Compra pública)$")
    unit_value: float = Field(gt=0, lt=1_000_000)
    nature: str = Field(default="estimativa", pattern="^(estimativa|hipotese)$")
    rationale: str | None = Field(default=None, max_length=2000)


@router.post("/scenarios")
def add_scenario(body: ScenarioIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(Substance, body.substance_id):
        raise HTTPException(400, "Substância inválida.")
    sc = PriceScenario(name=clean_text(body.name, 160), substance_id=body.substance_id, pharmaceutical_form=body.pharmaceutical_form,
                       price_type=body.price_type, unit_value=body.unit_value, nature=body.nature, rationale=clean_text(body.rationale, 2000),
                       created_by=user.id)
    db.add(sc)
    db.flush()
    log(db, user, "price_scenario", sc.id, "criação", label=sc.name, new=f"{sc.unit_value} ({sc.nature})")
    db.commit()
    return {"id": sc.id}


@router.delete("/scenarios/{sid}")
def del_scenario(sid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sc = db.get(PriceScenario, sid)
    if not sc:
        raise HTTPException(404, "Cenário não encontrado.")
    if user.role != "admin" and sc.created_by != user.id:
        raise HTTPException(403, "Somente quem criou ou um administrador pode excluir.")
    log(db, user, "price_scenario", sc.id, "exclusão", label=sc.name)
    db.delete(sc)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- oportunidades

class Assumption(BaseModel):
    texto: str = Field(min_length=2, max_length=300)
    natureza: str
    fonte: str | None = Field(default=None, max_length=200)

    @field_validator("natureza")
    @classmethod
    def _n(cls, v):
        if v not in NATURES:
            raise ValueError("Natureza deve ser fato, calculo, estimativa ou hipotese")
        return v


class OpportunityIn(BaseModel):
    version: int | None = None
    title: str = Field(min_length=2, max_length=200)
    asset_id: int | None = None
    substance_id: int | None = None
    specialty_id: int | None = None
    target_market: str | None = Field(default=None, max_length=4000)
    competition: str | None = Field(default=None, max_length=4000)
    regulatory: str | None = Field(default=None, max_length=4000)
    data_availability: str | None = Field(default=None, max_length=4000)
    prices: str | None = Field(default=None, max_length=4000)
    risks: str | None = Field(default=None, max_length=4000)
    assumptions: list[Assumption] = Field(default_factory=list, max_length=40)
    scores: dict[str, int] = Field(default_factory=dict)
    weights: dict[str, float] = Field(default_factory=dict)
    status: str = Field(default="Em análise", pattern="^(Em análise|Em comitê|Arquivada)$")

    @field_validator("scores")
    @classmethod
    def _s(cls, v):
        for k, x in v.items():
            if k not in CRITERIA or not 1 <= int(x) <= 5:
                raise ValueError("Notas devem ser de 1 a 5 nos critérios definidos")
        return v

    @field_validator("weights")
    @classmethod
    def _w(cls, v):
        for k, x in v.items():
            if k not in CRITERIA or not 0 <= float(x) <= 5:
                raise ValueError("Pesos devem ser de 0 a 5")
        return v


def _score(o: Opportunity) -> float | None:
    sc = o.scores or {}
    w = {k: float((o.weights or {}).get(k, 1)) for k in sc}
    tw = sum(w.values())
    return round(sum(sc[k] * w[k] for k in sc) / tw, 2) if sc and tw else None


def _data_check(db: Session, o: Opportunity) -> dict:
    """Disponibilidade de dados calculada a partir do que existe na aplicação (fatos)."""
    if not o.substance_id:
        return {"produtos": 0, "empresas": 0, "apresentacoes_com_preco": 0, "meses_mercado": 0, "eventos_180d": 0, "documentos": 0,
                "faltando": ["Vincule uma substância para cruzar com a Central de Dados."]}
    prods = db.query(MarketProduct).filter(MarketProduct.substance_id == o.substance_id).all()
    pids = [p.id for p in prods]
    pres = [i for (i,) in db.query(Presentation.id).filter(Presentation.product_id.in_(pids))] if pids else []
    with_price = db.query(PriceObservation.presentation_id).filter(PriceObservation.presentation_id.in_(pres)).distinct().count() if pres else 0
    months = db.query(MarketObservation.period).filter(MarketObservation.product_id.in_(pids)).distinct().count() if pids else 0
    since = datetime.now(timezone.utc) - timedelta(days=180)
    evs = db.query(RegulatoryEvent).filter(RegulatoryEvent.product_id.in_(pids), RegulatoryEvent.detected_at >= since).count() if pids else 0
    docs = db.query(Document).filter(Document.asset_id == o.asset_id).count() if o.asset_id else 0
    falt = []
    if not pids:
        falt.append("Nenhum produto concorrente cadastrado.")
    if not with_price:
        falt.append("Nenhum preço observado.")
    if months < 12:
        falt.append(f"Dados de mercado com {months} mês(es); recomendável 12 ou mais.")
    if not o.asset_id:
        falt.append("Sem ativo do pipeline vinculado.")
    elif not docs:
        falt.append("Ativo vinculado sem documentos (FV, pareceres).")
    return {"produtos": len(pids), "empresas": len({p.company_id for p in prods}), "apresentacoes_com_preco": with_price,
            "meses_mercado": months, "eventos_180d": evs, "documentos": docs, "faltando": falt}


def _o_out(db, o: Opportunity, names, subs, specs, assets, detail=False) -> dict:
    d = {"id": o.id, "title": o.title, "status": o.status, "substance_id": o.substance_id, "substance": subs.get(o.substance_id),
         "specialty_id": o.specialty_id, "specialty": specs.get(o.specialty_id), "asset_id": o.asset_id, "asset": assets.get(o.asset_id),
         "scores": o.scores or {}, "weights": o.weights or {}, "score": _score(o), "is_demo": o.is_demo, "version": o.version,
         "updated_at": o.updated_at, "created_by": names.get(o.created_by)}
    if detail:
        d.update({k: getattr(o, k) for k in ("target_market", "competition", "regulatory", "data_availability", "prices", "risks")})
        d["assumptions"] = o.assumptions or []
        d["dados"] = _data_check(db, o)
    return d


def _maps(db):
    return ({u.id: u.name for u in db.query(User.id, User.name)}, {s.id: s.name for s in db.query(Substance.id, Substance.name)},
            {s.id: s.name for s in db.query(Specialty)}, {a.id: a.name for a in db.query(Asset.id, Asset.name)})


@router.get("/opportunities")
def opportunities(_: User = Depends(current_user), db: Session = Depends(get_db)):
    names, subs, specs, assets = _maps(db)
    return {"criterios": CRITERIA, "itens": [_o_out(db, o, names, subs, specs, assets) for o in db.query(Opportunity).order_by(Opportunity.updated_at.desc()).limit(300)]}


@router.get("/opportunities/compare")
def compare_opps(ids: str = Query(..., max_length=200), _: User = Depends(current_user), db: Session = Depends(get_db)):
    try:
        id_list = [int(x) for x in ids.split(",") if x.strip()][:6]
    except ValueError:
        raise HTTPException(400, "Lista inválida.")
    names, subs, specs, assets = _maps(db)
    items = [_o_out(db, o, names, subs, specs, assets, detail=True) for o in db.query(Opportunity).filter(Opportunity.id.in_(id_list))]
    return {"criterios": CRITERIA, "itens": items,
            "aviso": "A pontuação é um apoio à discussão, calculada com as notas e pesos dados pela equipe. Não é recomendação de investimento."}


@router.get("/opportunities/{oid}")
def get_opp(oid: int, _: User = Depends(current_user), db: Session = Depends(get_db)):
    o = db.get(Opportunity, oid)
    if not o:
        raise HTTPException(404, "Oportunidade não encontrada.")
    names, subs, specs, assets = _maps(db)
    return {"criterios": CRITERIA, **_o_out(db, o, names, subs, specs, assets, detail=True)}


def _apply(o: Opportunity, body: OpportunityIn):
    o.title = clean_text(body.title, 200)
    for k in ("asset_id", "substance_id", "specialty_id", "status"):
        setattr(o, k, getattr(body, k))
    for k in ("target_market", "competition", "regulatory", "data_availability", "prices", "risks"):
        setattr(o, k, clean_text(getattr(body, k), 4000))
    o.assumptions = [a.model_dump() for a in body.assumptions]
    o.scores = {k: int(v) for k, v in body.scores.items()}
    o.weights = {k: float(v) for k, v in body.weights.items()}
    o.updated_at = datetime.now(timezone.utc)


@router.post("/opportunities")
def create_opp(body: OpportunityIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = Opportunity(created_by=user.id)
    _apply(o, body)
    db.add(o)
    db.flush()
    log(db, user, "opportunity", o.id, "criação", label=o.title)
    db.commit()
    return {"id": o.id}


@router.put("/opportunities/{oid}")
def update_opp(oid: int, body: OpportunityIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = db.get(Opportunity, oid)
    if not o:
        raise HTTPException(404, "Oportunidade não encontrada.")
    if body.version is not None and body.version != o.version:
        raise HTTPException(409, "Outra pessoa alterou esta oportunidade. Recarregue para ver a versão atual.")
    before = {"scores": o.scores, "status": o.status}
    _apply(o, body)
    o.version += 1
    log(db, user, "opportunity", o.id, "alteração", label=o.title, old=str(before), new=str({"scores": o.scores, "status": o.status}))
    db.commit()
    return {"ok": True, "version": o.version}


@router.delete("/opportunities/{oid}")
def delete_opp(oid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = db.get(Opportunity, oid)
    if not o:
        raise HTTPException(404, "Oportunidade não encontrada.")
    if user.role != "admin" and o.created_by != user.id:
        raise HTTPException(403, "Somente quem criou ou um administrador pode excluir.")
    log(db, user, "opportunity", o.id, "exclusão", label=o.title)
    db.delete(o)
    db.commit()
    return {"ok": True}

