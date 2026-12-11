"""Pipeline de importação da Central de Dados.

1. Leitura (Excel/CSV), detecção do cabeçalho e mapeamento de colunas por sinônimos.
2. Normalização e correspondência com o dicionário (substâncias, empresas, formas).
3. Staging: as linhas ficam no lote com problemas e correspondências, sem tocar nas tabelas finais.
4. Aplicação: só depois da aprovação de um administrador. Linhas ambíguas exigem decisão no Dicionário.

Entidades suportadas:
- produtos : catálogo de produtos registrados (concorrentes ou Libbs)
- precos   : apresentações e preços (formato da lista CMED ou planilha própria)
- mercado  : unidades e valor por período (ex.: extração autorizada de base licenciada)
"""
import csv
import io
import re
from datetime import date, datetime, timezone

from openpyxl import load_workbook
from sqlalchemy.orm import Session

from ..intel_models import (ImportBatch, MarketObservation, MarketProduct, Presentation, PriceObservation, WatchItem)
from ..models import Specialty
from ..textnorm import clean_text, norm
from .normalize import Matcher, form_canonical, parse_pack, parse_strength

MAX_ROWS = 25000
ENTITIES = ("produtos", "precos", "mercado")

COMMON = {
    "substance": ["substancia", "principio ativo", "principios ativos", "molecula", "farmaco", "dci", "dcb"],
    "company": ["laboratorio", "empresa", "empresa detentora do registro", "detentor do registro", "fabricante", "titular"],
    "cnpj": ["cnpj"],
    "brand": ["produto", "nome do produto", "nome comercial", "marca", "medicamento"],
    "registration": ["registro", "numero do registro", "numero registro", "registro anvisa", "registro ms"],
    "therapeutic_class": ["classe terapeutica", "classe"],
    "category": ["tipo de produto", "tipo de produto status do produto", "categoria", "categoria regulatoria", "tipo"],
    "specialty": ["especialidade", "area"],
}
SYN = {
    "produtos": {**COMMON,
                 "status": ["situacao", "situacao do registro", "status do registro", "status"],
                 "registration_date": ["data do registro", "data de registro", "data publicacao", "data de publicacao"],
                 "expiry_date": ["vencimento", "data de vencimento", "vencimento do registro", "validade do registro"],
                 "indication": ["indicacao", "indicacoes"]},
    "precos": {**COMMON,
               "presentation": ["apresentacao", "descricao da apresentacao", "apresentacoes"],
               "ggrem": ["codigo ggrem", "ggrem"],
               "ean": ["ean", "ean 1", "codigo de barras", "ean1"]},
    "mercado": {**COMMON,
                "period": ["periodo", "mes", "mes ano", "competencia", "data"],
                "units": ["unidades", "unidades vendidas", "volume", "caixas"],
                "revenue": ["valor", "faturamento", "receita", "vendas r", "valor r"],
                "channel": ["canal"]},
}
PRICE_COL = re.compile(r"^(pf|pmc|pmvg)\b\s*(sem impostos|\d{1,2}(?:[.,]\d+)?\s*%)?")
CATEGORY_MAP = {"referencia": "Referência", "generico": "Genérico", "similar": "Similar", "novo": "Novo", "biologico": "Biológico",
                "especifico": "Específico", "fitoterapico": "Fitoterápico", "radiofarmaco": "Outro", "dinamizado": "Outro"}
STATUS_MAP = {"valido": "Válido", "ativo": "Válido", "vigente": "Válido", "vencido": "Vencido", "cancelado": "Cancelado",
              "caduco": "Caduco", "caduco cancelado": "Cancelado", "em analise": "Em análise", "indeferido": "Indeferido"}
SPECIALTY_ALIASES = {"cardio": "CARDIO", "cardiologia": "CARDIO", "cardiometabolico": "CARDIO", "snc": "SNC",
                     "dermato": "DERMATO", "dermatologia": "DERMATO", "gob": "GOB", "gineco": "GOB", "gineco gob": "GOB", "ginecologia": "GOB"}


def canon_header(v) -> str:
    t = norm(str(v or "")).replace("(", " ").replace(")", " ").replace("/", " ").replace(":", " ")
    return " ".join(t.split())


# ---------------------------------------------------------------- leitura

