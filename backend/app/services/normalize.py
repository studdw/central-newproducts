"""Padronização de nomenclatura farmacêutica e correspondência com o dicionário de dados.

Regras:
- Correspondência exata (após normalização) ou de-para aprovado: liga automaticamente.
- Semelhança alta, mas não exata: cria sugestão ('sugerido') e a linha fica pendente de validação humana.
- Sem semelhança: o registro novo é criado quando o lote for aprovado.
"""
import difflib
import re

from sqlalchemy.orm import Session

from ..intel_models import Alias, Company, Substance
from ..textnorm import norm

SUGGEST_MIN = 0.84   # abaixo disso, consideramos outro registro

# ---------------------------------------------------------------- substâncias

SALT_WORDS = {"de", "do", "da"}


def substance_key(raw: str | None) -> str:
    """Chave de comparação: minúsculas, sem acento, combinações em ordem alfabética separadas por ' + '."""
    if not raw:
        return ""
    t = re.sub(r"\s*(?:/|;|,|\+)\s*", " + ", str(raw))
    t = norm(t)
    if not t:
        return ""
    t = re.sub(r"\b\d+[.,]?\d*\s*(mg|mcg|g|ui|ml|%)\b", " ", t)
    parts = re.split(r"\s*(?:\+|/|;|,|\bassociado a\b|\bassociacao\b|\bcom\b|\be\b)\s*", t)
    parts = [" ".join(p.split()) for p in parts if p and p.strip(" .-")]
    parts = sorted(set(p.strip(" .-") for p in parts if len(p.strip(" .-")) > 1))
    return " + ".join(parts)


SALTS = ["cloridrato de", "dicloridrato de", "bromidrato de", "maleato de", "besilato de", "mesilato de", "succinato de", "fumarato de",
         "hemifumarato de", "tartarato de", "sulfato de", "acetato de", "citrato de", "oxalato de", "valerato de", "propionato de",
         "dipropionato de", "fosfato de", "hiclato de", "calcica", "sodica", "potassica", "magnesica", "monoidratada", "monoidratado",
         "di-hidratada", "di-hidratado", "hemi-hidratada", "hidratada", "hidratado", "base", "anidra", "anidro"]


def strip_salts(key: str) -> str:
    """Remove sal e hidratação da chave (ex.: 'rosuvastatina calcica' -> 'rosuvastatina'). Usado só para SUGERIR."""
    parts = []
    for part in key.split(" + "):
        p = f" {part} "
        for s in SALTS:
            p = p.replace(f" {s} ", " ")
        parts.append(" ".join(p.split()))
    return " + ".join(sorted(x for x in parts if x))


def substance_label(raw: str) -> str:
    key = substance_key(raw)
    return " + ".join(p[:1].upper() + p[1:] for p in key.split(" + ")) if key else (raw or "").strip()


# ---------------------------------------------------------------- empresas

COMPANY_DROP = {"ltda", "sa", "s.a", "s.a.", "s/a", "eireli", "me", "epp", "ind", "industria", "industrias", "comercio", "com",
                "e", "de", "do", "da", "dos", "das", "farmaceutica", "farmaceuticos", "farmaceutico", "farma", "pharma",
                "pharmaceutical", "pharmaceuticals", "laboratorio", "laboratorios", "lab", "labs", "quimica", "quimico",
                "produtos", "medicamentos", "inc", "corp", "co", "gmbh", "ag", "plc", "limited", "ltd", "brasil", "brazil"}


def company_key(raw: str | None) -> str:
    t = re.sub(r"\bs\s*[/.]?\s*a\b\.?", " ", (raw or "").lower())
    t = norm(t)
    tokens = [w.strip(".-") for w in t.split()]
    core = [w for w in tokens if w and w not in COMPANY_DROP]
    return " ".join(core) or " ".join(tokens)


# ---------------------------------------------------------------- formas farmacêuticas

