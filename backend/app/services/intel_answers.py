"""Respostas do Assistente de Inteligência Farmacêutica sobre a Central de Dados.

Regras:
- Só consulta tabelas da própria aplicação (nada é enviado para serviço externo).
- Toda resposta indica a natureza (fato, cálculo) e as fontes usadas.
- Quando não há dados suficientes, diz isso em vez de completar com suposições.
- O texto da pergunta nunca é executado nem usado como instrução: serve só para filtros.
"""
import difflib
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session, joinedload

from ..intel_models import Alias, Company, DataSource, MarketObservation, MarketProduct, Presentation, PriceObservation, RegulatoryEvent, Substance
from ..models import Asset, CompetitiveEvent, Document, Specialty
from ..textnorm import norm

LINK = "/inteligencia?produto="
EVENT_LABEL = {"novo_registro": "Novo registro", "mudanca_status": "Mudança de situação", "cancelamento": "Cancelamento",
               "vencimento_proximo": "Vencimento próximo", "atualizacao": "Atualização"}


def _q(p) -> str:
    return f" {norm(p.original)} {p.text} "


def _find_substances(db: Session, p) -> list[Substance]:
    text = _q(p)
    subs = db.query(Substance).all()
    found = [s for s in subs if s.name_norm and re.search(rf"(?<![a-z0-9]){re.escape(s.name_norm)}(?![a-z0-9])", text)]
    if not found:
        for s in subs:   # combinações citadas por um dos componentes
            parts = s.name_norm.split(" + ")
            if len(parts) > 1 and all(re.search(rf"(?<![a-z0-9]){re.escape(x)}(?![a-z0-9])", text) for x in parts):
                found.append(s)
    for a in db.query(Alias).filter(Alias.entity == "substancia", Alias.status == "aprovado"):
        if a.raw_norm and re.search(rf"(?<![a-z0-9]){re.escape(a.raw_norm)}(?![a-z0-9])", text):
            s = db.get(Substance, a.target_id)
            if s and s not in found:
                found.append(s)
    for group in getattr(p, "term_groups", []) or []:   # sinônimos do treinamento (ex.: glp1 -> obesidade não vira substância)
        for v in group:
            s = next((x for x in subs if x.name_norm == v), None)
            if s and s not in found:
                found.append(s)
    return found[:5]


def _find_companies(db: Session, text: str) -> list[Company]:
    out = []
    for c in db.query(Company).all():
        if c.name_norm and len(c.name_norm) >= 3 and re.search(rf"(?<![a-z0-9]){re.escape(c.name_norm)}(?![a-z0-9])", text):
            out.append(c)
    return out[:5]


def _suggest_subs(db: Session, p) -> list[str]:
    names = [s.name_norm for s in db.query(Substance.name_norm)]
    out = []
    for t in (p.terms or []) + norm(p.original).split():
        if len(t) >= 5:
            out += difflib.get_close_matches(t, names, n=2, cutoff=0.72)
    return list(dict.fromkeys(out))[:5]


def _sources_note(db: Session, source_ids: set) -> dict:
    srcs = {s.id: s for s in db.query(DataSource)}
    names = sorted({srcs[i].name for i in source_ids if i in srcs})
    demo = any(srcs.get(i) and srcs[i].code == "DEMO" for i in source_ids)
    txt = f"Natureza: fatos registrados na Central de Dados. Fontes: {', '.join(names) if names else 'não informadas'}."
    if demo:
        txt += " Inclui dados fictícios de demonstração (fonte DEMO)."
    return {"type": "note", "text": txt}


QUESTION = {"os produtos de": "Quais produtos possuem {}?", "as apresentações de": "Quais apresentações existem para {}?",
            "os laboratórios de": "Quais laboratórios concorrem em {}?"}


def _asked_terms(p) -> list[str]:
    return [t for t in (p.terms or []) if len(t) >= 4][:3]


