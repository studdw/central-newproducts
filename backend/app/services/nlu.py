"""Entendimento de perguntas do assistente (sem IA externa).

Etapas:
1. Normaliza a pergunta e corrige erros de digitação comparando com o vocabulário real do banco.
2. Expande sinônimos (arquivo assistant_training.json + termos ensinados na tela Treinar assistente).
3. Pontua cada intenção pelos gatilhos encontrados e pela semelhança com perguntas de exemplo.
4. Extrai entidades: especialidade, fase, prioridade, ano, rota, interesse, responsável, empresa, território.
"""
import difflib
import json
import os
import re
import threading
import time
from dataclasses import dataclass, field

from sqlalchemy.orm import Session

from ..constants import ACTIVE_PHASES, PHASES, PRIORITIES
from ..textnorm import norm

TRAIN_PATH = os.path.join(os.path.dirname(__file__), "..", "assistant_training.json")
CACHE_SECONDS = 120

STOP = set((
    "a o os as de da do das dos e em no na nos nas para pra pro por com sem que qual quais quem como onde quando "
    "temos tem ter ha existe existem sobre um uma uns umas me nos nosso nossa nossos nossas meu minha voce voces "
    "mostre mostrar liste listar lista quero queria ver tudo sabemos sabe saber produtos produto projetos projeto "
    "oportunidades oportunidade ativos ativo estao esta estamos fase fases hoje atual atuais area areas e sao foi "
    "explique explica resuma resumo resumir compare comparar comparacao entre versus vs isso essa esse este esta "
    "algum alguma alguns algumas mais menos muito pouco ja ainda agora tambem so apenas favor por favor pode poderia "
    "dizer diga informe busque procure encontre qualquer coisa coisas libbs nossa nosso ao aos as pelo pela pelos pelas "
    "seu sua seus suas lhe dele dela eles elas isso aquilo aqui la ai vai vamos sera seria fazer faz feito "
    "proximo proximos proxima proximas ultimo ultimos ultima ultimas mes meses dia dias semana semanas ano anos "
    "agora antes depois desde ate hoje ontem amanha geral todos todas cada"
).split())
# palavras comuns que nunca devem ser "corrigidas"
COMMON = STOP | set("andamento prioritarios prioritarias responsavel responsaveis lancamento lancamentos concorrentes "
                    "documentos estrategia lacunas gatilhos parados atrasados quantos quantas compare resuma".split())

SPECIALTY_WORDS = {
    "CARDIO": ["cardio", "cardiologia", "cardiometabolico", "cardiometabolica", "cardiovascular", "metabolico", "metabolica"],
    "SNC": ["snc", "sistema nervoso", "neuro", "neurologia", "psiquiatria", "saude mental"],
    "DERMATO": ["dermato", "dermatologia", "derma", "pele"],
    "GOB": ["gob", "gineco", "ginecologia", "obstetricia", "saude da mulher", "saude feminina"],
}
PHASE_WORDS = {norm(p): p for p in PHASES}
PHASE_WORDS.update({
    "pre viabilidade": "Pré-Viabilidade", "pre-viabilidade": "Pré-Viabilidade", "previa": "Pré-Viabilidade",
    "pre via": "Pré-Viabilidade", "pre-via": "Pré-Viabilidade", "wishlist": "Wish list", "wish": "Wish list",
    "lancados": "Lançado", "lancado": "Lançado", "no mercado": "Lançado", "execucao": "Execução", "em execucao": "Execução",
    "descontinuados": "Descontinuado", "descontinuado": "Descontinuado", "cancelados": "Descontinuado",
    "mapeados": "Mapeamento", "mapeando": "Mapeamento", "planejando": "Planejamento",
})
ACTIVE_WORDS = ["em andamento", "andamento", "fases ativas", "fase ativa", "rodando", "em curso", "ativos no pipeline"]
PRIO_TOP_WORDS = ["prioritarios", "prioritarias", "prioridade alta", "alta prioridade", "foco", "principais apostas", "top"]
ROUTE_WORDS = {
    "licenciamento": "Licenciamento", "licenciar": "Licenciamento", "similar via parceria": "Similar via parceria",
    "similar b2b": "Similar B2B", "b2b": "Similar B2B", "desenvolvimento interno": "Desenvolvimento interno",
    "interno": "Desenvolvimento interno", "parceria externa": "Parceria externa",
}
INTEREST_WORDS = {"temos interesse": "Sim", "com interesse": "Sim", "interessantes": "Sim", "sem interesse": "Não", "nao temos interesse": "Não", "descartados": "Não"}