FORM_RULES: list[tuple[str, str]] = [
    (r"\b(com|comp|cpr)\.?\s*(rev\.?\s*)?(de\s*)?lib(\.|eracao)?\s*(prol|prolongada|ret|retardada|mod|modificada)\b|\bxr\b|\b(lp|lr)\b", "Comprimido de liberação prolongada"),
    (r"\b(com|comp|cpr)\.?\s*(orodisp|dispersivel)\b|\borodispersivel\b|\bodt\b", "Comprimido orodispersível"),
    (r"\b(com|comp|cpr)\.?\s*(eferv|efervescente)\b", "Comprimido efervescente"),
    (r"\b(com|comp|cpr)\.?\s*(rev|revestido)\b|\bcomprimido revestido\b", "Comprimido revestido"),
    (r"\b(com|comp|cpr|comprimido|comprimidos|tablet)\b", "Comprimido"),
    (r"\b(cap|caps|capsula|capsulas)\.?\s*(mole|gel)\b", "Cápsula mole"),
    (r"\b(cap|caps|capsula|capsulas|capsule)\.?\s*(dura|gel dura)?\b", "Cápsula"),
    (r"\b(sol|solucao)\.?\s*(inj|injetavel)\b|\bcaneta\b|\bser\s*preench\b", "Solução injetável"),
    (r"\b(sus|susp|suspensao)\.?\s*(inj|injetavel)\b", "Suspensão injetável"),
    (r"\b(sol|solucao)\.?\s*(or|oral)\.?\s*(gt|gts|got|gotas)\b|\bgotas\b|\bgts\b|\bgot\b", "Solução oral gotas"),
    (r"\b(sol|solucao)\.?\s*(or|oral)\b|\bxarope\b|\bxpe\b", "Solução oral"),
    (r"\b(sus|susp|suspensao)\.?\s*(or|oral)?\b", "Suspensão oral"),
    (r"\b(crem|creme|cream)\b", "Creme"),
    (r"\b(pom|pomada)\b", "Pomada"),
    (r"\b(gel)\.?\s*(vag|vaginal)\b", "Gel vaginal"),
    (r"\bgel\b", "Gel"),
    (r"\b(esp|espuma|foam)\b", "Espuma"),
    (r"\b(ovulo|ovulos)\b", "Óvulo"),
    (r"\b(adesivo|transdermico|patch)\b", "Adesivo transdérmico"),
    (r"\b(spray|aer|aerossol)\b", "Spray"),
    (r"\b(po|po para)\b", "Pó"),
]
ROUTE_BY_FORM = {"Solução injetável": "Injetável", "Suspensão injetável": "Injetável", "Creme": "Tópica", "Pomada": "Tópica", "Gel": "Tópica",
                 "Espuma": "Tópica", "Gel vaginal": "Vaginal", "Óvulo": "Vaginal", "Adesivo transdérmico": "Transdérmica"}


def form_canonical(raw: str | None) -> str | None:
    t = norm(raw)
    if not t:
        return None
    for pattern, canon in FORM_RULES:
        if re.search(pattern, t):
            return canon
    return None


# ---------------------------------------------------------------- concentração e embalagem

MASS_TO_MG = {"mg": 1.0, "g": 1000.0, "mcg": 0.001, "ug": 0.001, "µg": 0.001}


def parse_strength(raw: str | None) -> tuple[str | None, float | None, str | None]:
    """Retorna (texto padronizado, valor em mg quando aplicável, unidade). Combinações não viram número único."""
    t = (raw or "").lower().replace(",", ".").replace("µg", "mcg")
    t = re.split(r"\s(?:ct|bg|fr|bl|cx|env|car|x)\s", f" {t} ", maxsplit=1)[0]   # ignora a parte da embalagem
    found = re.findall(r"(\d+(?:\.\d+)?)\s*(mg|mcg|ug|g|ui|%)(?:\s*/\s*(ml|g|dose|h))?", t)
    if not found:
        return None, None, None
    texts = []
    for val, unit, per in found:
        v = float(val)
        texts.append(f"{v:g}".replace(".", ",") + f" {unit}{'/' + per if per else ''}")
    text = " + ".join(texts)
    if len(found) == 1:
        val, unit, per = found[0]
        if unit in MASS_TO_MG and not per:
            return text, float(val) * MASS_TO_MG[unit], "mg"
        return text, None, f"{unit}{'/' + per if per else ''}"
    return text, None, None


