"""Dados de demonstração da Central de Dados e da Inteligência Competitiva.

TUDO aqui é fictício: marcas, empresas (exceto a própria Libbs como dona dos produtos de exemplo),
números de registro (começam com 9, formato que não existe na Anvisa), preços, vendas e eventos.
As substâncias são reais apenas para a demonstração fazer sentido.
Todos os registros usam a fonte DEMO e são removidos em bloco por remove_demo().
"""
import random
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from ..intel_models import (Alias, Company, MarketObservation, MarketProduct, Opportunity, Presentation, PriceObservation,
                            PriceScenario, RegulatoryEvent, Substance, WatchItem)
from ..models import Specialty
from ..textnorm import norm
from .connectors.registry import ensure_sources
from .normalize import company_key, parse_strength, substance_key

DEMO_TAG = "[Demo]"

# (especialidade, substância, classe terapêutica, [(forma, [concentrações]), ...], preço base por unidade do referência em R$)
SUBSTANCES = [
    ("CARDIO", "Semaglutida", "Agonista GLP-1", [("Comprimido", ["3 mg", "7 mg", "14 mg"]), ("Solução injetável", ["1,34 mg/ml"])], 32.0),
    ("CARDIO", "Tirzepatida", "Agonista GIP/GLP-1", [("Solução injetável", ["2,5 mg", "5 mg", "7,5 mg"])], 290.0),
    ("CARDIO", "Rosuvastatina", "Estatina", [("Comprimido revestido", ["10 mg", "20 mg"])], 3.2),
    ("CARDIO", "Ezetimiba + Sinvastatina", "Hipolipemiante", [("Comprimido", ["10 mg + 20 mg", "10 mg + 40 mg"])], 4.1),
    ("CARDIO", "Olmesartana", "Bloqueador AT1", [("Comprimido revestido", ["20 mg", "40 mg"])], 2.6),
    ("CARDIO", "Anlodipino", "Bloqueador de canal de cálcio", [("Comprimido", ["5 mg", "10 mg"])], 0.9),
    ("CARDIO", "Dapagliflozina", "Inibidor de SGLT2", [("Comprimido revestido", ["10 mg"])], 5.8),
    ("CARDIO", "Empagliflozina", "Inibidor de SGLT2", [("Comprimido revestido", ["10 mg", "25 mg"])], 6.1),
    ("CARDIO", "Rivaroxabana", "Anticoagulante", [("Comprimido revestido", ["15 mg", "20 mg"])], 7.4),
    ("CARDIO", "Edoxabana", "Anticoagulante", [("Comprimido revestido", ["30 mg", "60 mg"])], 7.9),
    ("CARDIO", "Sacubitril + Valsartana", "Inibidor de neprilisina", [("Comprimido revestido", ["49 mg + 51 mg", "97 mg + 103 mg"])], 8.8),
    ("CARDIO", "Ácido bempedoico", "Hipolipemiante", [("Comprimido revestido", ["180 mg"])], 6.9),
    ("SNC", "Escitalopram", "Antidepressivo ISRS", [("Comprimido revestido", ["10 mg", "20 mg"])], 2.9),
    ("SNC", "Vortioxetina", "Antidepressivo multimodal", [("Comprimido revestido", ["10 mg", "20 mg"])], 7.2),
    ("SNC", "Desvenlafaxina", "Antidepressivo IRSN", [("Comprimido de liberação prolongada", ["50 mg", "100 mg"])], 5.1),
    ("SNC", "Brexpiprazol", "Antipsicótico atípico", [("Comprimido", ["1 mg", "2 mg"])], 11.5),
    ("SNC", "Lurasidona", "Antipsicótico atípico", [("Comprimido revestido", ["40 mg", "80 mg"])], 9.7),
    ("SNC", "Quetiapina", "Antipsicótico atípico", [("Comprimido de liberação prolongada", ["50 mg", "300 mg"])], 3.6),
    ("SNC", "Lamotrigina", "Anticonvulsivante", [("Comprimido", ["25 mg", "100 mg"])], 1.4),
    ("SNC", "Lemborexante", "Antagonista de orexina", [("Comprimido revestido", ["5 mg", "10 mg"])], 6.4),
    ("SNC", "Zolpidem", "Hipnótico", [("Comprimido revestido", ["10 mg"])], 1.8),
    ("SNC", "Rimegepanto", "Antagonista de CGRP", [("Comprimido orodispersível", ["75 mg"])], 58.0),
    ("SNC", "Lisdexanfetamina", "Psicoestimulante", [("Cápsula", ["30 mg", "50 mg"])], 9.9),
    ("SNC", "Pregabalina", "Gabapentinoide", [("Cápsula", ["75 mg", "150 mg"])], 2.7),
    ("DERMATO", "Isotretinoína", "Retinoide sistêmico", [("Cápsula mole", ["10 mg", "20 mg"])], 4.3),
    ("DERMATO", "Adapaleno + Peróxido de benzoíla", "Antiacneico tópico", [("Gel", ["0,1% + 2,5%"])], 2.2),
    ("DERMATO", "Tretinoína", "Retinoide tópico", [("Creme", ["0,05%"])], 1.6),
    ("DERMATO", "Minociclina", "Tetraciclina", [("Cápsula", ["100 mg"])], 3.1),
    ("DERMATO", "Ivermectina", "Antiparasitário tópico", [("Creme", ["1%"])], 2.8),
    ("DERMATO", "Clobetasol", "Corticoide tópico", [("Creme", ["0,05%"])], 0.9),
    ("DERMATO", "Calcipotriol + Betametasona", "Antipsoriático tópico", [("Pomada", ["0,005% + 0,05%"])], 3.4),
    ("DERMATO", "Upadacitinibe", "Inibidor de JAK", [("Comprimido de liberação prolongada", ["15 mg", "30 mg"])], 210.0),
    ("DERMATO", "Abrocitinibe", "Inibidor de JAK", [("Comprimido revestido", ["100 mg", "200 mg"])], 190.0),
    ("DERMATO", "Finasterida", "Inibidor da 5-alfa-redutase", [("Comprimido revestido", ["1 mg"])], 1.2),
    ("GOB", "Drospirenona + Etinilestradiol", "Contraceptivo oral", [("Comprimido revestido", ["3 mg + 0,02 mg", "3 mg + 0,03 mg"])], 1.5),
    ("GOB", "Drospirenona", "Contraceptivo progestagênio", [("Comprimido", ["4 mg"])], 2.4),
    ("GOB", "Dienogeste", "Progestagênio", [("Comprimido", ["2 mg"])], 4.6),
    ("GOB", "Progesterona", "Progestagênio", [("Cápsula mole", ["100 mg", "200 mg"])], 2.9),
    ("GOB", "Estradiol", "Estrogênio", [("Comprimido", ["1 mg", "2 mg"]), ("Gel", ["0,1%"])], 1.1),
    ("GOB", "Relugolix + Estradiol + Noretisterona", "Antagonista de GnRH", [("Comprimido revestido", ["40 mg + 1 mg + 0,5 mg"])], 14.0),
    ("GOB", "Fezolinetante", "Antagonista NK3", [("Comprimido revestido", ["45 mg"])], 12.5),
    ("GOB", "Ácido tranexâmico", "Antifibrinolítico", [("Comprimido revestido", ["250 mg"])], 1.3),
    ("GOB", "Letrozol", "Inibidor de aromatase", [("Comprimido revestido", ["2,5 mg"])], 3.8),
    ("GOB", "Ospemifeno", "Modulador seletivo de estrogênio", [("Comprimido revestido", ["60 mg"])], 6.2),
]
COMPANIES = ["Concorrente Alfa", "Beta Farma", "Gama Pharma", "Delta Laboratórios", "Épsilon Genéricos", "Zeta Biotech", "Eta Saúde",
             "Teta Farmacêutica", "Iota Medicamentos", "Kappa Pharma", "Lambda Laboratórios", "Mu Genéricos", "Nu Farma",
             "Ômicron Saúde", "Pi Pharma", "Rho Biológicos", "Sigma Farmacêutica", "Tau Genéricos", "Ípsilon Pharma",
             "Fi Laboratórios", "Qui Farma", "Psi Saúde"]
