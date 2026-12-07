"""Assistente sem LLM: interpreta a pergunta com regras, consulta o banco e os documentos
e devolve uma resposta estruturada sempre com fontes. Preparado para receber um LLM corporativo
no futuro: basta enviar ao modelo somente os ativos e trechos recuperados aqui."""
import re
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from ..constants import ACTIVE_PHASES, PHASES, PRIORITIES
from ..models import Asset, DocChunk, Document, Specialty, Strategy
from ..textnorm import norm
from .assets import summary

STOP = set(("a o os as de da do das dos e em no na nos nas para por com sem que qual quais quem como "
            "temos tem ter ha existe existem sobre um uma uns umas me nos nosso nossa nossos nossas "
            "mostre mostrar liste listar lista quero ver tudo sabemos sabe produtos produto projetos projeto "
            "oportunidades oportunidade ativos ativo estao esta fase hoje atual atuais area areas "
            "explique explica resuma resumo resumir compare comparar comparacao entre versus vs "
            "estrategia estrategica tese principais maiores gaps gap lacunas lacuna atrasados atrasado "
            "parados parado pendentes pendente revisao vencida vencidos parecem").split())

SPECIALTY_WORDS = {
    "CARDIO": ["cardio", "cardiologia", "cardiometabolico", "cardiometabolica", "cardiovascular"],
    "SNC": ["snc", "sistema nervoso", "neuro", "psiquiatria"],
    "DERMATO": ["dermato", "dermatologia", "derma", "pele"],
    "GOB": ["gob", "gineco", "ginecologia", "obstetricia", "saude da mulher"],
}
PHASE_WORDS = {norm(p): p for p in PHASES}
PHASE_WORDS.update({"pre viabilidade": "Pré-Viabilidade", "pre-viabilidade": "Pré-Viabilidade", "previa": "Pré-Viabilidade",
                    "pre via": "Pré-Viabilidade", "wishlist": "Wish list", "lancados": "Lançado",
                    "execucao": "Execução", "descontinuados": "Descontinuado"})


def detect_specialty(qn: str, explicit: str | None) -> str | None:
    if explicit:
        return explicit
    for code, words in SPECIALTY_WORDS.items():
        if any(re.search(rf"\b{re.escape(w)}\b", qn) for w in words):
            return code
    return None


def detect_phase(qn: str) -> str | None:
    for k in sorted(PHASE_WORDS, key=len, reverse=True):
        if re.search(rf"(?<![a-z]){re.escape(k)}(?![a-z])", qn):
            return PHASE_WORDS[k]
    return None


def detect_priority(qn: str) -> list[str]:
    found = re.findall(r"\bp([0-3])(c?)\b", qn)
    out = []
    for n, c in found:
        out += [f"P{n}", f"P{n}c"] if not c else [f"P{n}c"]
    return [p for p in out if p in PRIORITIES]


def keywords(qn: str, remove: list[str]) -> list[str]:
    for r in remove:
        qn = qn.replace(r, " ")
    toks = [t for t in re.split(r"[^a-z0-9+\-]+", qn) if len(t) >= 3 and t not in STOP]
    return toks[:8]


def detect_intent(qn: str) -> str:
    if re.search(r"\b(compar|versus|vs\b|diferenca entre)", qn):
        return "compare"
    if re.search(r"\b(gap|gaps|lacuna|white space|ausente|onde nao estamos)", qn):
        return "gaps"
    if re.search(r"\b(atrasad|parad|vencid|pendent|desatualizad|sem atualiza)", qn):
        return "late"
    if re.search(r"\b(estrategi|tese|warzone|one page|jornada|decisao)", qn):
        return "strategy"
    if re.search(r"\b(resum|tudo sobre|tudo que sabemos|me fale sobre|detalhe)", qn):
        return "summary"
    return "find"


def _asset_query(db: Session, sp_code: str | None):
    q = db.query(Asset).options(joinedload(Asset.specialty))
    if sp_code:
        q = q.join(Specialty).filter(Specialty.code == sp_code)
    return q


def match_assets(db: Session, sp_code, phase, prios, terms, limit=60):
    q = _asset_query(db, sp_code)
    if phase:
        q = q.filter(Asset.libbs_phase == phase)
    if prios:
        q = q.filter(Asset.priority.in_(prios))
    items = q.limit(3000).all()
    if not terms:
        return items[:limit]
    scored = []
    for a in items:
        blob = a.search_blob or ""
        score = sum(3 if norm(a.molecule or a.name).startswith(t) else 1 for t in terms if t in blob)
        if score:
            scored.append((score, a))
    scored.sort(key=lambda x: (-x[0], x[1].name))
    return [a for _, a in scored[:limit]]


