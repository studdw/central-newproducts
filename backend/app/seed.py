"""Dados iniciais: especialidades, administrador e (opcional) base de demonstracao ficticia."""
from datetime import date, timedelta

from sqlalchemy.orm import Session

from .config import get_settings
from .constants import DEFAULT_JOURNEY, SPECIALTIES
from .models import Asset, CompetitiveEvent, Specialty, Strategy, User
from .security import hash_password, password_problems
from .services.assets import refresh_derived


def run(db: Session) -> None:
    s = get_settings()
    for code, name in SPECIALTIES:
        if not db.query(Specialty).filter_by(code=code).first():
            db.add(Specialty(code=code, name=name))
    db.commit()

    if s.admin_email and s.admin_password and not db.query(User).filter_by(email=s.admin_email).first():
        probs = password_problems(s.admin_password, s.admin_email)
        if probs:
            raise RuntimeError("ADMIN_PASSWORD fraca: " + " ".join(probs))
        db.add(User(email=s.admin_email, name=s.admin_name, role="admin",
                    password_hash=hash_password(s.admin_password), must_change_password=True))
        db.commit()

    if s.seed_demo and db.query(Asset).count() == 0:
        _demo(db)


def _demo(db: Session) -> None:
    """Base 100% ficticia para demonstracoes em nuvem. Nao contem informacao da Libbs."""
    sp = {x.code: x for x in db.query(Specialty)}
    today = date.today()
    rows = [
        ("CARDIO", "Projeto Aurora", "Molécula Demo 01", "Obesidade", "Viabilidade", "P0", "Similar via parceria", "Empresa Alfa", "2028", -5),
        ("CARDIO", "Projeto Brisa", "Molécula Demo 02", "Obesidade", "Pré-Viabilidade", "P0c", "Licenciamento", "Biotech Beta", "2030", 20),
        ("CARDIO", "Projeto Cedro", "Molécula Demo 03", "Hipertensão resistente", "Mapeamento", "P1c", "Licenciamento", "Empresa Gama", "2031", None),
        ("CARDIO", "Projeto Duna", "Molécula Demo 04", "Dislipidemia", "Execução", "P1", "Desenvolvimento interno", "Libbs", "2027", 3),
        ("CARDIO", "Projeto Eco", "Molécula Demo 05", "Insuficiência cardíaca", "Wish list", None, None, "Empresa Delta", None, None),
        ("SNC", "Projeto Farol", "Molécula Demo 06", "Depressão", "Viabilidade", "P1", "Similar B2B", "Empresa Épsilon", "2028", -12),
        ("SNC", "Projeto Gaia", "Molécula Demo 07", "Enxaqueca", "Pré-Viabilidade", "P2", "Licenciamento", "Biotech Zeta", "2029", 40),
        ("SNC", "Projeto Horizonte", "Molécula Demo 08", "Insônia", "Planejamento", "P1", "Parceria externa", "Empresa Eta", "2028", None),
        ("DERMATO", "Projeto Íris", "Molécula Demo 09", "Dermatite atópica", "Mapeamento", "P2", None, "Biotech Teta", None, None),
        ("DERMATO", "Projeto Jade", "Molécula Demo 10", "Acne", "Wish list", None, None, "Empresa Iota", None, None),
        ("GOB", "Projeto Lótus", "Molécula Demo 11", "Endometriose", "Pré-Viabilidade", "P1", "Desenvolvimento interno", "Libbs", "2029", 6),
        ("GOB", "Projeto Maré", "Molécula Demo 12", "Menopausa", "Lançado", None, "Similar via parceria", "Empresa Kappa", "2025", None),
    ]
    for code, name, mol, terr, phase, prio, route, comp, launch, rev in rows:
        a = Asset(specialty_id=sp[code].id, name=name, molecule=mol, territory=terr, indication=terr,
                  libbs_phase=phase, priority=prio, route=route, company=comp, expected_launch=launch,
                  next_review=today + timedelta(days=rev) if rev is not None else None,
                  owner="Equipe Demo" if prio else None, pharmaceutical_form="Comprimido", administration_route="Oral",
                  status_note="Registro fictício para demonstração.", source="Dados de demonstração")
        a.specialty = sp[code]
        refresh_derived(a, sp[code])
        db.add(a)
        db.flush()
        if prio in ("P0", "P1"):
            db.add(CompetitiveEvent(asset_id=a.id, kind="Fila Anvisa", company="Concorrente Demo", category="Genérico",
                                    event_date=today - timedelta(days=200), description="Evento fictício.",
                                    source="Dados de demonstração"))
    db.add(Strategy(specialty_id=sp["CARDIO"].id, headline="Frase síntese de demonstração",
                    problem="Problema fictício para demonstrar o modelo.", choice="Escolha fictícia.",
                    action="Ação fictícia de desenvolvimento de negócio.",
                    kpis=[{"value": "R$ 10 bi", "label": "Mercado demo"}, {"value": "+20%", "label": "Crescimento demo"},
                          {"value": "4 ativos", "label": "Priorizados P0 e P1"}],
                    journey=[{"phase": p, "status": st, "note": None} for p, st in
                             zip(DEFAULT_JOURNEY, ["Ausente", "Forte", "Forte", "Forte", "Em construção", "Parcial", "Parcial"])],
                    territories=[{"name": "Obesidade", "decision": "Atacar", "note": None},
                                 {"name": "Hipertensão resistente", "decision": "Atacar", "note": None},
                                 {"name": "Insuficiência cardíaca", "decision": "Expandir", "note": None},
                                 {"name": "Dislipidemia", "decision": "Defender", "note": None}],
                    triggers=[{"text": "Gatilho fictício de exemplo", "date": (today + timedelta(days=10)).isoformat()}],
                    source_note="Dados de demonstração"))
    db.commit()