SUFFIX = ["ex", "ia", "on", "ax", "el", "ul", "ix", "ina", "or", "et"]
MESSY = [("substancia", "SEMAGLUTIDE", "Semaglutida"), ("substancia", "Escitalopran", "Escitalopram"),
         ("substancia", "Rosuvastatin", "Rosuvastatina"), ("substancia", "Vortioxetine", "Vortioxetina"),
         ("substancia", "Dienogest", "Dienogeste"), ("empresa", "Gamma Pharmaceutical", "Gama Pharma"),
         ("empresa", "Epsilon Genericos", "Épsilon Genéricos"), ("empresa", "Lamda Laboratorio", "Lambda Laboratórios"),
         ("empresa", "Sigma Farmaceutica S/A", "Sigma Farmacêutica"), ("substancia", "Tirzepatide", "Tirzepatida"),
         ("substancia", "Isotretinoin", "Isotretinoína"), ("empresa", "Kapa Farma", "Kappa Pharma")]
WATCH = ["Semaglutida", "Tirzepatida", "Brexpiprazol", "Vortioxetina", "Lemborexante", "Rimegepanto", "Fezolinetante",
         "Dienogeste", "Upadacitinibe", "Isotretinoína"]


def _month(d: date, k: int) -> date:
    y, m = divmod(d.month - 1 + k, 12)
    return date(d.year + y, m + 1, 1)


