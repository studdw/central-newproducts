"""Executor de automações: trava contra execução duplicada, registro de execução e próximas execuções."""
import threading
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy.orm import Session

from ..db import SessionLocal
from ..intel_models import JobRun, MarketProduct, RegulatoryEvent
from .connectors import anvisa
from .connectors.registry import ensure_sources
from .quality import run_checks

STALE_AFTER = timedelta(hours=3)
BRT = timezone(timedelta(hours=-3))


def _job_anvisa(db: Session, run: JobRun):
    src = ensure_sources(db)["ANVISA_MED"]
    anvisa.run(db, run, src.id)
    src.last_sync_at = datetime.now(timezone.utc)


def _job_vencimentos(db: Session, run: JobRun):
    """Registros que vencem nos próximos 180 dias viram evento (uma vez por produto e data de vencimento)."""
    today = date.today()
    limit = today + timedelta(days=180)
    prods = db.query(MarketProduct).filter(MarketProduct.expiry_date.isnot(None), MarketProduct.expiry_date >= today,
                                           MarketProduct.expiry_date <= limit, MarketProduct.registration_status == "Válido").all()
    known = {k for (k,) in db.query(RegulatoryEvent.dedupe_key).filter(RegulatoryEvent.kind == "vencimento_proximo")}
    for p in prods:
        run.processed += 1
        key = f"venc:{p.id}:{p.expiry_date.isoformat()}"
        if key in known:
            run.skipped += 1
            continue
        db.add(RegulatoryEvent(product_id=p.id, kind="vencimento_proximo", title=f"{p.brand_name}: registro vence em {p.expiry_date.strftime('%d/%m/%Y')}",
                               new_value=p.expiry_date.isoformat(), event_date=p.expiry_date, source_id=p.source_id, run_id=run.id, dedupe_key=key))
        run.created += 1
    run.status = "sucesso"


def _job_qualidade(db: Session, run: JobRun):
    issues = run_checks(db)
    run.processed = len(issues)
    alta = sum(1 for i in issues if i["severidade"] == "alta")
    run.message = f"{len(issues)} ponto(s) de atenção, {alta} de severidade alta."
    run.status = "sucesso"


JOBS = {
    "anvisa_medicamentos": {"name": "Anvisa: registros de medicamentos", "fn": _job_anvisa, "hour": 7,
                            "desc": "Baixa o arquivo público de medicamentos registrados e atualiza os produtos monitorados."},
    "vencimentos_registro": {"name": "Vencimentos de registro", "fn": _job_vencimentos, "hour": 7,
                             "desc": "Gera eventos para registros que vencem nos próximos 180 dias."},
    "qualidade_dados": {"name": "Qualidade dos dados", "fn": _job_qualidade, "hour": 8,
                        "desc": "Procura duplicidades, inconsistências e lacunas na Central de Dados."},
}


def next_run(job: str, scheduled: bool) -> str | None:
    if not scheduled:
        return None
    now = datetime.now(BRT)
    t = datetime.combine(now.date(), time(JOBS[job]["hour"], 0), tzinfo=BRT)
    if t <= now:
        t += timedelta(days=1)
    return t.isoformat()


def start(db: Session, job: str, trigger: str, user_id: int | None) -> JobRun:
    """Cria o registro da execução se não houver outra em andamento. Lança ValueError se já estiver rodando."""
    if job not in JOBS:
        raise KeyError(job)
    running = db.query(JobRun).filter(JobRun.job == job, JobRun.status == "executando").all()
    now = datetime.now(timezone.utc)
    for r in running:
        started = r.started_at if r.started_at.tzinfo else r.started_at.replace(tzinfo=timezone.utc)
        if now - started > STALE_AFTER:
            r.status, r.finished_at, r.message = "interrompido", now, "Execução sem resposta por mais de 3 horas."
        else:
            raise ValueError("Esta automação já está em execução. Aguarde terminar.")
    run = JobRun(job=job, trigger=trigger, triggered_by=user_id, errors=[])
    db.add(run)
    db.commit()
    return run


def execute(run_id: int, stream=None) -> None:
    """Roda em segundo plano com sessão própria. Qualquer erro fica registrado na execução."""
    db = SessionLocal()
    try:
        run = db.get(JobRun, run_id)
        spec = JOBS[run.job]
        try:
            if stream is not None and run.job == "anvisa_medicamentos":
                src = ensure_sources(db)["ANVISA_MED"]
                anvisa.run(db, run, src.id, stream=stream)
            else:
                spec["fn"](db, run)
            if run.status == "executando":
                run.status = "sucesso"
            run.finished_at = datetime.now(timezone.utc)
            db.commit()
        except Exception as e:  # noqa: BLE001
            db.rollback()
            run = db.get(JobRun, run_id)
            run.status, run.finished_at = "erro", datetime.now(timezone.utc)
            run.message = f"{type(e).__name__}: {str(e)[:400]}"
            db.commit()
    finally:
        db.close()


def execute_async(run_id: int) -> None:
    threading.Thread(target=execute, args=(run_id,), daemon=True).start()
