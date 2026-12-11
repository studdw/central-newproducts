"""Assistente sem LLM: entende a pergunta (nlu.py), consulta ativos, estratégias, eventos
competitivos, resumos de FV e documentos, e devolve uma resposta estruturada sempre com fontes.
Preparado para receber um LLM corporativo no futuro: basta enviar ao modelo só o que foi recuperado aqui."""
import re
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from ..constants import ACTIVE_PHASES, PHASES
from ..models import Asset, AuditLog, CompetitiveEvent, DocChunk, Document, FVSummary, Specialty, Strategy
from ..textnorm import norm
from .assets import summary
from .nlu import Parsed, get_brain, get_vocab, parse, suggestions

HELP_EXAMPLES = [
    ("Encontrar", ["O que temos para obesidade?", "Ativos P1 de SNC em viabilidade", "Projetos de licenciamento em Cardio"]),
    ("Contar", ["Quantos ativos temos em pré-viabilidade?", "Quantos P0 existem por especialidade?"]),
    ("Concorrência", ["Quem está na fila da Anvisa?", "Movimentos competitivos dos últimos 6 meses"]),
    ("Planejamento", ["O que vamos lançar em 2028?", "Quais são os próximos gatilhos?", "Quem é responsável por SNC?"]),
    ("Estratégia", ["Explique nossa estratégia em Cardio", "Onde estão nossas lacunas em GOB?"]),
    ("Acompanhamento", ["Quais projetos estão parados?", "O que mudou essa semana?", "Resuma tudo sobre Projeto Aurora"]),
]


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _base_query(db: Session, p: Parsed, use_phase=True, use_prio=True):
    q = db.query(Asset).options(joinedload(Asset.specialty))
    if p.specialty:
        q = q.join(Specialty, Specialty.id == Asset.specialty_id).filter(Specialty.code == p.specialty)
    if use_phase and p.phases:
        q = q.filter(Asset.libbs_phase.in_(p.phases))
    if use_prio and p.priorities:
        q = q.filter(Asset.priority.in_(p.priorities))
    if p.route:
        q = q.filter(Asset.route == p.route)
    if p.interest:
        q = q.filter(Asset.interest == p.interest)
    if p.owner:
        q = q.filter(Asset.owner == p.owner)
    if p.company:
        q = q.filter(Asset.company == p.company)
    return q


def _score(a: Asset, groups: list[list[str]]) -> int:
    blob = a.search_blob or ""
    name = norm(a.molecule or a.name)
    s = 0
    for g in groups:
        hit = next((v for v in g if v in blob), None)
        if hit:
            s += 4 if name.startswith(hit) else 2 if hit in norm(a.territory) else 1
    return s


def match_assets(db: Session, p: Parsed, limit=60, use_phase=True, use_prio=True) -> list[Asset]:
    items = _base_query(db, p, use_phase, use_prio).limit(5000).all()
    groups = list(p.term_groups)
    if p.territory:
        groups.append([norm(p.territory)])
    if not groups:
        return sorted(items, key=lambda a: _aware(a.updated_at), reverse=True)[:limit]
    scored = [(s, a) for a in items if (s := _score(a, groups))]
    # se há vários conceitos, prefere quem atende todos; senão aceita parciais
    scored.sort(key=lambda x: (-x[0], x[1].name))
    return [a for _, a in scored[:limit]]


def doc_hits(db: Session, p: Parsed, limit=6):
    groups = p.term_groups or ([[norm(p.territory)]] if p.territory else [])
    flat = [v for g in groups for v in g[:4]][:16]
    if not flat:
        return []
    q = db.query(DocChunk, Document).join(Document, Document.id == DocChunk.document_id)
    if p.specialty:
        q = q.outerjoin(Specialty, Specialty.id == Document.specialty_id).filter(
            or_(Specialty.code == p.specialty, Document.specialty_id.is_(None)))
    q = q.filter(or_(*[DocChunk.text_norm.like(f"%{t}%") for t in flat]))
    scored = []
    for ch, doc in q.limit(600).all():
        g_hits = sum(1 for g in groups if any(v in ch.text_norm for v in g))
        freq = sum(ch.text_norm.count(v) for v in flat)
        scored.append((g_hits * 10 + min(freq, 9), ch, doc))
    scored.sort(key=lambda x: -x[0])
    out, seen = [], set()
    for _, ch, doc in scored:
        if (doc.id, ch.location) in seen:
            continue
        seen.add((doc.id, ch.location))
        out.append({"document_id": doc.id, "title": doc.title, "location": ch.location, "snippet": _snippet(ch.text, flat)})
        if len(out) >= limit:
            break
    return out


