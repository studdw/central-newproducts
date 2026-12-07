"""Importacao de planilhas existentes da area para o Hub.

Detecta automaticamente a linha de cabecalho de cada aba e mapeia colunas por sinonimos,
o que cobre o modelo do Hub, Mapeamento de Oportunidades (SNC), Projetos GOB (Plano de Novos)
e o Compilado de Mapeamento de Longo Prazo.
"""
import io
import re
from datetime import date, datetime

from openpyxl import load_workbook

from ..constants import ASSET_FIELDS, INTEREST, PHASES, PRIORITIES, ROUTES
from ..textnorm import clean_text, norm

SYNONYMS: dict[str, list[str]] = {
    "name": ["nome do projeto", "projeto", "nome"],
    "molecule": ["molecula", "molecula s", "principio ativo", "ativo"],
    "brand_reference": ["marca referencia", "marca", "medicamento referencia nome comercial", "medicamento referencia", "produto referencia", "produto"],
    "territory": ["territorio patologia", "territorio", "patologia", "tema do mapeamento", "tema"],
    "indication": ["indicacao", "indicacoes"],
    "company": ["empresa", "laboratorio", "companhia"],
    "country": ["pais"],
    "clinical_phase": ["fase clinica", "fase atual", "status"],
    "libbs_phase": ["fase libbs", "pipeline libbs fase", "fase pipeline libbs"],
    "priority": ["prioridade"],
    "route": ["rota"],
    "business_model": ["modelo de negocio"],
    "pharmaceutical_form": ["forma farmaceutica"],
    "administration_route": ["via de administracao", "via"],
    "mechanism": ["mecanismo de acao", "mecanismo"],
    "innovation_type": ["tipo de inovacao", "grau de inovacao", "inovacao"],
    "patent": ["patente"],
    "idea_origin": ["origem da ideia", "origem"],
    "interest": ["temos interesse", "temos interesse sim nao", "interesse"],
    "interest_reason": ["motivo"],
    "owner": ["responsavel", "dono", "area a contatar para acompanhamento dn inovacao radical desenvolvimento interno"],
    "expected_launch": ["lancamento previsto", "previsao de lancamento"],
    "next_review": ["proxima revisao", "data proxima consulta"],
    "status_note": ["status atual", "observacao", "comentarios", "comentario"],
    "next_action": ["proxima acao", "acao"],
    "notes": ["observacoes", "notas", "ja foi avaliado em viabilidade pre viabilidade"],
    "_specialty": ["especialidade", "area"],
}


def canon(text) -> str:
    n = norm(str(text or ""))
    for ch in "?()/-.:":
        n = n.replace(ch, " ")
    return " ".join(n.split())


_LOOKUP = {}
for field, syns in SYNONYMS.items():
    for s in syns:
        _LOOKUP[canon(s)] = field
for field, label in ASSET_FIELDS.items():
    _LOOKUP.setdefault(canon(label), field)

SPECIALTY_ALIASES = {
    "cardio": "CARDIO", "cardiologia": "CARDIO", "cardiometabolico": "CARDIO",
    "snc": "SNC", "sistema nervoso central": "SNC",
    "dermato": "DERMATO", "dermatologia": "DERMATO", "derma": "DERMATO",
    "gob": "GOB", "gineco": "GOB", "gineco gob": "GOB", "ginecologia": "GOB", "gineco/gob": "GOB",
}
GENERIC_SHEETS = {"planilha1", "sheet1", "plano de novos", "wish list", "wish list snc", "ativos", "base", "dados", "capa"}


def map_header(cell) -> str | None:
    n = canon(cell)
    if not n:
        return None
    if n in _LOOKUP:
        return _LOOKUP[n]
    for key, field in _LOOKUP.items():
        if len(key) >= 6 and n.startswith(key):
            return field
    return None


def _cell_str(v, max_len=4000):
    if v is None:
        return None
    if isinstance(v, (datetime, date)):
        return v.strftime("%d/%m/%Y")
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return clean_text(v, max_len)


def _to_date(v):
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if isinstance(v, str):
        for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%m/%d/%Y"):
            try:
                return datetime.strptime(v.strip(), fmt).date()
            except ValueError:
                pass
    return None


def _match_choice(v: str | None, choices: list[str]) -> str | None:
    if not v:
        return None
    nv = norm(v)
    for c in choices:
        if norm(c) == nv:
            return c
    for c in choices:
        if norm(c) in nv or (len(nv) >= 4 and nv in norm(c)):
            return c
    return None


def parse_workbook(data: bytes, default_specialty: str | None) -> dict:
    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    rows_out, sheets_info, warnings = [], [], []
    try:
        for ws in wb.worksheets[:60]:
            rows = ws.iter_rows(values_only=True)
            header_idx, mapping = None, {}
            for i, row in enumerate(rows):
                if i >= 25:
                    break
                m = {}
                for ci, cell in enumerate(row[:80]):
                    f = map_header(cell)
                    if f and f not in m.values():
                        m[ci] = f
                if len(m) >= 3 and ("molecule" in m.values() or "name" in m.values()):
                    header_idx, mapping = i, m
                    break
            if header_idx is None:
                continue
            sheet_norm = norm(ws.title)
            territory_from_sheet = None if sheet_norm in GENERIC_SHEETS else ws.title.strip()[:150]
            count = 0
            for row in rows:
                if count >= 5000:
                    warnings.append(f"Aba {ws.title}: limite de 5000 linhas atingido.")
                    break
                rec = {}
                for ci, f in mapping.items():
                    if ci < len(row):
                        rec[f] = row[ci]
                if not any(v not in (None, "") for v in rec.values()):
                    continue
                item = build_item(rec, default_specialty, territory_from_sheet)
                if item is None:
                    continue
                item["_sheet"] = ws.title[:60]
                rows_out.append(item)
                count += 1
            sheets_info.append({"sheet": ws.title, "rows": count,
                                "columns": {ASSET_FIELDS.get(f, "Especialidade"): f for f in mapping.values()}})
    finally:
        wb.close()
    return {"rows": rows_out, "sheets": sheets_info, "warnings": warnings}