def _pipeline_matches(db: Session, terms: list[str]) -> list:
    if not terms:
        return []
    out = []
    for a in db.query(Asset).options(joinedload(Asset.specialty)).limit(5000):
        txt = norm(f"{a.name} {a.molecule or ''}")
        if any(t in txt for t in terms):
            out.append(a)
    return out[:20]


def _no_sub(db, p, base, what):
    terms = _asked_terms(p)
    sug = _suggest_subs(db, p)
    asked = ", ".join(terms) if terms else "esse princípio ativo"
    if db.query(Substance.id).first() is None:
        msg = ("A Central de Dados ainda está vazia, então não tenho produtos, laboratórios nem preços de mercado. "
               "Importe a lista CMED ou carregue a demonstração em Central de Dados > Visão geral.")
    else:
        msg = f"'{asked}' não está no dicionário da Central de Dados."
        msg += f" Você quis dizer: {', '.join(sug)}?" if sug else " Importe dados dessa substância para eu conseguir responder."
    base["blocks"].append({"type": "text", "title": f"Não tenho dados de mercado sobre {asked}", "text": msg})
    base["suggestions"] = [QUESTION.get(what, what + " {}").format(s) for s in sug]
    hits = _pipeline_matches(db, terms)
    if hits:
        base["blocks"].append({"type": "table", "title": "O que existe no pipeline da Libbs (fatos)",
                               "columns": ["Ativo", "Molécula", "Empresa", "Especialidade", "Fase"],
                               "rows": [[a.name, a.molecule or "", a.company or "", a.specialty.name if a.specialty else "", a.libbs_phase] for a in hits],
                               "links": [a.id for a in hits]})

def _spec_filter(q, p):
    if getattr(p, "specialty", None):
        q = q.join(Specialty, Specialty.id == MarketProduct.specialty_id).filter(Specialty.code == p.specialty)
    return q


# ---------------------------------------------------------------- handlers

def ci_substance(db: Session, p, base):
    subs = _find_substances(db, p)
    if not subs:
        return _no_sub(db, p, base, "os produtos de")
    q = db.query(MarketProduct).options(joinedload(MarketProduct.company), joinedload(MarketProduct.substance)) \
        .filter(MarketProduct.substance_id.in_([s.id for s in subs]))
    prods = _spec_filter(q, p).order_by(MarketProduct.registration_status, MarketProduct.brand_name).limit(200).all()
    if not prods:
        base["blocks"].append({"type": "text", "title": "Nenhum produto cadastrado",
                               "text": f"Não há produtos com {', '.join(s.name for s in subs)} na Central de Dados. Isso não significa que não existam no mercado."})
        return
    valid = sum(1 for x in prods if x.registration_status == "Válido")
    base["blocks"].append({"type": "stats", "title": f"{len(prods)} produto(s) com {', '.join(s.name for s in subs)}",
                           "items": [{"value": valid, "label": "registros válidos"}, {"value": len({x.company_id for x in prods}), "label": "empresas"},
                                     {"value": sum(1 for x in prods if x.is_libbs), "label": "da Libbs"}]})
    base["blocks"].append({"type": "table", "title": "Produtos (fatos)", "columns": ["Produto", "Empresa", "Categoria", "Situação", "Registro", "Validação"],
                           "rows": [[x.brand_name, x.company.name if x.company else "", x.category or "", x.registration_status,
                                     x.registration_number or "", x.validation_status] for x in prods[:80]],
                           "links": [x.id for x in prods[:80]], "link_base": LINK})
    base["blocks"].append(_sources_note(db, {x.source_id for x in prods}))