def _snippet(text: str, terms: list[str], width=340) -> str:
    tn = norm(text)
    found = [tn.find(t) for t in terms if tn.find(t) >= 0]
    start = max(min(found) - 110, 0) if found else 0
    s = text[start:start + width].strip()
    return ("..." if start else "") + s + ("..." if start + width < len(text) else "")


def _phase_stats(items) -> dict:
    out: dict = {}
    for a in items:
        out[a.libbs_phase] = out.get(a.libbs_phase, 0) + 1
    return {"type": "stats", "items": [{"value": v, "label": k} for k, v in sorted(out.items(), key=lambda x: PHASES.index(x[0]) if x[0] in PHASES else 99)]}


def _table(title, columns, rows, links=None, note=None):
    b = {"type": "table", "title": title, "columns": columns, "rows": rows}
    if links:
        b["links"] = links
    if note:
        b["note"] = note
    return b


# ---------------------------------------------------------------- respostas por intenção

def _find(db, p, base):
    items = match_assets(db, p)
    base["assets"] = [summary(a) for a in items]
    if items:
        st = _phase_stats(items)
        st["title"] = f"Encontrei {len(items)} ativo(s)" + (" (os 60 mais relevantes)" if len(items) >= 60 else "")
        base["blocks"].append(st)
    base["documents"] = doc_hits(db, p)


def _count(db, p, base):
    items = _base_query(db, p).limit(20000).all()
    groups = list(p.term_groups) + ([[norm(p.territory)]] if p.territory else [])
    if groups:
        items = [a for a in items if _score(a, groups)]
    by_sp: dict = {}
    for a in items:
        by_sp[a.specialty.name] = by_sp.get(a.specialty.name, 0) + 1
    base["blocks"].append({"type": "stats", "title": f"Total: {len(items)} ativo(s)",
                           "items": [{"value": v, "label": k} for k, v in sorted(by_sp.items(), key=lambda x: -x[1])]})
    if items:
        st = _phase_stats(items)
        st["title"] = "Por fase"
        base["blocks"].append(st)
    base["assets"] = [summary(a) for a in items[:30]]


def _compare(db, p, base):
    raw = p.text.split("compar", 1)[-1] if "compar" in p.text else p.text
    parts = [x.strip(" ?.,") for x in re.split(r"\b(?:e|com|versus|vs|x|contra)\b|,", raw) if len(x.strip(" ?.,")) >= 3]
    vocab_assets = get_vocab(db)["assets"]
    found: list[Asset] = []
    for part in parts[:4]:
        key = next((k for k in sorted(vocab_assets, key=len, reverse=True) if k in part or part in k), None)
        a = db.get(Asset, vocab_assets[key]) if key else None
        if a and a not in found:
            found.append(a)
    if len(found) < 2:
        base["blocks"].append({"type": "text", "title": "Não encontrei dois ativos para comparar",
                               "text": "Escreva os nomes como estão cadastrados, por exemplo: compare Projeto Aurora e Projeto Brisa."})
        return
    fields = [("Especialidade", lambda a: a.specialty.name), ("Território", lambda a: a.territory), ("Fase Libbs", lambda a: a.libbs_phase),
              ("Fase clínica", lambda a: a.clinical_phase), ("Prioridade", lambda a: a.priority), ("Rota", lambda a: a.route),
              ("Empresa", lambda a: a.company), ("Forma farmacêutica", lambda a: a.pharmaceutical_form), ("Mecanismo", lambda a: a.mechanism),
              ("Lançamento previsto", lambda a: a.expected_launch), ("Responsável", lambda a: a.owner),
              ("Eventos competitivos", lambda a: str(len(a.events))), ("Conclusão da FV", lambda a: a.fv.conclusion if a.fv else None),
              ("Próxima ação", lambda a: a.next_action)]
    base["blocks"].append({"type": "compare", "title": "Comparação", "columns": [a.name for a in found],
                           "rows": [[label] + [fn(a) or "Sem informação" for a in found] for label, fn in fields]})
    base["assets"] = [summary(a) for a in found]