def parse_pack(raw: str | None) -> int | None:
    t = (raw or "").lower()
    m = re.findall(r"\bx\s*(\d{1,4})\b", t)
    if m:
        n = int(m[-1])
        return n if 0 < n < 10000 else None
    m = re.search(r"\b(\d{1,4})\s*(comprimidos|capsulas|cps|cpr|un|unidades)\b", norm(raw))
    return int(m.group(1)) if m else None


# ---------------------------------------------------------------- correspondência com o dicionário

def _ratio(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, a, b).ratio()


def _candidates(key: str, pool: dict[str, tuple[int, str]], limit: int = 3) -> list[dict]:
    scored = []
    for k, (i, label) in pool.items():
        r = _ratio(key, k)
        if r >= SUGGEST_MIN:
            scored.append({"id": i, "label": label, "score": round(r * 100)})
    scored.sort(key=lambda c: -c["score"])
    return scored[:limit]


class Matcher:
    """Carrega o dicionário uma vez por lote para comparar milhares de linhas sem consultar o banco a cada uma."""

    def __init__(self, db: Session):
        self.db = db
        self.subs = {s.name_norm: (s.id, s.name) for s in db.query(Substance.id, Substance.name, Substance.name_norm)}
        self.comps = {c.name_norm: (c.id, c.name) for c in db.query(Company.id, Company.name, Company.name_norm)}
        self.alias: dict[tuple[str, str], Alias] = {(a.entity, a.raw_norm): a for a in db.query(Alias).all()}

    def match(self, entity: str, raw: str | None) -> dict:
        """status: vazio | existente | novo | sugerido | rejeitado_sem_destino"""
        if not raw or not str(raw).strip():
            return {"status": "vazio"}
        key = substance_key(raw) if entity == "substancia" else company_key(raw)
        pool = self.subs if entity == "substancia" else self.comps
        if key in pool:
            i, label = pool[key]
            return {"status": "existente", "id": i, "label": label, "key": key}
        a = self.alias.get((entity, key))
        if a and a.status == "aprovado" and a.target_id:
            label = next((lb for (i, lb) in pool.values() if i == a.target_id), a.target_value)
            return {"status": "existente", "id": a.target_id, "label": label, "key": key, "via_alias": True}
        if a and a.status == "rejeitado":
            # a equipe já disse que não é nenhum dos candidatos: cria registro novo
            return {"status": "novo", "key": key, "label": substance_label(raw) if entity == "substancia" else str(raw).strip()}
        cands = _candidates(key, pool)
        if entity == "substancia":
            base = strip_salts(key)
            if base and base != key and base in pool and all(c["id"] != pool[base][0] for c in cands):
                # mesmo princípio ativo em outra forma de sal: sugere, mas a equipe decide (pode importar para o registro)
                cands = [{"id": pool[base][0], "label": pool[base][1], "score": 95, "motivo": "mesmo ativo, outro sal"}] + cands
        if cands:
            return {"status": "sugerido", "key": key, "candidates": cands, "raw": str(raw).strip()[:300]}
        return {"status": "novo", "key": key, "label": substance_label(raw) if entity == "substancia" else str(raw).strip()[:200]}

    def register_suggestion(self, entity: str, raw: str, key: str, candidates: list[dict], user_id: int | None) -> Alias:
        a = self.alias.get((entity, key))
        if a:
            a.occurrences = (a.occurrences or 0) + 1
            if a.status == "sugerido":
                a.candidates = candidates
            return a
        a = Alias(entity=entity, raw=raw[:300], raw_norm=key, status="sugerido", score=candidates[0]["score"] if candidates else 0,
                  candidates=candidates, created_by=user_id)
        self.db.add(a)
        self.alias[(entity, key)] = a
        return a

    def ensure(self, entity: str, key: str, label: str, source_id: int | None) -> int:
        """Cria substância ou empresa nova (usado na aplicação do lote aprovado)."""
        pool = self.subs if entity == "substancia" else self.comps
        if key in pool:
            return pool[key][0]
        if entity == "substancia":
            obj = Substance(name=label[:300], name_norm=key[:300], source_id=source_id)
        else:
            obj = Company(name=label[:200], name_norm=key[:200], source_id=source_id)
        self.db.add(obj)
        self.db.flush()
        pool[key] = (obj.id, obj.name)
        return obj.id