def ci_companies(db: Session, p, base):
    subs = _find_substances(db, p)
    q = db.query(MarketProduct).options(joinedload(MarketProduct.company), joinedload(MarketProduct.substance))
    scope = []
    if subs:
        q = q.filter(MarketProduct.substance_id.in_([s.id for s in subs]))
        scope.append(", ".join(s.name for s in subs))
    q = _spec_filter(q, p)
    if p.specialty:
        scope.append(p.specialty)
    if not subs and not p.specialty:
        if _asked_terms(p):
            return _no_sub(db, p, base, "os laboratórios de")
        base["blocks"].append({"type": "text", "title": "Qual mercado?", "text": "Diga o princípio ativo ou a especialidade. Ex.: quais laboratórios concorrem em rosuvastatina?"})
        return
    prods = q.limit(3000).all()
    if not prods:
        base["blocks"].append({"type": "text", "title": "Sem dados", "text": f"Nenhum produto cadastrado para {' / '.join(scope)}."})
        return
    agg = defaultdict(lambda: {"n": 0, "valid": 0, "cats": Counter(), "subs": set()})
    for x in prods:
        a = agg[x.company.name if x.company else "Sem empresa"]
        a["n"] += 1
        a["valid"] += x.registration_status == "Válido"
        a["cats"][x.category or "?"] += 1
        a["subs"].add(x.substance.name if x.substance else "?")
    rows = [[k, str(v["valid"]), str(v["n"]), ", ".join(c for c, _ in v["cats"].most_common(3)), ", ".join(sorted(v["subs"]))[:120]]
            for k, v in sorted(agg.items(), key=lambda i: (-i[1]["valid"], -i[1]["n"]))]
    base["blocks"].append({"type": "stats", "title": f"{len(agg)} laboratório(s) em {' / '.join(scope)}",
                           "items": [{"value": sum(1 for v in agg.values() if v["valid"]), "label": "com registro válido"},
                                     {"value": len(prods), "label": "produtos no total"}]})
    base["blocks"].append({"type": "table", "title": "Laboratórios (fatos; contagem é cálculo)",
                           "columns": ["Laboratório", "Registros válidos", "Produtos", "Categorias", "Substâncias"], "rows": rows[:60]})
    base["blocks"].append(_sources_note(db, {x.source_id for x in prods}))


def _days(p) -> int:
    t = _q(p)
    if "hoje" in t:
        return 1
    if "semana" in t:
        return 7
    if "trimestre" in t:
        return 90
    if re.search(r"(?<![a-z])ano(?![a-z])", t):
        return 365
    m = re.search(r"ultim[oa]s?\s+(\d{1,3})\s+dias", t)
    if m:
        return int(m.group(1))
    m = re.search(r"ultim[oa]s?\s+(\d{1,2})\s+mes", t)
    return int(m.group(1)) * 30 if m else 30


def ci_recent(db: Session, p, base):
    days = _days(p)
    since = datetime.now(timezone.utc) - timedelta(days=days)
    q = db.query(RegulatoryEvent, MarketProduct).join(MarketProduct, MarketProduct.id == RegulatoryEvent.product_id).filter(RegulatoryEvent.detected_at >= since)
    subs = _find_substances(db, p)
    if subs:
        q = q.filter(MarketProduct.substance_id.in_([s.id for s in subs]))
    q = _spec_filter(q, p)
    rows = q.order_by(RegulatoryEvent.detected_at.desc()).limit(80).all()
    upd_q = db.query(MarketProduct).filter(MarketProduct.updated_at >= since)
    if subs:
        upd_q = upd_q.filter(MarketProduct.substance_id.in_([s.id for s in subs]))
    updated = _spec_filter(upd_q, p).count()
    base["blocks"].append({"type": "stats", "title": f"Últimos {days} dia(s)", "items": [
        {"value": len(rows), "label": "eventos regulatórios"}, {"value": updated, "label": "produtos atualizados na base"}]})
    if rows:
        base["blocks"].append({"type": "table", "title": "Eventos regulatórios (fatos)", "columns": ["Data", "Tipo", "Evento", "Situação"],
                               "rows": [[(e.event_date or e.detected_at.date()).strftime("%d/%m/%Y"), EVENT_LABEL.get(e.kind, e.kind), e.title, e.new_value or ""]
                                        for e, _ in rows], "links": [x.id for _, x in rows], "link_base": LINK})
        base["blocks"].append(_sources_note(db, {e.source_id for e, _ in rows}))
    else:
        base["blocks"].append({"type": "text", "title": "Nenhum evento no período",
                               "text": "Se a automação da Anvisa nunca rodou, configure a lista monitorada e execute em Monitoramento."})