def _summary(db, p, base):
    vocab_assets = get_vocab(db)["assets"]
    key = next((k for k in sorted(vocab_assets, key=len, reverse=True) if re.search(rf"(?<![a-z0-9]){re.escape(k)}(?![a-z0-9])", p.text)), None)
    a = db.get(Asset, vocab_assets[key]) if key else (match_assets(db, p, limit=1) or [None])[0]
    if not a:
        base["blocks"].append({"type": "text", "title": "Não encontrei esse ativo", "text": "Confira o nome ou a molécula como estão cadastrados."})
        return
    ev = sorted(a.events, key=lambda e: e.event_date or date.min, reverse=True)
    base["blocks"].append({"type": "asset", "title": f"Resumo de {a.name}", "asset_id": a.id, "fields": [
        ["Especialidade", a.specialty.name], ["Território", a.territory], ["Molécula", a.molecule], ["Indicação", a.indication],
        ["Empresa", a.company], ["Fase Libbs", a.libbs_phase], ["Fase clínica", a.clinical_phase], ["Prioridade", a.priority],
        ["Rota", a.route], ["Lançamento previsto", a.expected_launch], ["Responsável", a.owner], ["Status atual", a.status_note],
        ["Próxima ação", a.next_action], ["Conclusão da FV", a.fv.conclusion if a.fv else None],
        ["Último movimento competitivo", f"{ev[0].kind} · {ev[0].company or ''} · {ev[0].event_date.strftime('%d/%m/%Y') if ev[0].event_date else 'sem data'}" if ev else None]]})
    base["assets"] = [summary(a)]
    p2 = Parsed(original=p.original, text=p.text, term_groups=[[norm(a.molecule or a.name)]])
    base["documents"] = doc_hits(db, p2, limit=4)


def _late(db, p, base):
    today = date.today()
    stale_limit = datetime.now(timezone.utc) - timedelta(days=90)
    items = _base_query(db, p, use_phase=False).all()
    overdue = [a for a in items if a.next_review and a.next_review < today and a.libbs_phase not in ("Lançado", "Descontinuado")]
    stale = [a for a in items if a.libbs_phase in ACTIVE_PHASES and _aware(a.updated_at) < stale_limit and a not in overdue]
    no_owner = [a for a in items if a.priority in ("P0", "P0c", "P1", "P1c") and not a.owner and a not in overdue and a not in stale]
    base["blocks"].append({"type": "stats", "title": "Situação", "items": [
        {"value": len(overdue), "label": "com revisão vencida"}, {"value": len(stale), "label": "parados há mais de 90 dias"},
        {"value": len(no_owner), "label": "prioritários sem responsável"}]})
    rows, links = [], []
    for a, why in [(a, f"Revisão vencida em {a.next_review.strftime('%d/%m/%Y')}") for a in overdue] + \
                  [(a, f"Sem edição desde {_aware(a.updated_at).strftime('%d/%m/%Y')}") for a in stale] + \
                  [(a, "Prioritário sem responsável") for a in no_owner]:
        rows.append([a.name, a.specialty.name, a.libbs_phase, a.owner or "Sem responsável", why])
        links.append(a.id)
    if rows:
        base["blocks"].append(_table("Precisam de atenção", ["Ativo", "Especialidade", "Fase", "Responsável", "Motivo"], rows[:60], links[:60]))
    else:
        base["blocks"].append({"type": "text", "title": "Tudo em dia", "text": "Nenhum ativo com revisão vencida, parado ou sem responsável."})


def _strategies(db, p):
    q = db.query(Strategy).options(joinedload(Strategy.specialty))
    if p.specialty:
        q = q.join(Specialty, Specialty.id == Strategy.specialty_id).filter(Specialty.code == p.specialty)
    return q.all()


def _strategy(db, p, base):
    for st in _strategies(db, p):
        if not (st.problem or st.territories or st.headline):
            continue
        base["blocks"].append({"type": "strategy", "title": f"Tese {st.specialty.name}", "specialty": st.specialty.name,
                               "specialty_code": st.specialty.code, "headline": st.headline, "problem": st.problem,
                               "choice": st.choice, "action": st.action, "territories": st.territories or [], "updated_at": st.updated_at})
    if not base["blocks"]:
        base["blocks"].append({"type": "text", "title": "Sem one page preenchido",
                               "text": "Preencha a página Estratégia da especialidade para que eu consiga responder."})
    base["documents"] = doc_hits(db, p) if p.term_groups else []