def read_table(data: bytes, ext: str) -> list[list]:
    if ext in (".xlsx", ".xlsm"):
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            ws = max(wb.worksheets, key=lambda w: (w.max_row or 0))
            rows = []
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i > MAX_ROWS + 80:
                    break
                rows.append(list(r[:80]))
            return rows
        finally:
            wb.close()
    text = None
    for enc in ("utf-8-sig", "latin-1"):
        try:
            text = data.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    sample = (text or "")[:5000]
    delim = ";" if sample.count(";") >= sample.count(",") else ","
    return [r for i, r in enumerate(csv.reader(io.StringIO(text or ""), delimiter=delim)) if i <= MAX_ROWS + 80]


def detect_header(rows: list[list], entity: str) -> tuple[int, dict[int, str], dict[int, tuple[str, str]]]:
    """Procura nas 80 primeiras linhas a que tem mais colunas reconhecidas (a lista CMED tem preâmbulo)."""
    syn = {canon_header(s): f for f, ss in SYN[entity].items() for s in ss}
    best = (-1, {}, {})
    for i, row in enumerate(rows[:80]):
        mapping, prices = {}, {}
        for ci, cell in enumerate(row):
            h = canon_header(cell)
            if not h:
                continue
            if entity == "precos":
                m = PRICE_COL.match(h)
                if m:
                    kind = m.group(1).upper()
                    rate = (m.group(2) or "").replace(" ", "").replace(",", ".")
                    rate = "s/imp" if rate.startswith("sem") else rate
                    prices[ci] = (kind, rate)
                    continue
            f = syn.get(h) or next((fv for k, fv in syn.items() if len(k) >= 6 and h.startswith(k)), None)
            if f and f not in mapping.values():
                mapping[ci] = f
        score = len(mapping) + (2 if prices else 0)
        if score > best[0] and len(mapping) >= 2:
            best = (score, mapping, prices, i)
    if best[0] < 0:
        return -1, {}, {}
    return best[3], best[1], best[2]


def _date(v) -> date | None:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    s = str(v or "").strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d/%m/%y", "%m/%Y", "%Y-%m", "%d-%m-%Y"):
        try:
            d = datetime.strptime(s[:10], fmt).date()
            return d.replace(day=1) if fmt in ("%m/%Y", "%Y-%m") else d
        except ValueError:
            continue
    return None


def _num(v) -> float | None:
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace("R$", "").replace(" ", "").replace("*", "")
    if not s or s in ("-", "--"):
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def _txt(v, n=300) -> str | None:
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return clean_text(v, n)


# ---------------------------------------------------------------- staging