def phrase_in(phrase: str, text: str) -> bool:
    phrase = phrase.strip()
    if not phrase:
        return False
    return re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text) is not None


def remove_phrase(phrase: str, text: str) -> str:
    return re.sub(rf"(?<![a-z0-9]){re.escape(phrase.strip())}(?![a-z0-9])", " ", text)


# ---------------------------------------------------------------- base de conhecimento

@dataclass
class Brain:
    intents: dict = field(default_factory=dict)        # nome -> {label, triggers[]}
    synonyms: dict = field(default_factory=dict)       # canonico -> set(variantes)
    examples: list = field(default_factory=list)       # (texto_norm, intent)
    labels: dict = field(default_factory=dict)


_lock = threading.Lock()
_cache: dict = {"at": 0.0, "brain": None, "vocab_at": 0.0, "vocab": None}


def invalidate() -> None:
    with _lock:
        _cache["at"] = 0.0
        _cache["vocab_at"] = 0.0


def _load_json() -> dict:
    try:
        with open(TRAIN_PATH, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"intents": {"find": {"label": "Encontrar ativos", "triggers": []}}, "synonyms": {}, "examples": []}


def get_brain(db: Session) -> Brain:
    now = time.time()
    with _lock:
        if _cache["brain"] is not None and now - _cache["at"] < CACHE_SECONDS:
            return _cache["brain"]
    raw = _load_json()
    b = Brain()
    for name, spec in raw.get("intents", {}).items():
        b.intents[name] = {"label": spec.get("label", name), "triggers": [norm(t) for t in spec.get("triggers", []) if norm(t)]}
        b.labels[name] = spec.get("label", name)
    for canon, variants in raw.get("synonyms", {}).items():
        b.synonyms.setdefault(norm(canon), set()).update(norm(v) for v in variants if norm(v))
    for ex in raw.get("examples", []):
        if ex.get("intent") in b.intents:
            b.examples.append((norm(ex["text"]), ex["intent"]))
    try:
        from ..assistant_models import AssistantTerm
        for t in db.query(AssistantTerm).all():
            p, target = norm(t.phrase), t.target
            if not p:
                continue
            if t.kind == "sinonimo":
                b.synonyms.setdefault(norm(target), set()).add(p)
            elif t.kind == "gatilho" and target in b.intents:
                b.intents[target]["triggers"].append(p)
            elif t.kind == "exemplo" and target in b.intents:
                b.examples.append((p, target))
    except Exception:
        pass  # tabela ainda não migrada: segue só com o arquivo
    with _lock:
        _cache["brain"], _cache["at"] = b, now
    return b


def get_vocab(db: Session) -> dict:
    """Valores reais do banco usados para reconhecer nomes e corrigir digitação."""
    now = time.time()
    with _lock:
        if _cache["vocab"] is not None and now - _cache["vocab_at"] < CACHE_SECONDS:
            return _cache["vocab"]
    from ..models import Asset
    v = {"owners": {}, "companies": {}, "territories": {}, "assets": {}, "words": set()}
    rows = db.query(Asset.id, Asset.name, Asset.molecule, Asset.owner, Asset.company, Asset.territory).limit(20000).all()
    for aid, name, mol, owner, comp, terr in rows:
        for key, val, store in ((owner, owner, "owners"), (comp, comp, "companies"), (terr, terr, "territories")):
            k = norm(key)
            if k and len(k) >= 3:
                v[store][k] = val
        for k in (norm(name), norm(mol)):
            if k and len(k) >= 3:
                v["assets"].setdefault(k, aid)
        for txt in (name, mol, comp, terr, owner):
            v["words"].update(w for w in norm(txt).split() if len(w) >= 4)
    with _lock:
        _cache["vocab"], _cache["vocab_at"] = v, now
    return v


# ---------------------------------------------------------------- interpretação

