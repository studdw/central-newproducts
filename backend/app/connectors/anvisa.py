"""Conector de dados abertos da Anvisa: medicamentos registrados.

- Fonte pública (https://dados.anvisa.gov.br/dados/DADOS_ABERTOS_MEDICAMENTOS.csv), sem scraping.
- Lê o arquivo em streaming, linha a linha, sem carregar tudo na memória.
- Guarda apenas linhas das substâncias e empresas da lista monitorada.
- Detecta registros novos e mudanças de situação e gera eventos regulatórios (sem duplicar).
"""
import csv
import io
import re
import urllib.request
from datetime import date, datetime, timezone
from urllib.parse import urlparse

from sqlalchemy.orm import Session

from ...intel_models import JobRun, MarketProduct, RegulatoryEvent, WatchItem
from ...textnorm import norm
from ..normalize import Matcher, company_key, substance_key

URL = "https://dados.anvisa.gov.br/dados/DADOS_ABERTOS_MEDICAMENTOS.csv"
ALLOWED_HOSTS = {"dados.anvisa.gov.br"}
TIMEOUT = 120
MAX_LINES = 400000
COLS = {
    "nome": ["nome_produto"], "registro": ["numero_registro_produto", "numero_registro"], "situacao": ["situacao_registro"],
    "empresa": ["empresa_detentora_registro"], "principio": ["principio_ativo"], "categoria": ["categoria_regulatoria"],
    "classe": ["classe_terapeutica"], "data_registro": ["data_finalizacao_processo"], "vencimento": ["data_vencimento_registro"],
}
REQUIRED = ("nome", "registro", "situacao", "empresa", "principio")
STATUS = {"valido": "Válido", "ativo": "Válido", "vencido": "Vencido", "cancelado": "Cancelado", "caduco": "Caduco",
          "em analise": "Em análise", "indeferido": "Indeferido"}
CATEG = {"generico": "Genérico", "similar": "Similar", "novo": "Novo", "biologico": "Biológico", "especifico": "Específico",
         "fitoterapico": "Fitoterápico"}


def _open_stream(url: str):
    host = urlparse(url).hostname or ""
    if urlparse(url).scheme != "https" or host not in ALLOWED_HOSTS:
        raise ValueError("URL não permitida para este conector.")
    req = urllib.request.Request(url, headers={"User-Agent": "NewProductsHub/1.0 (uso interno; dados abertos)"})
    resp = urllib.request.urlopen(req, timeout=TIMEOUT)  # noqa: S310 (URL fixa e validada acima)
    return io.TextIOWrapper(resp, encoding="latin-1", newline="")


def _d(s: str | None) -> date | None:
    s = (s or "").strip()
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d/%m/%Y %H:%M:%S"):
        try:
            return datetime.strptime(s[:19] if " " in s else s[:10], fmt).date()
        except ValueError:
            continue
    return None