def doc_hits(db: Session, terms: list[str], sp_code: str | None, limit=6):
    if not terms:
        return []
    q = db.query(DocChunk, Document).join(Document, Document.id == DocChunk.document_id)
    if sp_code:
        q = q.outerjoin(Specialty, Specialty.id == Document.specialty_id).filter(
            or_(Specialty.code == sp_code, Document.specialty_id.is_(None)))
    q = q.filter(or_(*[DocChunk.text_norm.like(f"%{t}%") for t in terms]))
    rows = q.limit(400).all()
    scored = []
    for ch, doc in rows:
        s = sum(ch.text_norm.count(t) for t in terms) + 2 * sum(1 for t in terms if t in ch.text_norm)
        scored.append((s, ch, doc))
    scored.sort(key=lambda x: -x[0])
    out, seen = [], set()
    for s, ch, doc in scored:
        key = (doc.id, ch.location)
        if key in seen:
            continue
        seen.add(key)
        out.append({"document_id": doc.id, "title": doc.title, "location": ch.location,
                    "snippet": _snippet(ch.text, terms)})
        if len(out) >= limit:
            break
    return out


def _snippet(text: str, terms: list[str], width=320) -> str:
    tn = norm(text)
    pos = min([tn.find(t) for t in terms if tn.find(t) >= 0] or [0])
    start = max(pos - 100, 0)
    s = text[start:start + width].strip()
    return ("..." if start else "") + s + ("..." if start + width < len(text) else "")


def _count_by(items, attr):
    out = {}
    for a in items:
        k = getattr(a, attr) or "Sem informação"
        out[k] = out.get(k, 0) + 1
    return out