def build_item(rec: dict, default_specialty: str | None, territory_from_sheet: str | None) -> dict | None:
    item: dict = {}
    for f, v in rec.items():
        if f == "next_review":
            item[f] = _to_date(v)
        else:
            item[f] = _cell_str(v)
    mol = item.get("molecule")
    if not mol and not item.get("name"):
        return None
    if not item.get("name"):
        item["name"] = (mol or "")[:200]
    sp_raw = item.pop("_specialty", None)
    sp = SPECIALTY_ALIASES.get(norm(sp_raw or "")) or default_specialty
    if not sp:
        return {"_error": "Especialidade não identificada", **{k: v for k, v in item.items() if isinstance(v, str)}}
    item["_specialty"] = sp
    if not item.get("territory") and territory_from_sheet:
        item["territory"] = territory_from_sheet
    item["libbs_phase"] = _match_choice(item.get("libbs_phase"), PHASES) or ("Mapeamento" if item.get("libbs_phase") else "Wish list")
    item["priority"] = _match_choice(item.get("priority"), PRIORITIES)
    item["route"] = _match_choice(item.get("route"), ROUTES)
    i = item.get("interest")
    if i:
        ni = norm(i)
        item["interest"] = "Sim" if ni.startswith("sim") else "Não" if ni.startswith(("nao", "não")) else "Avaliar"
        if item["interest"] not in INTEREST:
            item["interest"] = None
    limits = {"name": 200, "molecule": 300, "brand_reference": 200, "territory": 150, "company": 200,
              "country": 100, "clinical_phase": 60, "business_model": 120, "pharmaceutical_form": 120,
              "administration_route": 120, "innovation_type": 120, "patent": 300, "idea_origin": 200,
              "owner": 120, "expected_launch": 40}
    for k, n in limits.items():
        if isinstance(item.get(k), str):
            item[k] = item[k][:n]
    return item


# ---------- inteligencia competitiva (modelo Analise Competitiva) ----------
EVENT_COLS = {
    "produto": "product", "categoria": "category", "laboratorio": "company",
    "motivos que sugerem ser o laboratorio": "reason", "concentracoes": "strengths",
    "entrada na fila da anvisa": "Fila Anvisa", "data do protocolo": "Protocolo",
    "data do deferimento do registro": "Deferimento", "fila cmed": "Fila CMED",
    "data da 1a importacao ifa ou produto acabado": "Importação",
    "data de inicio da bqv aprovacao do comite de etica": "BQV",
    "previsao de lancamento minimo": "Lançamento",
}


def parse_competitive(data: bytes) -> list[dict]:
    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    events = []
    try:
        for ws in wb.worksheets[:30]:
            rows = ws.iter_rows(values_only=True)
            header, mapping = None, {}
            for i, row in enumerate(rows):
                if i > 15:
                    break
                m = {}
                for ci, c in enumerate(row[:60]):
                    k = norm(str(c or "")).replace("(", "").replace(")", "").replace("ª", "a")
                    k = " ".join(k.split())
                    if k in EVENT_COLS and EVENT_COLS[k] not in m.values():
                        m[ci] = EVENT_COLS[k]
                if "company" in m.values() and len(m) >= 4:
                    header, mapping = i, m
                    break
            if header is None:
                continue
            for n, row in enumerate(rows):
                if n > 500:
                    break
                rec = {f: row[ci] for ci, f in mapping.items() if ci < len(row)}
                company = _cell_str(rec.get("company"), 200)
                if not company:
                    continue
                desc = "; ".join(x for x in [_cell_str(rec.get("product")), _cell_str(rec.get("strengths")),
                                             _cell_str(rec.get("reason"), 1500)] if x)
                for kind in ["Fila Anvisa", "Protocolo", "Deferimento", "Fila CMED", "Importação", "BQV", "Lançamento"]:
                    v = rec.get(kind)
                    d = _to_date(v)
                    text = _cell_str(v, 300) if not d and v not in (None, "", "-") else None
                    real_kind = kind
                    if text and "indeferid" in norm(text):
                        real_kind = "Indeferimento"
                        m = re.search(r"(\d{2}/\d{2}/\d{4})", text)
                        d = _to_date(m.group(1)) if m else None
                    if d or text:
                        events.append({"kind": real_kind, "company": company.split("\n")[0][:200],
                                       "category": (_cell_str(rec.get("category"), 80) or "").replace("\n", " ") or None,
                                       "event_date": d, "description": (text + ". " if text else "") + desc[:3500],
                                       "source": f"Importado da aba {ws.title}"[:255]})
            break  # primeira aba com o modelo e suficiente
    finally:
        wb.close()
    return events