def has_demo(db: Session) -> bool:
    src = ensure_sources(db)["DEMO"]
    return db.query(MarketProduct.id).filter(MarketProduct.source_id == src.id).first() is not None


def load_demo(db: Session, user_id: int | None) -> dict:
    rnd = random.Random(20261210)
    src = ensure_sources(db)["DEMO"]
    now = datetime.now(timezone.utc)
    today = date.today()
    sp = {s.code: s.id for s in db.query(Specialty)}
    counts = dict(substancias=0, empresas=0, produtos=0, apresentacoes=0, precos=0, mercado=0, eventos=0)

    def get_sub(name, cls):
        key = substance_key(name)
        s = db.query(Substance).filter_by(name_norm=key).first()
        if not s:
            s = Substance(name=name, name_norm=key, therapeutic_class=cls, source_id=src.id)
            db.add(s)
            db.flush()
            counts["substancias"] += 1
        return s

    def get_comp(name, is_libbs=False):
        key = company_key(name)
        c = db.query(Company).filter_by(name_norm=key).first()
        if not c:
            c = Company(name=name, name_norm=key, country="Brasil", is_libbs=is_libbs, source_id=src.id)
            db.add(c)
            db.flush()
            counts["empresas"] += 1
        return c

    comps = [get_comp(n) for n in COMPANIES]
    libbs = get_comp("Libbs", is_libbs=True)
    start = _month(today, -17)
    reg_seq = 9100000000000
    products: list[tuple[MarketProduct, float, list[Presentation]]] = []

    for esp, name, cls, forms, base in SUBSTANCES:
        sub = get_sub(name, cls)
        n_comp = rnd.randint(2, 6)
        makers = [("Referência", rnd.choice(comps), 1.0)]
        for c in rnd.sample(comps, n_comp):
            makers.append((rnd.choice(["Genérico", "Genérico", "Similar"]), c, rnd.uniform(0.38, 0.72)))
        if rnd.random() < 0.38:
            makers.append(("Similar", libbs, rnd.uniform(0.6, 0.8)))
        for cat, comp, factor in makers:
            reg_seq += rnd.randint(11, 997)
            reg_date = date(rnd.randint(2009, 2026), rnd.randint(1, 12), rnd.randint(1, 28))
            if reg_date > today:
                reg_date = today - timedelta(days=rnd.randint(10, 200))
            expiry = date(reg_date.year + 10, reg_date.month, reg_date.day)
            if expiry < today:   # registros antigos normalmente foram renovados
                expiry = date(today.year + rnd.randint(1, 9), reg_date.month, reg_date.day)
            r = rnd.random()
            status = "Válido"
            if r < 0.06:
                status = "Vencido"
            elif r < 0.10:
                status = "Cancelado"
            elif r < 0.13:
                status = "Em análise"
            elif r < 0.15:
                expiry = today - timedelta(days=rnd.randint(5, 300))   # inconsistência proposital: válido com vencimento passado
            if rnd.random() < 0.06 and status == "Válido" and expiry > today:
                expiry = today + timedelta(days=rnd.randint(20, 170))   # vencimento próximo para a automação detectar
            brand = (name.split()[0][:5] + rnd.choice(SUFFIX)).capitalize() if cat == "Referência" else \
                f"{name.split()[0][:7].capitalize()} {comp.name.split()[0]}"
            p = MarketProduct(brand_name=f"{brand} {DEMO_TAG}", substance_id=sub.id, company_id=comp.id, specialty_id=sp.get(esp),
                              therapeutic_class=cls, category=cat if cat != "Referência" else ("Novo" if base > 10 else "Referência"),
                              registration_number=str(reg_seq), registration_status=status, registration_date=reg_date,
                              expiry_date=expiry, is_libbs=comp.id == libbs.id, source_id=src.id, collected_at=today,
                              validation_status=rnd.choice(["validado"] * 5 + ["pendente"]), created_by=user_id,
                              validated_by=user_id, validated_at=now, notes="Registro fictício para demonstração.")
            p.dedupe_key = f"{norm(p.brand_name)}|{p.company_id}|{p.substance_id}"
            db.add(p)
            db.flush()
            counts["produtos"] += 1
            press = []
            for form, strengths in forms:
                for st in strengths:
                    for pack in ([30] if "injet" in norm(form) or form in ("Creme", "Gel", "Pomada") else rnd.choice([[30], [30, 60], [28]])):
                        pk = 3 if "injet" in norm(form) else (1 if form in ("Creme", "Gel", "Pomada") else pack)
                        desc = f"{st.upper()} {form.upper()} CT X {pk}"
                        stext, smg, sunit = parse_strength(st)
                        pr = Presentation(product_id=p.id, description=desc, pharmaceutical_form=form, strength_text=stext, strength_mg=smg,
                                          strength_unit=sunit, pack_size=pk, route=None, dedupe_key=norm(desc), source_id=src.id,
                                          collected_at=today, validation_status="validado", created_by=user_id)
                        db.add(pr)
                        press.append(pr)
                        counts["apresentacoes"] += 1
            db.flush()
            products.append((p, base * factor, press))

    # preços: PF e PMC (18%) mensais, reajuste anual em abril; alguns valores discrepantes de propósito
    rows = []
    for p, unit, press in products:
        if p.registration_status in ("Cancelado", "Em análise"):
            continue
        for pr in press:
            mult = 1.0 if (pr.strength_mg or 0) <= 10 else 1.0 + min((pr.strength_mg or 0) / 400, 0.8)
            pf0 = unit * mult * (pr.pack_size or 1)
            if rnd.random() < 0.01:
                pf0 *= rnd.choice([4.5, 0.2])
            for k in range(18):
                d = _month(start, k)
                adj = 1.0 + (0.0381 if d >= date(today.year, 4, 1) else 0) + (0.045 if d >= date(today.year - 1, 4, 1) else 0)
                pf = round(pf0 * adj / 1.0855, 2)
                rows.append(PriceObservation(presentation_id=pr.id, price_type="PF", tax_rate="18%", value=pf, observed_on=d,
                                             source_id=src.id, validation_status="validado", created_by=user_id))
                rows.append(PriceObservation(presentation_id=pr.id, price_type="PMC", tax_rate="18%", value=round(pf * 1.3376, 2),
                                             observed_on=d, source_id=src.id, validation_status="validado", created_by=user_id))
    db.add_all(rows)
    counts["precos"] = len(rows)

    # mercado: unidades e valor mensais (24 meses)
    mrows = []
    for p, unit, press in products:
        if p.registration_status in ("Cancelado", "Em análise"):
            continue
        base_units = rnd.randint(8000, 90000) if p.category in ("Referência", "Novo") else rnd.randint(1500, 40000)
        growth = rnd.uniform(-0.01, 0.035)
        for k in range(24):
            d = _month(_month(today, -23), k)
            u = max(0, base_units * (1 + growth) ** k * rnd.uniform(0.9, 1.1))
            mrows.append(MarketObservation(product_id=p.id, period=d, channel="Varejo", units=round(u),
                                           revenue=round(u * unit * 30 * 1.2, 2), source_id=src.id))
    db.add_all(mrows)
    counts["mercado"] = len(mrows)

    # eventos regulatórios
    kinds = ["novo_registro", "mudanca_status", "atualizacao", "cancelamento"]
    for i, (p, _, _) in enumerate(rnd.sample(products, min(130, len(products)))):
        kind = rnd.choices(kinds, [5, 3, 3, 1])[0]
        dt = today - timedelta(days=rnd.randint(0, 200))
        title = {"novo_registro": f"Novo registro publicado: {p.brand_name}",
                 "mudanca_status": f"{p.brand_name}: situação alterada para {p.registration_status}",
                 "atualizacao": f"{p.brand_name}: nova apresentação incluída no registro",
                 "cancelamento": f"{p.brand_name}: registro cancelado a pedido da empresa"}[kind]
        db.add(RegulatoryEvent(product_id=p.id, kind=kind, title=title, new_value=p.registration_status, event_date=dt,
                               detected_at=datetime.combine(dt, datetime.min.time(), tzinfo=timezone.utc), source_id=src.id,
                               dedupe_key=f"demo:{p.id}:{kind}:{i}", acknowledged=rnd.random() < 0.45))
        counts["eventos"] += 1

    # de-para com variações de grafia (pendentes de validação humana)
    for ent, raw, target in MESSY:
        model = Substance if ent == "substancia" else Company
        key = substance_key(raw) if ent == "substancia" else company_key(raw)
        tgt = db.query(model).filter_by(name_norm=substance_key(target) if ent == "substancia" else company_key(target)).first()
        if tgt and not db.query(Alias).filter_by(entity=ent, raw_norm=key).first() and key != tgt.name_norm:
            db.add(Alias(entity=ent, raw=f"{raw}", raw_norm=key, status="sugerido", score=88,
                         candidates=[{"id": tgt.id, "label": tgt.name, "score": 88}], occurrences=rnd.randint(1, 40), created_by=user_id))

    for w in WATCH:
        k = substance_key(w)
        if not db.query(WatchItem).filter_by(kind="substancia", value_norm=k).first():
            db.add(WatchItem(kind="substancia", value=w, value_norm=k, created_by=user_id))

    # oportunidades e cenários
    def sid(name):
        s = db.query(Substance).filter_by(name_norm=substance_key(name)).first()
        return s.id if s else None
    opps = [
        ("Semaglutida oral 14 mg", "Semaglutida", "CARDIO", {"mercado": 5, "concorrencia": 2, "regulatorio": 3, "dados": 4, "preco": 3, "risco": 2}),
        ("Brexpiprazol similar", "Brexpiprazol", "SNC", {"mercado": 4, "concorrencia": 3, "regulatorio": 4, "dados": 4, "preco": 4, "risco": 4}),
        ("Lemborexante", "Lemborexante", "SNC", {"mercado": 3, "concorrencia": 4, "regulatorio": 3, "dados": 2, "preco": 3, "risco": 3}),
        ("Fezolinetante", "Fezolinetante", "GOB", {"mercado": 4, "concorrencia": 5, "regulatorio": 2, "dados": 2, "preco": 2, "risco": 2}),
        ("Upadacitinibe", "Upadacitinibe", "DERMATO", {"mercado": 3, "concorrencia": 4, "regulatorio": 2, "dados": 3, "preco": 1, "risco": 2}),
        ("Dienogeste 2 mg", "Dienogeste", "GOB", {"mercado": 3, "concorrencia": 2, "regulatorio": 5, "dados": 5, "preco": 4, "risco": 4}),
    ]
    for title, subn, esp, scores in opps:
        db.add(Opportunity(title=f"{title} {DEMO_TAG}", substance_id=sid(subn), specialty_id=sp.get(esp), is_demo=True,
                           target_market="Varejo, prescrição de especialistas (fictício).",
                           competition="Ver aba Concorrência para a lista de registros (dados fictícios).",
                           regulatory="Rota de similar com estudo de bioequivalência (hipótese da equipe).",
                           data_availability="Preços e vendas de demonstração disponíveis; sem dados de base licenciada.",
                           prices="Comparar com a mediana do PMC por unidade na aba Estudo de preços.",
                           risks="Entrada de genéricos, preço CMED abaixo do esperado, atraso regulatório.",
                           assumptions=[{"texto": "Mercado cresce 12% ao ano", "natureza": "estimativa", "fonte": "Premissa da equipe (fictícia)"},
                                        {"texto": "Três concorrentes com registro válido", "natureza": "fato", "fonte": "Central de Dados (DEMO)"},
                                        {"texto": "Share de 8% no terceiro ano", "natureza": "hipotese", "fonte": "Discussão interna (fictícia)"}],
                           scores=scores, weights={k: 1 for k in scores}, created_by=user_id))
    for name, subn, form, val, nat in [("Lançamento 10% abaixo do referência", "Semaglutida", "Comprimido", 27.5, "estimativa"),
                                       ("Paridade com genéricos", "Brexpiprazol", "Comprimido", 7.9, "hipotese"),
                                       ("Preço premium por apresentação nova", "Dienogeste", "Comprimido", 5.4, "hipotese"),
                                       ("Teto CMED estimado", "Fezolinetante", "Comprimido revestido", 15.8, "estimativa")]:
        if sid(subn):
            db.add(PriceScenario(name=f"{DEMO_TAG} {name}", substance_id=sid(subn), pharmaceutical_form=form, price_type="PMC",
                                 unit_value=val, nature=nat, rationale="Cenário fictício para demonstração.", created_by=user_id))
    return counts