@dataclass
class Parsed:
    original: str
    text: str
    intent: str = "find"
    confidence: int = 50
    scores: dict = field(default_factory=dict)
    corrections: list = field(default_factory=list)
    specialty: str | None = None
    phases: list = field(default_factory=list)
    priorities: list = field(default_factory=list)
    years: list = field(default_factory=list)
    route: str | None = None
    interest: str | None = None
    owner: str | None = None
    company: str | None = None
    territory: str | None = None
    concepts: list = field(default_factory=list)       # termos canônicos vindos de sinônimos
    terms: list = field(default_factory=list)          # palavras-chave restantes
    term_groups: list = field(default_factory=list)    # cada grupo: variantes aceitas para um conceito

    def filters(self) -> dict:
        return {k: v for k, v in {
            "especialidade": self.specialty, "fase": self.phases or None, "prioridade": self.priorities or None,
            "ano": self.years or None, "rota": self.route, "interesse": self.interest, "responsavel": self.owner,
            "empresa": self.company, "territorio": self.territory, "conceitos": self.concepts or None,
            "termos": self.terms or None,
        }.items() if v}


def _known_words(brain: Brain, vocab: dict) -> set:
    words = set(vocab["words"])
    for spec in brain.intents.values():
        for t in spec["triggers"]:
            words.update(w for w in t.split() if len(w) >= 4)
    for canon, variants in brain.synonyms.items():
        for p in [canon, *variants]:
            words.update(w for w in p.split() if len(w) >= 4)
    for ws in SPECIALTY_WORDS.values():
        for p in ws:
            words.update(w for w in p.split() if len(w) >= 4)
    words.update(w for p in PHASE_WORDS for w in p.split() if len(w) >= 4)
    for group in (ACTIVE_WORDS, PRIO_TOP_WORDS, list(ROUTE_WORDS), list(INTEREST_WORDS)):
        words.update(w for p in group for w in p.split() if len(w) >= 4)
    return words


def correct(text: str, known: set) -> tuple[str, list]:
    out, fixes = [], []
    known_list = list(known)
    for tok in text.split():
        if len(tok) >= 5 and tok not in known and not tok.isdigit() and tok not in COMMON:
            m = difflib.get_close_matches(tok, known_list, n=1, cutoff=0.82)
            if m:
                fixes.append({"de": tok, "para": m[0]})
                out.append(m[0])
                continue
        out.append(tok)
    return " ".join(out), fixes


def _similar(a: str, b: str) -> float:
    sa, sb = set(a.split()) - STOP, set(b.split()) - STOP
    jacc = len(sa & sb) / len(sa | sb) if sa and sb else 0.0
    return max(jacc, difflib.SequenceMatcher(None, a, b).ratio() * 0.9)