def build_batch(db: Session, *, entity: str, rows: list[list], filename: str, sha: str, source_id: int | None,
                observed_on: date | None, only_watchlist: bool, user_id: int | None) -> ImportBatch:
    hi, mapping, prices = detect_header(rows, entity)
    if hi < 0:
        raise ValueError("Não encontrei um cabeçalho reconhecível. Confira se o tipo de dado escolhido corresponde à planilha.")
    if entity == "precos" and not prices:
        raise ValueError("Não encontrei colunas de preço (PF, PMC ou PMVG).")
    if entity == "precos" and not observed_on:
        raise ValueError("Informe a data da lista de preços.")
    watch = {(w.kind, w.value_norm) for w in db.query(WatchItem)} if only_watchlist else set()
    if only_watchlist and not watch:
        raise ValueError("A lista monitorada está vazia. Cadastre substâncias ou empresas em Monitoramento ou desmarque a opção.")

    m = Matcher(db)
    sp_by_code = {s.code: s.id for s in db.query(Specialty)}
    staged, errors, ambiguous, valid, filtered = [], 0, 0, 0, 0
    for n, row in enumerate(rows[hi + 1:], start=hi + 2):
        if len(staged) >= MAX_ROWS:
            break
        rec = {f: row[ci] if ci < len(row) else None for ci, f in mapping.items()}
        if not any(v not in (None, "") for v in rec.values()):
            continue
        issues, data = [], {}
        sub = m.match("substancia", _txt(rec.get("substance")))
        comp = m.match("empresa", _txt(rec.get("company"), 200))
        if watch:
            skeys = set(sub.get("key", "").split(" + ")) | {sub.get("key", "")}
            if not ({("substancia", k) for k in skeys} & watch or ("empresa", comp.get("key", "")) in watch):
                filtered += 1
                continue
        data["brand"] = _txt(rec.get("brand"), 200)
        data["registration"] = re.sub(r"\D", "", str(rec.get("registration") or ""))[:20] or None
        data["therapeutic_class"] = _txt(rec.get("therapeutic_class"), 200)
        cat = norm(str(rec.get("category") or ""))
        data["category"] = next((v for k, v in CATEGORY_MAP.items() if k in cat), None) if cat else None
        sp = SPECIALTY_ALIASES.get(norm(str(rec.get("specialty") or "")))
        data["specialty_id"] = sp_by_code.get(sp) if sp else None
        data["cnpj"] = re.sub(r"\D", "", str(rec.get("cnpj") or ""))[:14] or None

        if entity == "produtos":
            st = norm(str(rec.get("status") or ""))
            data["status"] = next((v for k, v in STATUS_MAP.items() if st.startswith(k)), "Desconhecido" if not st else None)
            if data["status"] is None:
                issues.append({"nivel": "aviso", "msg": f"Situação '{rec.get('status')}' não reconhecida; ficará como Desconhecido."})
                data["status"] = "Desconhecido"
            data["registration_date"] = _date(rec.get("registration_date"))
            data["expiry_date"] = _date(rec.get("expiry_date"))
            data["indication"] = _txt(rec.get("indication"), 2000)
            if data["expiry_date"] and data["expiry_date"] < date.today() and data["status"] == "Válido":
                issues.append({"nivel": "aviso", "msg": "Registro marcado como válido, mas com vencimento no passado."})
        elif entity == "precos":
            desc = _txt(rec.get("presentation"), 300)
            if not desc:
                issues.append({"nivel": "erro", "msg": "Apresentação vazia."})
            data["presentation"] = desc
            data["form"] = form_canonical(desc)
            data["strength_text"], data["strength_mg"], data["strength_unit"] = parse_strength(desc)
            data["pack_size"] = parse_pack(desc)
            data["ggrem"] = re.sub(r"\D", "", str(rec.get("ggrem") or ""))[:20] or None
            data["ean"] = re.sub(r"\D", "", str(rec.get("ean") or ""))[:20] or None
            pv = []
            for ci, (kind, rate) in prices.items():
                val = _num(row[ci] if ci < len(row) else None)
                if val is not None and val > 0:
                    pv.append({"tipo": kind, "aliquota": rate, "valor": round(val, 4)})
            if not pv:
                issues.append({"nivel": "erro", "msg": "Nenhum preço válido na linha."})
            pf = {p["aliquota"]: p["valor"] for p in pv if p["tipo"] == "PF"}
            for p in pv:
                if p["tipo"] == "PMC" and p["aliquota"] in pf and p["valor"] < pf[p["aliquota"]]:
                    issues.append({"nivel": "aviso", "msg": f"PMC {p['aliquota']} menor que o PF na mesma alíquota."})
            data["prices"] = pv
            if not data["form"]:
                issues.append({"nivel": "aviso", "msg": "Forma farmacêutica não identificada."})
        else:
            data["period"] = _date(rec.get("period"))
            data["units"] = _num(rec.get("units"))
            data["revenue"] = _num(rec.get("revenue"))
            data["channel"] = (_txt(rec.get("channel"), 20) or "Varejo").capitalize()
            if not data["period"]:
                issues.append({"nivel": "erro", "msg": "Período inválido (use mm/aaaa)."})
            if data["units"] is None and data["revenue"] is None:
                issues.append({"nivel": "erro", "msg": "Sem unidades nem valor."})
            if not data["brand"]:
                issues.append({"nivel": "erro", "msg": "Produto vazio: dados de mercado precisam do nome do produto."})

        if sub["status"] == "vazio" and entity != "mercado":
            issues.append({"nivel": "erro", "msg": "Substância (princípio ativo) vazia."})
        if comp["status"] == "vazio":
            issues.append({"nivel": "erro" if entity != "mercado" else "aviso", "msg": "Empresa vazia."})
        if not data.get("brand") and entity == "produtos":
            issues.append({"nivel": "erro", "msg": "Nome do produto vazio."})
        for ent, res, raw in (("substancia", sub, rec.get("substance")), ("empresa", comp, rec.get("company"))):
            if res["status"] == "sugerido":
                a = m.register_suggestion(ent, str(raw), res["key"], res["candidates"], user_id)
                db.flush()
                res["alias_id"] = a.id
                issues.append({"nivel": "ambiguo", "msg": f"{ent.capitalize()} '{raw}' parecida com {', '.join(c['label'] for c in res['candidates'])}. Valide no Dicionário."})
        level = "erro" if any(i["nivel"] == "erro" for i in issues) else "ambiguo" if any(i["nivel"] == "ambiguo" for i in issues) else "ok"
        errors += level == "erro"
        ambiguous += level == "ambiguo"
        valid += level == "ok"
        staged.append({"n": n, "nivel": level, "dados": _jsonable(data), "substancia": sub, "empresa": comp, "problemas": issues,
                       "bruto": {f: _jsonable(v) for f, v in rec.items()}})

    batch = ImportBatch(source_id=source_id, entity=entity, filename=filename[:255], sha256=sha, observed_on=observed_on,
                        options={"only_watchlist": only_watchlist, "filtered_out": filtered},
                        rows_total=len(staged), rows_valid=valid, rows_error=errors, rows_ambiguous=ambiguous, staged=staged,
                        columns={"campos": sorted(set(mapping.values())), "precos": [f"{k} {r}".strip() for k, r in prices.values()],
                                 "linha_cabecalho": hi + 1},
                        created_by=user_id)
    db.add(batch)
    db.flush()
    return batch


