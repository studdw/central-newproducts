"""Verificações de qualidade da Central de Dados: duplicidades, inconsistências e lacunas."""
import difflib
import statistics
from collections import defaultdict
from datetime import date

from sqlalchemy.orm import Session

from ..intel_models import Alias, Company, MarketProduct, Presentation, PriceObservation, Substance

LIMIT = 300


def run_checks(db: Session) -> list[dict]:
    issues: list[dict] = []
    today = date.today()

    def add(sev, ent, eid, label, msg, hint=None):
        if len(issues) < LIMIT:
            issues.append({"severidade": sev, "entidade": ent, "id": eid, "registro": label, "problema": msg, "sugestao": hint})

    # substâncias e empresas parecidas que não estão ligadas por de-para
    linked = {(a.entity, a.raw_norm) for a in db.query(Alias).filter(Alias.status != "sugerido")}
    for ent, model in (("substancia", Substance), ("empresa", Company)):
        items = [(o.id, o.name, o.name_norm) for o in db.query(model.id, model.name, model.name_norm).limit(3000)]
        for i in range(len(items)):
            for j in range(i + 1, min(len(items), i + 400)):
                a, b = items[i], items[j]
                if abs(len(a[2]) - len(b[2])) > 6:
                    continue
                r = difflib.SequenceMatcher(None, a[2], b[2]).ratio()
                if r >= 0.9 and (ent, a[2]) not in linked and (ent, b[2]) not in linked:
                    add("media", ent, a[0], f"{a[1]} / {b[1]}", f"Possível duplicidade ({round(r * 100)}% de semelhança).",
                        "Una os registros no Dicionário se forem a mesma coisa.")

    prods = db.query(MarketProduct).all()
    keys = defaultdict(list)
    for p in prods:
        keys[(p.registration_number or "", p.dedupe_key)].append(p)
        if not p.substance_id:
            add("alta", "produto", p.id, p.brand_name, "Produto sem princípio ativo vinculado.", "Edite o produto ou valide o de-para pendente.")
        if not p.company_id:
            add("media", "produto", p.id, p.brand_name, "Produto sem empresa vinculada.")
        if p.expiry_date and p.expiry_date < today and p.registration_status == "Válido":
            add("alta", "produto", p.id, p.brand_name, f"Registro válido, mas vencido em {p.expiry_date.strftime('%d/%m/%Y')}.",
                "Confirme a situação na Anvisa.")
        if p.validation_status == "pendente":
            add("baixa", "produto", p.id, p.brand_name, "Registro ainda não validado por uma pessoa.")
    for (reg, _), group in keys.items():
        if len(group) > 1:
            add("alta", "produto", group[0].id, group[0].brand_name, f"{len(group)} produtos com a mesma chave (registro {reg or 'vazio'}).",
                "Mantenha um e remova os demais.")

    with_price = {pid for (pid,) in db.query(PriceObservation.presentation_id).distinct()}
    pres_rows = db.query(Presentation.id, Presentation.description, Presentation.product_id, Presentation.pharmaceutical_form).all()
    sem_preco = [p for p in pres_rows if p.id not in with_price]
    if sem_preco:
        add("baixa", "apresentacao", sem_preco[0].id, f"{len(sem_preco)} apresentação(ões)", "Apresentações sem nenhum preço observado.")
    for p in pres_rows:
        if not p.pharmaceutical_form:
            add("baixa", "apresentacao", p.id, p.description, "Forma farmacêutica não identificada.", "Cadastre a forma no dicionário de formas.")

    # preços discrepantes: PMC por unidade muito distante dos pares com mesma substância, forma e concentração
    rows = db.query(PriceObservation.presentation_id, PriceObservation.value, Presentation.pack_size, Presentation.strength_mg,
                    Presentation.pharmaceutical_form, MarketProduct.substance_id, MarketProduct.brand_name) \
        .join(Presentation, Presentation.id == PriceObservation.presentation_id) \
        .join(MarketProduct, MarketProduct.id == Presentation.product_id) \
        .filter(PriceObservation.price_type == "PMC").order_by(PriceObservation.observed_on.desc()).limit(20000).all()
    latest = {}
    for r in rows:
        latest.setdefault(r.presentation_id, r)
    groups = defaultdict(list)
    for r in latest.values():
        if r.pack_size:
            groups[(r.substance_id, r.pharmaceutical_form, r.strength_mg)].append((float(r.value) / r.pack_size, r))
    for g in groups.values():
        if len(g) < 4:
            continue
        med = statistics.median(v for v, _ in g)
        for v, r in g:
            if med and (v > 3 * med or v < med / 3):
                add("media", "preco", r.presentation_id, r.brand_name,
                    f"PMC por unidade (R$ {v:.2f}) muito distante da mediana dos pares (R$ {med:.2f}).", "Confira a embalagem e o valor na fonte.")
    order = {"alta": 0, "media": 1, "baixa": 2}
    issues.sort(key=lambda i: order[i["severidade"]])
    return issues