def parse(q: str, brain: Brain, vocab: dict, explicit_specialty: str | None = None) -> Parsed:
    base = norm(q)
    text, fixes = correct(base, _known_words(brain, vocab))
    p = Parsed(original=q, text=text, corrections=fixes)
    work = f" {text} "

    # intenção: gatilhos (frases longas valem mais) + exemplos parecidos
    scores: dict[str, float] = {}
    for name, spec in brain.intents.items():
        s = 0.0
        for t in spec["triggers"]:
            if phrase_in(t, work):
                s += 1.0 + 0.5 * (len(t.split()) - 1)
        if s:
            scores[name] = s
    for ex_text, intent in brain.examples:
        sim = _similar(text, ex_text)
        if sim >= 0.6:
            scores[intent] = scores.get(intent, 0) + 3.0 * sim
    # "find" é o padrão; perde para qualquer intenção mais específica com a mesma força
    if "find" in scores and len(scores) > 1:
        scores["find"] *= 0.5
    if scores:
        best = max(scores, key=scores.get)
        total = sum(scores.values())
        p.intent = best
        p.confidence = int(min(98, 40 + 60 * scores[best] / (total + 0.5)))
    else:
        p.intent, p.confidence = "find", 35
    p.scores = {k: round(v, 2) for k, v in sorted(scores.items(), key=lambda x: -x[1])}

    # remove gatilhos da intenção vencedora para não virarem palavra-chave
    for t in brain.intents.get(p.intent, {}).get("triggers", []):
        work = remove_phrase(t, work)

    # especialidade
    p.specialty = explicit_specialty
    for code, words in SPECIALTY_WORDS.items():
        for w in sorted(words, key=len, reverse=True):
            if phrase_in(w, work):
                p.specialty = p.specialty or code
                work = remove_phrase(w, work)

    # fase
    for w in ACTIVE_WORDS:
        if phrase_in(w, work):
            p.phases = list(ACTIVE_PHASES)
            work = remove_phrase(w, work)
    for k in sorted(PHASE_WORDS, key=len, reverse=True):
        if phrase_in(k, work):
            if PHASE_WORDS[k] not in p.phases:
                p.phases.append(PHASE_WORDS[k])
            work = remove_phrase(k, work)

    # prioridade
    for n, c in re.findall(r"(?<![a-z0-9])p([0-3])(c?)(?![a-z0-9])", work):
        p.priorities += [f"P{n}", f"P{n}c"] if not c else [f"P{n}c"]
    work = re.sub(r"(?<![a-z0-9])p[0-3]c?(?![a-z0-9])", " ", work)
    for w in PRIO_TOP_WORDS:
        if phrase_in(w, work):
            p.priorities += ["P0", "P0c", "P1", "P1c"]
            work = remove_phrase(w, work)
    p.priorities = [x for x in dict.fromkeys(p.priorities) if x in PRIORITIES]

    # anos (lançamento)
    p.years = sorted(set(re.findall(r"(?<![0-9])(20[2-4][0-9])(?![0-9])", work)))
    work = re.sub(r"(?<![0-9])20[2-4][0-9](?![0-9])", " ", work)

    # rota e interesse
    for k in sorted(ROUTE_WORDS, key=len, reverse=True):
        if phrase_in(k, work):
            p.route = ROUTE_WORDS[k]
            work = remove_phrase(k, work)
            break
    for k, v in INTEREST_WORDS.items():
        if phrase_in(k, work):
            p.interest = v
            work = remove_phrase(k, work)

    # entidades do banco: frase completa primeiro, depois primeiro nome do responsável
    for store, attr in (("owners", "owner"), ("companies", "company"), ("territories", "territory")):
        for k in sorted(vocab[store], key=len, reverse=True):
            if phrase_in(k, work):
                setattr(p, attr, vocab[store][k])
                if attr != "territory":
                    work = remove_phrase(k, work)
                break
    if not p.owner:
        for k, val in vocab["owners"].items():
            first = k.split()[0]
            if len(first) >= 4 and phrase_in(first, work):
                p.owner = val
                work = remove_phrase(first, work)
                break

    # sinônimos -> conceitos
    for canon, variants in brain.synonyms.items():
        hits = [v for v in [canon, *variants] if phrase_in(v, work)]
        if hits:
            p.concepts.append(canon)
            p.term_groups.append(sorted({canon, *variants}, key=len, reverse=True))
            for h in sorted(hits, key=len, reverse=True):
                work = remove_phrase(h, work)

    # palavras-chave restantes
    for tok in re.split(r"[^a-z0-9+\-]+", work):
        if len(tok) >= 3 and tok not in STOP and not tok.isdigit():
            p.terms.append(tok)
            p.term_groups.append([tok])
    p.terms = p.terms[:8]
    # sem gatilho, mas com filtros claros: a busca é confiável
    if not scores and (p.specialty or p.phases or p.priorities or p.owner or p.company or p.territory or p.concepts or p.route):
        p.confidence = 70
    p.term_groups = p.term_groups[:10]
    return p


def suggestions(p: Parsed, vocab: dict, limit: int = 5) -> list[str]:
    """Quando nada é encontrado, sugere nomes reais parecidos com o que foi digitado."""
    pool = list(vocab["assets"].keys()) + list(vocab["territories"].keys()) + list(vocab["companies"].keys())
    out: list[str] = []
    for t in p.terms:
        for m in difflib.get_close_matches(t, pool, n=3, cutoff=0.6):
            if m not in out:
                out.append(m)
        for k in pool:
            if t in k and k not in out and len(out) < limit * 2:
                out.append(k)
    return out[:limit]