def _jsonable(v):
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    if isinstance(v, dict):
        return {k: _jsonable(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_jsonable(x) for x in v]
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e15:
        return v
    return v


def rematch(db: Session, batch: ImportBatch) -> None:
    """Refaz as correspondências depois que a equipe validou sugestões no Dicionário."""
    m = Matcher(db)
    staged, valid, amb, err = [], 0, 0, 0
    for r in batch.staged:
        r = dict(r)
        probs = [p for p in r["problemas"] if p["nivel"] != "ambiguo"]
        for ent in ("substancia", "empresa"):
            raw = (r.get("bruto") or {}).get("substance" if ent == "substancia" else "company")
            res = m.match(ent, _txt(raw, 300))
            if res["status"] == "sugerido":
                a = m.register_suggestion(ent, str(raw), res["key"], res["candidates"], None)
                db.flush()
                res["alias_id"] = a.id
                probs.append({"nivel": "ambiguo", "msg": f"{ent.capitalize()} '{raw}' ainda aguarda validação no Dicionário."})
            r[ent] = res
        r["problemas"] = probs
        r["nivel"] = "erro" if any(p["nivel"] == "erro" for p in probs) else "ambiguo" if any(p["nivel"] == "ambiguo" for p in probs) else "ok"
        valid += r["nivel"] == "ok"
        amb += r["nivel"] == "ambiguo"
        err += r["nivel"] == "erro"
        staged.append(r)
    batch.staged = staged
    batch.rows_valid, batch.rows_ambiguous, batch.rows_error = valid, amb, err


# ---------------------------------------------------------------- aplicação (após aprovação)

def _pdate(s):
    return date.fromisoformat(s) if isinstance(s, str) and s else None


def apply_batch(db: Session, batch: ImportBatch, user_id: int, skip_ambiguous: bool) -> dict:
    if batch.rows_ambiguous and not skip_ambiguous:
        raise ValueError(f"{batch.rows_ambiguous} linha(s) têm correspondência ambígua. Valide no Dicionário e reprocesse, ou aprove ignorando essas linhas.")
    m = Matcher(db)
    now = datetime.now(timezone.utc)
    collected = batch.observed_on or now.date()
    created = updated = skipped = 0
    touched: set[int] = set()
    prod_cache: dict[str, MarketProduct] = {}
    existing_prices = set()
    if batch.entity == "precos":
        existing_prices = {(p.presentation_id, p.price_type, p.tax_rate, p.observed_on) for p in db.query(
            PriceObservation.presentation_id, PriceObservation.price_type, PriceObservation.tax_rate, PriceObservation.observed_on
        ).filter(PriceObservation.observed_on == batch.observed_on, PriceObservation.source_id == batch.source_id)}

    def resolve(ent, res):
        if res.get("status") == "existente":
            return res["id"]
        if res.get("status") == "novo":
            return m.ensure(ent, res["key"], res["label"], batch.source_id)
        return None

    def find_product(d, sub_id, comp_id) -> MarketProduct:
        key = f"{d.get('registration') or ''}|{norm(d.get('brand'))}|{comp_id or ''}"
        if key in prod_cache:
            return prod_cache[key]
        q = db.query(MarketProduct)
        p = None
        if d.get("registration"):
            p = q.filter(MarketProduct.registration_number == d["registration"]).first()
        if not p and d.get("brand"):
            p = q.filter(MarketProduct.dedupe_key == f"{norm(d['brand'])}|{comp_id or ''}|{sub_id or ''}").first()
        prod_cache[key] = p
        return p

    for r in batch.staged:
        if r["nivel"] in ("erro", "ambiguo"):
            skipped += 1
            continue
        d = r["dados"]
        sub_id = resolve("substancia", r["substancia"])
        comp_id = resolve("empresa", r["empresa"])
        if batch.entity in ("produtos", "precos"):
            p = find_product(d, sub_id, comp_id)
            is_new = p is None
            if is_new:
                p = MarketProduct(brand_name=(d.get("brand") or r["substancia"].get("label") or "Sem nome")[:200], created_by=user_id)
                db.add(p)
                created += 1
            changed = is_new
            fields = {"substance_id": sub_id, "company_id": comp_id, "registration_number": d.get("registration"),
                      "therapeutic_class": d.get("therapeutic_class"), "category": d.get("category"), "specialty_id": d.get("specialty_id")}
            if batch.entity == "produtos":
                fields.update({"registration_status": d.get("status"), "registration_date": _pdate(d.get("registration_date")),
                               "expiry_date": _pdate(d.get("expiry_date")), "indication": d.get("indication")})
            for k, v in fields.items():
                if v not in (None, "") and getattr(p, k) != v:
                    setattr(p, k, v)
                    changed = True
            if changed:
                p.source_id, p.batch_id, p.collected_at = batch.source_id, batch.id, collected
                p.validation_status, p.validated_by, p.validated_at, p.updated_at = "validado", user_id, now, now
                p.dedupe_key = f"{norm(p.brand_name)}|{p.company_id or ''}|{p.substance_id or ''}"
            db.flush()
            if changed and not is_new and p.id not in touched:
                p.version = (p.version or 1) + 1
                updated += 1
            touched.add(p.id)
            prod_cache[f"{d.get('registration') or ''}|{norm(d.get('brand'))}|{comp_id or ''}"] = p
            if batch.entity == "precos":
                pres_key = d.get("ggrem") or d.get("ean") or norm(d.get("presentation"))
                pres = next((x for x in p.presentations if x.dedupe_key == pres_key), None)
                if pres is None:
                    pres = Presentation(product_id=p.id, description=d["presentation"], dedupe_key=pres_key, created_by=user_id)
                    db.add(pres)
                    p.presentations.append(pres)
                pres.pharmaceutical_form, pres.strength_text = d.get("form"), d.get("strength_text")
                pres.strength_mg, pres.strength_unit, pres.pack_size = d.get("strength_mg"), d.get("strength_unit"), d.get("pack_size")
                pres.ggrem, pres.ean = d.get("ggrem"), d.get("ean")
                pres.source_id, pres.batch_id, pres.collected_at = batch.source_id, batch.id, collected
                pres.validation_status, pres.validated_by, pres.validated_at, pres.updated_at = "validado", user_id, now, now
                db.flush()
                for pv in d.get("prices", []):
                    pv["aliquota"] = "s/imp" if pv["aliquota"].startswith("sem") else pv["aliquota"][:10]
                    k = (pres.id, pv["tipo"], pv["aliquota"], batch.observed_on)
                    if k in existing_prices:
                        continue
                    existing_prices.add(k)
                    db.add(PriceObservation(presentation_id=pres.id, price_type=pv["tipo"], tax_rate=pv["aliquota"], value=pv["valor"],
                                            observed_on=batch.observed_on, source_id=batch.source_id, batch_id=batch.id,
                                            validation_status="validado", created_by=user_id))
        else:
            p = db.query(MarketProduct).filter(MarketProduct.dedupe_key.like(f"{norm(d.get('brand'))}|{comp_id or ''}|%")).first() \
                or db.query(MarketProduct).filter(MarketProduct.brand_name == d.get("brand")).first()
            if not p:
                skipped += 1
                continue
            period = _pdate(d.get("period"))
            obs = db.query(MarketObservation).filter_by(product_id=p.id, period=period, channel=d.get("channel"), source_id=batch.source_id).first()
            if obs:
                obs.units, obs.revenue, obs.batch_id = d.get("units"), d.get("revenue"), batch.id
                updated += 1
            else:
                db.add(MarketObservation(product_id=p.id, period=period, channel=d.get("channel"), units=d.get("units"),
                                         revenue=d.get("revenue"), source_id=batch.source_id, batch_id=batch.id))
                created += 1
    batch.status, batch.decided_by, batch.decided_at = "aplicado", user_id, now
    batch.rows_created, batch.rows_updated = created, updated
    return {"created": created, "updated": updated, "skipped": skipped}