def _gaps(db, p, base):
    for st in _strategies(db, p):
        gaps_j = [j for j in (st.journey or []) if j.get("status") in ("Ausente", "Parcial")]
        attack = [t for t in (st.territories or []) if t.get("decision") in ("Atacar", "Expandir")]
        if not gaps_j and not attack:
            continue
        assets = _base_query(db, Parsed(original="", text="", specialty=st.specialty.code), use_phase=False, use_prio=False).all()
        rows = []
        for t in attack:
            tokens = [x for x in re.split(r"[^a-z0-9]+", norm(t["name"])) if len(x) >= 4]
            n = sum(1 for a in assets if a.libbs_phase != "Descontinuado" and any(x in (a.search_blob or "") for x in tokens))
            active = sum(1 for a in assets if a.libbs_phase in ACTIVE_PHASES and any(x in (a.search_blob or "") for x in tokens))
            rows.append([t["name"], t["decision"], str(n), str(active)])
        base["blocks"].append({"type": "gaps", "title": f"Lacunas em {st.specialty.name}", "journey": gaps_j,
                               "table": {"columns": ["Território", "Decisão", "Ativos", "Em fase ativa"], "rows": rows}})
    if not base["blocks"]:
        base["blocks"].append({"type": "text", "title": "Sem lacunas mapeadas",
                               "text": "Nenhum one page tem fases Ausente ou Parcial nem territórios para atacar."})


def _triggers(db, p, base):
    today = date.today()
    rows = []
    for st in _strategies(db, p):
        for t in st.triggers or []:
            try:
                d = date.fromisoformat(t["date"]) if t.get("date") else None
            except ValueError:
                d = None
            rows.append((d, st.specialty.name, t.get("text", "")))
    if p.years:
        rows = [r for r in rows if r[0] and str(r[0].year) in p.years]
    rows.sort(key=lambda r: (r[0] is None, r[0] or date.max))
    future = [r for r in rows if not r[0] or r[0] >= today]
    past = [r for r in rows if r[0] and r[0] < today]
    fmt = lambda r: [r[0].strftime("%d/%m/%Y") if r[0] else "Sem data", r[1], r[2],
                     (f"em {(r[0] - today).days} dia(s)" if r[0] and r[0] >= today else f"há {(today - r[0]).days} dia(s)") if r[0] else ""]
    if future:
        base["blocks"].append(_table("Próximos gatilhos", ["Data", "Especialidade", "Gatilho", "Quando"], [fmt(r) for r in future[:30]]))
    if past:
        base["blocks"].append(_table("Gatilhos que já passaram", ["Data", "Especialidade", "Gatilho", "Quando"], [fmt(r) for r in past[-10:][::-1]],
                                     note="Avalie se a estratégia precisa de ajuste."))
    if not rows:
        base["blocks"].append({"type": "text", "title": "Nenhum gatilho cadastrado", "text": "Cadastre gatilhos com data na página Estratégia."})


def _competitive(db, p, base):
    q = db.query(CompetitiveEvent, Asset).join(Asset, Asset.id == CompetitiveEvent.asset_id).options(joinedload(Asset.specialty))
    if p.specialty:
        q = q.join(Specialty, Specialty.id == Asset.specialty_id).filter(Specialty.code == p.specialty)
    rows = q.order_by(CompetitiveEvent.event_date.desc()).limit(3000).all()
    kinds = {"fila": "Fila Anvisa", "anvisa": "Fila Anvisa", "deferi": "Deferimento", "indeferi": "Indeferimento", "cmed": "Fila CMED",
             "bqv": "BQV", "importa": "Importação", "lanca": "Lançamento", "patente": "Patente", "estudo": "Estudo clínico"}
    wanted = {v for k, v in kinds.items() if k in p.text}
    if wanted:
        rows = [r for r in rows if r[0].kind in wanted or (r[0].kind == "Protocolo" and "Fila Anvisa" in wanted) or (r[0].kind == "Preço CMED" and "Fila CMED" in wanted)]
    m = re.search(r"ultim[oa]s?\s+(\d{1,2})\s+mes", p.text)
    if m:
        since = date.today() - timedelta(days=30 * int(m.group(1)))
        rows = [r for r in rows if r[0].event_date and r[0].event_date >= since]
    groups = list(p.term_groups)
    if p.company:
        groups.append([norm(p.company)])
    if groups:
        rows = [r for r in rows if any(any(v in norm(f"{r[0].company} {r[0].description} {r[1].search_blob}") for v in g) for g in groups)]
    if p.years:
        rows = [r for r in rows if r[0].event_date and str(r[0].event_date.year) in p.years]
    if not rows:
        base["blocks"].append({"type": "text", "title": "Nenhum movimento competitivo encontrado",
                               "text": "Registre eventos na aba Competitivo de cada ativo ou importe a planilha de análise competitiva."})
        return
    companies: dict = {}
    for e, a in rows:
        if e.company:
            companies[e.company] = companies.get(e.company, 0) + 1
    base["blocks"].append({"type": "stats", "title": f"{len(rows)} movimento(s) competitivo(s)",
                           "items": [{"value": v, "label": k} for k, v in sorted(companies.items(), key=lambda x: -x[1])[:6]]})
    base["blocks"].append(_table("Movimentos", ["Data", "Tipo", "Concorrente", "Nosso ativo", "Detalhe"],
                                 [[e.event_date.strftime("%d/%m/%Y") if e.event_date else "Sem data", e.kind, e.company or "", a.name,
                                   (e.description or "")[:140]] for e, a in rows[:50]],
                                 links=[a.id for e, a in rows[:50]], note="O link abre o nosso ativo relacionado."))