def remove_demo(db: Session) -> dict:
    src = ensure_sources(db)["DEMO"]
    pids = [i for (i,) in db.query(MarketProduct.id).filter(MarketProduct.source_id == src.id)]
    pres = [i for (i,) in db.query(Presentation.id).filter(Presentation.product_id.in_(pids))] if pids else []
    out = {"produtos": len(pids)}
    for chunk in [pres[i:i + 500] for i in range(0, len(pres), 500)]:
        db.query(PriceObservation).filter(PriceObservation.presentation_id.in_(chunk)).delete(synchronize_session=False)
    for chunk in [pids[i:i + 500] for i in range(0, len(pids), 500)]:
        db.query(MarketObservation).filter(MarketObservation.product_id.in_(chunk)).delete(synchronize_session=False)
        db.query(RegulatoryEvent).filter(RegulatoryEvent.product_id.in_(chunk)).delete(synchronize_session=False)
        db.query(Presentation).filter(Presentation.product_id.in_(chunk)).delete(synchronize_session=False)
        db.query(MarketProduct).filter(MarketProduct.id.in_(chunk)).delete(synchronize_session=False)
    db.query(Opportunity).filter(Opportunity.is_demo.is_(True)).delete(synchronize_session=False)
    db.query(PriceScenario).filter(PriceScenario.name.like(f"{DEMO_TAG}%")).delete(synchronize_session=False)
    used_s = {i for (i,) in db.query(MarketProduct.substance_id).distinct()}
    used_c = {i for (i,) in db.query(MarketProduct.company_id).distinct()}
    used_s |= {i for (i,) in db.query(Opportunity.substance_id).distinct()} | {i for (i,) in db.query(PriceScenario.substance_id).distinct()}
    demo_s = [s for s in db.query(Substance).filter(Substance.source_id == src.id) if s.id not in used_s]
    demo_c = [c for c in db.query(Company).filter(Company.source_id == src.id) if c.id not in used_c]
    ids_s, ids_c = {s.id for s in demo_s}, {c.id for c in demo_c}
    for a in db.query(Alias).all():
        if a.status == "sugerido" and any(c.get("id") in (ids_s if a.entity == "substancia" else ids_c) for c in (a.candidates or [])):
            db.delete(a)
    for o in demo_s + demo_c:
        db.delete(o)
    out.update(substancias=len(demo_s), empresas=len(demo_c))
    return out