def ci_presentations(db: Session, p, base):
    subs = _find_substances(db, p)
    if not subs:
        return _no_sub(db, p, base, "as apresentações de")
    rows = db.query(Presentation, MarketProduct).join(MarketProduct, MarketProduct.id == Presentation.product_id) \
        .options(joinedload(MarketProduct.company)).filter(MarketProduct.substance_id.in_([s.id for s in subs])).limit(400).all()
    if not rows:
        base["blocks"].append({"type": "text", "title": "Sem apresentações", "text": "Nenhuma apresentação cadastrada. Importe a lista CMED na Central de Dados."})
        return
    pres_ids = [x.id for x, _ in rows]
    latest = {}
    for r in db.query(PriceObservation).filter(PriceObservation.presentation_id.in_(pres_ids), PriceObservation.price_type == "PMC") \
            .order_by(PriceObservation.observed_on):
        latest[r.presentation_id] = r
    forms = Counter(x.pharmaceutical_form or "Não identificada" for x, _ in rows)
    strengths = sorted({x.strength_text for x, _ in rows if x.strength_text})
    base["blocks"].append({"type": "stats", "title": f"{len(rows)} apresentação(ões) de {', '.join(s.name for s in subs)}",
                           "items": [{"value": v, "label": k} for k, v in forms.most_common(5)]})
    base["blocks"].append({"type": "note", "text": f"Concentrações encontradas: {', '.join(strengths) if strengths else 'não identificadas'}."})
    base["blocks"].append({"type": "table", "title": "Apresentações (fatos) e último PMC observado",
                           "columns": ["Produto", "Empresa", "Forma", "Concentração", "Embalagem", "Último PMC", "Data"],
                           "rows": [[prod.brand_name, prod.company.name if prod.company else "", x.pharmaceutical_form or "", x.strength_text or "",
                                     str(x.pack_size or ""), f"R$ {float(latest[x.id].value):.2f}" if x.id in latest else "Sem preço",
                                     latest[x.id].observed_on.strftime("%m/%Y") if x.id in latest else ""] for x, prod in rows[:80]],
                           "links": [prod.id for _, prod in rows[:80]], "link_base": LINK})
    base["blocks"].append(_sources_note(db, {prod.source_id for _, prod in rows}))


def ci_similar(db: Session, p, base):
    text = _q(p)
    ref = None
    for prod in db.query(MarketProduct).options(joinedload(MarketProduct.substance)).limit(5000):
        b = norm(prod.brand_name.replace("[Demo]", ""))
        if b and len(b) >= 4 and re.search(rf"(?<![a-z0-9]){re.escape(b)}(?![a-z0-9])", text):
            ref = prod
            break
    subs = [ref.substance] if ref and ref.substance else _find_substances(db, p)
    if not subs:
        base["blocks"].append({"type": "text", "title": "Semelhante a quê?", "text": "Diga o produto ou o princípio ativo de referência. Ex.: produtos semelhantes a vortioxetina."})
        return
    s = subs[0]
    same = db.query(MarketProduct).options(joinedload(MarketProduct.company)).filter(MarketProduct.substance_id == s.id).limit(60).all()
    cls = s.therapeutic_class or (ref.therapeutic_class if ref else None)
    other = []
    if cls:
        other = db.query(MarketProduct).options(joinedload(MarketProduct.company), joinedload(MarketProduct.substance)) \
            .filter(MarketProduct.therapeutic_class == cls, MarketProduct.substance_id != s.id).limit(60).all()
    base["blocks"].append({"type": "note", "text": "Critério de semelhança (cálculo por regra, não é avaliação clínica): mesmo princípio ativo ou mesma classe terapêutica cadastrada."})
    if same:
        base["blocks"].append({"type": "table", "title": f"Mesmo princípio ativo: {s.name}", "columns": ["Produto", "Empresa", "Categoria", "Situação"],
                               "rows": [[x.brand_name, x.company.name if x.company else "", x.category or "", x.registration_status] for x in same],
                               "links": [x.id for x in same], "link_base": LINK})
    if other:
        base["blocks"].append({"type": "table", "title": f"Mesma classe terapêutica: {cls}", "columns": ["Produto", "Substância", "Empresa", "Situação"],
                               "rows": [[x.brand_name, x.substance.name if x.substance else "", x.company.name if x.company else "", x.registration_status] for x in other],
                               "links": [x.id for x in other], "link_base": LINK})
    elif not cls:
        base["blocks"].append({"type": "text", "title": "Classe terapêutica não cadastrada", "text": "Sem a classe, só consigo comparar pelo princípio ativo."})
    base["blocks"].append(_sources_note(db, {x.source_id for x in same + other}))