def run(db: Session, run: JobRun, source_id: int, stream=None) -> None:
    watch_sub = {w.value_norm for w in db.query(WatchItem).filter(WatchItem.kind == "substancia")}
    watch_comp = {w.value_norm for w in db.query(WatchItem).filter(WatchItem.kind == "empresa")}
    if not watch_sub and not watch_comp:
        run.status, run.message = "erro", "Lista monitorada vazia. Cadastre substâncias ou empresas em Monitoramento > Lista monitorada."
        return
    f = stream or _open_stream(URL)
    reader = csv.reader(f, delimiter=";")
    header = [norm(h).replace(" ", "_") for h in next(reader, [])]
    idx = {}
    for k, names in COLS.items():
        for n in names:
            if n in header:
                idx[k] = header.index(n)
                break
    missing = [k for k in REQUIRED if k not in idx]
    if missing:
        run.status = "erro"
        run.message = f"O layout do arquivo da Anvisa mudou. Colunas ausentes: {', '.join(missing)}. Colunas encontradas: {', '.join(header[:20])}."
        return
    m = Matcher(db)
    now = datetime.now(timezone.utc)
    by_reg = {p.registration_number: p for p in db.query(MarketProduct).filter(MarketProduct.source_id == source_id,
                                                                            MarketProduct.registration_number.isnot(None))}
    known_events = {k for (k,) in db.query(RegulatoryEvent.dedupe_key).filter(RegulatoryEvent.source_id == source_id)}
    first_run = not by_reg

    def g(row, k):
        i = idx.get(k)
        return row[i].strip() if i is not None and i < len(row) else ""

    for n, row in enumerate(reader):
        if n >= MAX_LINES:
            run.errors = (run.errors or []) + [f"Limite de {MAX_LINES} linhas atingido."]
            break
        run.processed += 1
        sub_raw, comp_raw = g(row, "principio"), g(row, "empresa")
        cnpj_m = re.match(r"^\s*(\d{11,14})\s*-\s*", comp_raw)
        comp_raw = comp_raw[cnpj_m.end():] if cnpj_m else comp_raw
        skey, ckey = substance_key(sub_raw), company_key(comp_raw)
        parts = set(skey.split(" + ")) | {skey}
        if not (parts & watch_sub or ckey in watch_comp):
            run.skipped += 1
            continue
        reg = re.sub(r"\D", "", g(row, "registro"))[:20]
        if not reg:
            continue
        st = norm(g(row, "situacao"))
        status = next((v for k, v in STATUS.items() if st.startswith(k)), "Desconhecido")
        cat = norm(g(row, "categoria"))
        categoria = next((v for k, v in CATEG.items() if k in cat), None)
        try:
            sres, cres = m.match("substancia", sub_raw), m.match("empresa", comp_raw)
            sub_id = sres.get("id") if sres["status"] == "existente" else (m.ensure("substancia", sres["key"], sres["label"], source_id) if sres["status"] == "novo" else None)
            comp_id = cres.get("id") if cres["status"] == "existente" else (m.ensure("empresa", cres["key"], cres["label"], source_id) if cres["status"] == "novo" else None)
            for ent, res, raw in (("substancia", sres, sub_raw), ("empresa", cres, comp_raw)):
                if res["status"] == "sugerido":
                    m.register_suggestion(ent, raw, res["key"], res["candidates"], None)
            p = by_reg.get(reg)
            if p is None:
                p = MarketProduct(brand_name=g(row, "nome")[:200] or sub_raw[:200], registration_number=reg, source_id=source_id,
                                  created_at=now)
                db.add(p)
                by_reg[reg] = p
                run.created += 1
                new = True
            else:
                new = False
            old_status = p.registration_status
            p.brand_name = g(row, "nome")[:200] or p.brand_name
            p.substance_id = sub_id or p.substance_id
            p.company_id = comp_id or p.company_id
            p.category = categoria or p.category
            p.therapeutic_class = g(row, "classe")[:200] or p.therapeutic_class
            p.registration_status = status
            p.registration_date = _d(g(row, "data_registro")) or p.registration_date
            p.expiry_date = _d(g(row, "vencimento")) or p.expiry_date
            p.collected_at, p.updated_at = now.date(), now
            # dado oficial: validado na origem; vínculo ambíguo fica pendente para revisão humana
            p.validation_status = "validado" if (sub_id and comp_id) else "pendente"
            p.dedupe_key = f"{norm(p.brand_name)}|{p.company_id or ''}|{p.substance_id or ''}"
            db.flush()
            if new and not first_run:
                key = f"anvisa:novo:{reg}"
                if key not in known_events:
                    db.add(RegulatoryEvent(product_id=p.id, kind="novo_registro", title=f"Novo registro: {p.brand_name} ({comp_raw})",
                                           new_value=status, event_date=p.registration_date, source_id=source_id, run_id=run.id, dedupe_key=key))
                    known_events.add(key)
            elif not new and old_status != status:
                key = f"anvisa:status:{reg}:{status}:{now.date().isoformat()}"
                if key not in known_events:
                    kind = "cancelamento" if status in ("Cancelado", "Caduco", "Indeferido") else "mudanca_status"
                    db.add(RegulatoryEvent(product_id=p.id, kind=kind, title=f"{p.brand_name}: situação mudou de {old_status} para {status}",
                                           old_value=old_status, new_value=status, event_date=now.date(), source_id=source_id,
                                           run_id=run.id, dedupe_key=key))
                    known_events.add(key)
                run.updated += 1
        except Exception as e:  # noqa: BLE001 - uma linha ruim não derruba a rotina inteira
            if len(run.errors or []) < 50:
                run.errors = (run.errors or []) + [f"Registro {reg}: {type(e).__name__}"]
    if first_run and run.created:
        run.message = (f"Primeira carga: {run.created} registro(s) de referência. Novos registros e mudanças de situação "
                       "passam a gerar eventos a partir da próxima execução.")
    run.status = "parcial" if run.errors else "sucesso"