def _launches(db, p, base):
    items = _base_query(db, p, use_phase=False).filter(Asset.libbs_phase != "Descontinuado").all()
    groups = list(p.term_groups) + ([[norm(p.territory)]] if p.territory else [])
    if groups:
        items = [a for a in items if _score(a, groups)]
    items = [a for a in items if a.expected_launch]
    if p.years:
        items = [a for a in items if any(y in a.expected_launch or y[2:] in a.expected_launch for y in p.years)]

    def key(a):
        m = re.search(r"(20\d{2})", a.expected_launch or "") or re.search(r"(\d{2})$", a.expected_launch or "")
        y = int(m.group(1)) if m else 9999
        return y + 2000 if y < 100 else y
    items.sort(key=key)
    if not items:
        base["blocks"].append({"type": "text", "title": "Nenhum lançamento previsto encontrado",
                               "text": "Preencha o campo Lançamento previsto nos ativos para eu conseguir montar o roadmap."})
        return
    base["blocks"].append(_table(f"Roadmap de lançamentos ({len(items)})", ["Previsão", "Ativo", "Especialidade", "Fase", "Prioridade", "Rota"],
                                 [[a.expected_launch, a.name, a.specialty.name, a.libbs_phase, a.priority or "", a.route or ""] for a in items[:80]],
                                 links=[a.id for a in items[:80]]))
    base["assets"] = [summary(a) for a in items[:30]]


def _owner(db, p, base):
    if p.owner:
        items = _base_query(db, p, use_phase=bool(p.phases)).all()
        st = _phase_stats(items)
        st["title"] = f"Carteira de {p.owner}: {len(items)} ativo(s)"
        base["blocks"].append(st)
        base["assets"] = [summary(a) for a in items[:60]]
        return
    owner_q = Parsed(original="", text="", specialty=p.specialty, phases=p.phases, priorities=p.priorities, term_groups=p.term_groups, territory=p.territory)
    items = match_assets(db, owner_q, limit=2000)
    agg: dict = {}
    for a in items:
        k = a.owner or "Sem responsável"
        d = agg.setdefault(k, {"total": 0, "ativos": 0, "prio": 0})
        d["total"] += 1
        d["ativos"] += a.libbs_phase in ACTIVE_PHASES
        d["prio"] += (a.priority or "") in ("P0", "P0c", "P1", "P1c")
    rows = [[k, str(v["total"]), str(v["ativos"]), str(v["prio"])] for k, v in sorted(agg.items(), key=lambda x: -x[1]["total"])]
    base["blocks"].append(_table("Responsáveis", ["Responsável", "Ativos", "Em fase ativa", "P0 e P1"], rows))
    if p.term_groups:
        base["assets"] = [summary(a) for a in items[:30]]


def _documents(db, p, base):
    base["documents"] = doc_hits(db, p, limit=10)
    if not base["documents"]:
        base["blocks"].append({"type": "text", "title": "Nada encontrado nos documentos",
                               "text": "Tente outras palavras ou confira se o documento foi enviado na página Documentos."})
    else:
        base["blocks"].append({"type": "text", "title": f"{len(base['documents'])} trecho(s) encontrados",
                               "text": "Mostro abaixo os trechos mais relevantes, com o documento e a página de origem."})