def ci_missing(db: Session, p, base):
    text = _q(p)
    asset = None
    for a in db.query(Asset).options(joinedload(Asset.specialty)).all():
        for cand in (a.name, a.molecule):
            k = norm(cand)
            if k and len(k) >= 4 and re.search(rf"(?<![a-z0-9]){re.escape(k)}(?![a-z0-9])", text):
                asset = a
                break
        if asset:
            break
    if not asset:
        base["blocks"].append({"type": "text", "title": "Qual ativo?", "text": "Diga o nome do projeto ou a molécula. Ex.: o que falta para analisar o Projeto Atlas?"})
        return
    checks = []

    def chk(label, ok, detail=""):
        checks.append([label, "Ok" if ok else "Faltando", detail])
    for f, label in (("territory", "Território"), ("indication", "Indicação"), ("company", "Empresa"), ("priority", "Prioridade"),
                     ("route", "Rota"), ("owner", "Responsável"), ("expected_launch", "Lançamento previsto"), ("next_review", "Próxima revisão")):
        chk(label, bool(getattr(asset, f, None)))
    try:
        from ..models import FVSummary
        fv = db.query(FVSummary).filter(FVSummary.asset_id == asset.id).first()
        chk("Resumo da FV", bool(fv and fv.conclusion), fv.gate if fv and fv.gate else "")
    except ImportError:
        pass
    docs = db.query(Document).filter(Document.asset_id == asset.id).count()
    chk("Documentos anexados", docs > 0, f"{docs} documento(s)")
    ce = db.query(CompetitiveEvent).filter(CompetitiveEvent.asset_id == asset.id).count()
    chk("Movimentos competitivos do ativo", ce > 0, f"{ce} evento(s)")
    sub = None
    if asset.molecule:
        k = norm(asset.molecule)
        sub = next((s for s in db.query(Substance) if s.name_norm and (s.name_norm in k or k in s.name_norm)), None)
    if sub:
        pids = [i for (i,) in db.query(MarketProduct.id).filter(MarketProduct.substance_id == sub.id)]
        pres = [i for (i,) in db.query(Presentation.id).filter(Presentation.product_id.in_(pids))] if pids else []
        np_ = db.query(PriceObservation.presentation_id).filter(PriceObservation.presentation_id.in_(pres)).distinct().count() if pres else 0
        months = db.query(MarketObservation.period).filter(MarketObservation.product_id.in_(pids)).distinct().count() if pids else 0
        chk("Concorrentes na Central de Dados", bool(pids), f"{len(pids)} produto(s) de {sub.name}")
        chk("Preços observados", np_ > 0, f"{np_} apresentação(ões) com preço")
        chk("Dados de mercado (12+ meses)", months >= 12, f"{months} mês(es)")
    else:
        chk("Princípio ativo no dicionário", False, "Cadastre a molécula do ativo na Central de Dados para cruzar concorrência e preços.")
    falt = sum(1 for c in checks if c[1] == "Faltando")
    base["blocks"].append({"type": "stats", "title": f"{asset.name}: {falt} item(ns) faltando", "items": [
        {"value": len(checks) - falt, "label": "completos"}, {"value": falt, "label": "faltando"}]})
    base["blocks"].append({"type": "table", "title": "Checklist de dados (fatos da aplicação)", "columns": ["Item", "Situação", "Detalhe"], "rows": checks})
    base["blocks"].append({"type": "note", "text": "Checklist calculado a partir do que está cadastrado no Hub. Não avalia a qualidade da informação."})
    base["assets"] = [{"id": asset.id, "name": asset.name, "molecule": asset.molecule, "specialty": asset.specialty.name if asset.specialty else None,
                       "territory": asset.territory, "libbs_phase": asset.libbs_phase, "priority": asset.priority}]