def answer(db: Session, q: str, explicit_sp: str | None = None) -> dict:
    qn = norm(q)
    sp = detect_specialty(qn, explicit_sp)
    phase = detect_phase(qn)
    prios = detect_priority(qn)
    intent = detect_intent(qn)
    remove = [w for ws in SPECIALTY_WORDS.values() for w in ws] + list(PHASE_WORDS.keys())
    terms = keywords(qn, remove)
    filters = {"especialidade": sp, "fase": phase, "prioridade": prios or None, "termos": terms}
    base = {"question": q, "intent": intent, "filters": filters, "blocks": [], "assets": [], "documents": []}

    if intent == "compare":
        parts = re.split(r"\b(?:e|com|versus|vs|x)\b", qn.split("compar", 1)[-1] if "compar" in qn else qn)
        names = [p.strip(" ?.,") for p in parts if len(p.strip(" ?.,")) >= 3][:3]
        found = []
        for n in names:
            m = match_assets(db, sp, None, None, keywords(n, []), limit=1)
            if m and m[0] not in found:
                found.append(m[0])
        if len(found) < 2:
            base["blocks"].append({"type": "text", "title": "Não encontrei dois ativos para comparar",
                                   "text": "Escreva os nomes como estão cadastrados, por exemplo: compare Molécula A e Molécula B."})
        else:
            fields = [("Especialidade", lambda a: a.specialty.name), ("Território", lambda a: a.territory),
                      ("Fase Libbs", lambda a: a.libbs_phase), ("Fase clínica", lambda a: a.clinical_phase),
                      ("Prioridade", lambda a: a.priority), ("Rota", lambda a: a.route),
                      ("Empresa", lambda a: a.company), ("Forma farmacêutica", lambda a: a.pharmaceutical_form),
                      ("Mecanismo", lambda a: a.mechanism), ("Lançamento previsto", lambda a: a.expected_launch),
                      ("Responsável", lambda a: a.owner), ("Próxima ação", lambda a: a.next_action)]
            base["blocks"].append({"type": "compare", "title": "Comparação",
                                   "columns": [a.name for a in found],
                                   "rows": [[label] + [fn(a) or "Sem informação" for a in found] for label, fn in fields]})
            base["assets"] = [summary(a) for a in found]
        return base

    if intent == "late":
        today = date.today()
        stale_limit = datetime.now(timezone.utc) - timedelta(days=90)
        items = _asset_query(db, sp).all()
        overdue = [a for a in items if a.next_review and a.next_review < today and a.libbs_phase not in ("Lançado", "Descontinuado")]
        stale = [a for a in items if a.libbs_phase in ACTIVE_PHASES and _aware(a.updated_at) < stale_limit]
        base["blocks"].append({"type": "stats", "title": "Situação", "items": [
            {"value": len(overdue), "label": "com revisão vencida"},
            {"value": len(stale), "label": "ativos sem atualização há mais de 90 dias"}]})
        base["assets"] = [summary(a) for a in (overdue + [s for s in stale if s not in overdue])][:60]
        if not base["assets"]:
            base["blocks"].append({"type": "text", "title": "Tudo em dia", "text": "Nenhum ativo com revisão vencida ou parado."})
        base["blocks"].append({"type": "note", "text": "Critério: data de próxima revisão no passado ou ativo em fase ativa sem edição há 90 dias."})
        return base

    if intent in ("strategy", "gaps"):
        strategies = db.query(Strategy).options(joinedload(Strategy.specialty))
        if sp:
            strategies = strategies.join(Specialty).filter(Specialty.code == sp)
        for st in strategies.all():
            if intent == "strategy":
                base["blocks"].append({"type": "strategy", "title": f"Tese {st.specialty.name}", "specialty": st.specialty.name,
                                       "specialty_code": st.specialty.code,
                                       "headline": st.headline, "problem": st.problem, "choice": st.choice,
                                       "action": st.action, "territories": st.territories or [],
                                       "updated_at": st.updated_at})
            else:
                gaps_j = [j for j in (st.journey or []) if j.get("status") in ("Ausente", "Parcial")]
                attack = [t for t in (st.territories or []) if t.get("decision") in ("Atacar", "Expandir")]
                assets = _asset_query(db, st.specialty.code).all()
                rows = []
                for t in attack:
                    tn = norm(t["name"])
                    tokens = [x for x in re.split(r"[^a-z0-9]+", tn) if len(x) >= 4]
                    n = sum(1 for a in assets if a.libbs_phase not in ("Descontinuado",)
                            and any(x in (a.search_blob or "") for x in tokens))
                    rows.append([t["name"], t["decision"], str(n)])
                base["blocks"].append({"type": "gaps", "title": f"Lacunas em {st.specialty.name}",
                                       "journey": gaps_j,
                                       "table": {"columns": ["Território", "Decisão", "Ativos relacionados"], "rows": rows}})
        if not base["blocks"]:
            base["blocks"].append({"type": "text", "title": "Sem one page cadastrado",
                                   "text": "Preencha a página Estratégia da especialidade para que eu consiga responder."})
        base["assets"] = [summary(a) for a in match_assets(db, sp, phase, prios, terms, 20)] if terms else []
        base["documents"] = doc_hits(db, terms or ["tese", "estrategia"], sp)
        return base

    items = match_assets(db, sp, phase, prios, terms)
    base["assets"] = [summary(a) for a in items]
    if intent == "summary" and items:
        a = items[0]
        base["blocks"].append({"type": "asset", "title": f"Resumo de {a.name}", "asset_id": a.id, "fields": [
            ["Especialidade", a.specialty.name], ["Território", a.territory], ["Indicação", a.indication],
            ["Empresa", a.company], ["Fase Libbs", a.libbs_phase], ["Fase clínica", a.clinical_phase],
            ["Prioridade", a.priority], ["Rota", a.route], ["Status atual", a.status_note],
            ["Próxima ação", a.next_action], ["Responsável", a.owner],
            ["Eventos competitivos", str(len(a.events))]]})
    elif items:
        by_phase = _count_by(items, "libbs_phase")
        base["blocks"].append({"type": "stats", "title": f"Encontrei {len(items)} ativo(s)" + (" (mostrando os 60 mais relevantes)" if len(items) >= 60 else ""),
                               "items": [{"value": v, "label": k} for k, v in sorted(by_phase.items(), key=lambda x: PHASES.index(x[0]) if x[0] in PHASES else 99)]})
    else:
        base["blocks"].append({"type": "text", "title": "Nenhum ativo encontrado",
                               "text": "Tente outro termo, a molécula, a empresa ou a patologia. Os documentos relacionados aparecem abaixo, se houver."})
    base["documents"] = doc_hits(db, terms, sp)
    return base


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