def _fv(db, p, base):
    q = db.query(FVSummary, Asset).join(Asset, Asset.id == FVSummary.asset_id).options(joinedload(Asset.specialty))
    if p.specialty:
        q = q.join(Specialty, Specialty.id == Asset.specialty_id).filter(Specialty.code == p.specialty)
    rows = q.all()
    groups = list(p.term_groups) + ([[norm(p.territory)]] if p.territory else [])
    if groups:
        rows = [r for r in rows if any(any(v in norm(f"{r[0].conclusion} {r[0].risks} {r[1].search_blob}") for v in g) for g in groups)]
    if not rows:
        base["blocks"].append({"type": "text", "title": "Nenhum resumo de FV encontrado", "text": "Preencha a aba Viabilidade dos ativos."})
        return
    base["blocks"].append(_table(f"Resumos de viabilidade ({len(rows)})", ["Ativo", "Gate", "Data", "Conclusão", "Riscos"],
                                 [[a.name, f.gate or "", f.fv_date.strftime("%d/%m/%Y") if f.fv_date else "", (f.conclusion or "")[:180], (f.risks or "")[:140]] for f, a in rows[:40]],
                                 links=[a.id for f, a in rows[:40]]))


def _recent(db, p, base):
    days = 1 if "hoje" in p.text else 30 if "mes" in p.text else 7
    since = datetime.now(timezone.utc) - timedelta(days=days)
    logs = db.query(AuditLog).filter(AuditLog.at >= since, AuditLog.entity.in_(["asset", "strategy", "document", "import"])) \
        .order_by(AuditLog.at.desc()).limit(80).all()
    if not logs:
        base["blocks"].append({"type": "text", "title": "Nenhuma alteração no período", "text": f"Nada foi alterado nos últimos {days} dia(s)."})
        return
    base["blocks"].append(_table(f"Alterações nos últimos {days} dia(s)", ["Quando", "Quem", "O que", "Onde"],
                                 [[_aware(h.at).strftime("%d/%m %H:%M"), h.user_name or "", f"{h.action}{' de ' + h.field if h.field else ''}", h.entity_label or ""] for h in logs],
                                 links=[h.entity_id if h.entity == "asset" else None for h in logs]))


def _help(db, p, base):
    base["blocks"].append({"type": "help", "title": "O que posso responder",
                           "groups": [{"title": t, "items": items} for t, items in HELP_EXAMPLES]})


HANDLERS = {"find": _find, "count": _count, "compare": _compare, "summary": _summary, "late": _late, "strategy": _strategy,
            "gaps": _gaps, "triggers": _triggers, "competitive": _competitive, "launches": _launches, "owner": _owner,
            "documents": _documents, "fv": _fv, "recent": _recent, "help": _help}


def answer(db: Session, q: str, explicit_sp: str | None = None) -> dict:
    brain, vocab = get_brain(db), get_vocab(db)
    p = parse(q, brain, vocab, explicit_sp)
    base = {"question": q, "intent": p.intent, "intent_label": brain.labels.get(p.intent, p.intent), "confidence": p.confidence,
            "filters": p.filters(), "corrections": p.corrections, "blocks": [], "assets": [], "documents": [], "suggestions": []}
    HANDLERS.get(p.intent, _find)(db, p, base)
    # pergunta específica sem resultado: tenta a busca geral antes de desistir
    if p.intent not in ("find", "help", "recent") and not _has_result(base) and (p.term_groups or p.territory):
        alt = {"blocks": [], "assets": [], "documents": []}
        _find(db, p, alt)
        if _has_result(alt):
            base["blocks"].append({"type": "note", "text": "Não achei uma resposta direta, então mostro os ativos e documentos relacionados."})
            base["blocks"] += alt["blocks"]
            base["assets"], base["documents"] = alt["assets"], alt["documents"]
    if not _has_result(base):
        base["blocks"].append({"type": "text", "title": "Não encontrei nada com esses termos",
                               "text": "Tente a molécula, a empresa ou a patologia, ou escolha uma das sugestões."})
        base["suggestions"] = suggestions(p, vocab)
    base["result_count"] = len(base["assets"]) + len(base["documents"]) + sum(
        len(b.get("rows", [])) + len(b.get("fields", [])) + len(b.get("groups", [])) + (1 if b["type"] in ("strategy", "gaps") else 0)
        for b in base["blocks"])
    return base


def _has_result(base: dict) -> bool:
    return bool(base["assets"] or base["documents"] or any(b["type"] in ("table", "compare", "asset", "strategy", "gaps", "help") or
                                                           (b["type"] == "stats" and b.get("items")) for b in base["blocks"]))

from .intel_answers import INTEL_HANDLERS  # noqa: E402
HANDLERS.update(INTEL_HANDLERS)