def ci_changes(db: Session, p, base):
    days = _days(p) if re.search(r"semana|mes|trimestre|ano|dias|hoje", _q(p)) else 90
    since = datetime.now(timezone.utc) - timedelta(days=days)
    q = db.query(RegulatoryEvent, MarketProduct).join(MarketProduct, MarketProduct.id == RegulatoryEvent.product_id) \
        .options(joinedload(MarketProduct.company)).filter(RegulatoryEvent.detected_at >= since)
    q = _spec_filter(q, p)
    rows = q.order_by(RegulatoryEvent.detected_at.desc()).limit(80).all()
    ce = db.query(CompetitiveEvent, Asset).join(Asset, Asset.id == CompetitiveEvent.asset_id).filter(CompetitiveEvent.event_date >= since.date())
    if p.specialty:
        ce = ce.join(Specialty, Specialty.id == Asset.specialty_id).filter(Specialty.code == p.specialty)
    ce_rows = ce.order_by(CompetitiveEvent.event_date.desc()).limit(40).all()
    if not rows and not ce_rows:
        base["blocks"].append({"type": "text", "title": "Nenhuma mudança registrada", "text": f"Sem eventos nos últimos {days} dias{' em ' + p.specialty if p.specialty else ''}."})
        return
    kinds = Counter(EVENT_LABEL.get(e.kind, e.kind) for e, _ in rows)
    comps = Counter(x.company.name for _, x in rows if x.company)
    base["blocks"].append({"type": "stats", "title": f"Mudanças competitivas nos últimos {days} dias{' em ' + p.specialty if p.specialty else ''}",
                           "items": [{"value": v, "label": k} for k, v in kinds.most_common()] + [{"value": len(ce_rows), "label": "movimentos ligados a ativos"}]})
    if comps:
        base["blocks"].append({"type": "note", "text": "Empresas mais ativas (cálculo): " + ", ".join(f"{k} ({v})" for k, v in comps.most_common(5)) + "."})
    if rows:
        base["blocks"].append({"type": "table", "title": "Eventos regulatórios (fatos)", "columns": ["Data", "Tipo", "Evento", "Empresa"],
                               "rows": [[(e.event_date or e.detected_at.date()).strftime("%d/%m/%Y"), EVENT_LABEL.get(e.kind, e.kind), e.title,
                                         x.company.name if x.company else ""] for e, x in rows], "links": [x.id for _, x in rows], "link_base": LINK})
    if ce_rows:
        base["blocks"].append({"type": "table", "title": "Movimentos registrados nos ativos do pipeline", "columns": ["Data", "Tipo", "Concorrente", "Nosso ativo"],
                               "rows": [[e.event_date.strftime("%d/%m/%Y") if e.event_date else "", e.kind, e.company or "", a.name] for e, a in ce_rows],
                               "links": [a.id for _, a in ce_rows]})
    base["blocks"].append(_sources_note(db, {e.source_id for e, _ in rows}))


INTEL_HANDLERS = {"ci_substance": ci_substance, "ci_companies": ci_companies, "ci_recent": ci_recent, "ci_presentations": ci_presentations,
                  "ci_similar": ci_similar, "ci_missing": ci_missing, "ci_changes": ci_changes}
