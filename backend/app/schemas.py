import datetime as dt
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from .constants import DECISIONS, EVENT_KINDS, INTEREST, JOURNEY_STATUS, PHASES, PRIORITIES, ROUTES
from .textnorm import clean_text


def _opt_choice(v, choices, label):
    if v in (None, ""):
        return None
    if v not in choices:
        raise ValueError(f"{label} inválido")
    return v


class Clean(BaseModel):
    @field_validator("*", mode="before")
    @classmethod
    def _strip(cls, v):
        if isinstance(v, str):
            return clean_text(v, 8000)
        return v


# ---------- auth ----------
class LoginIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    name: str
    role: str
    is_active: bool
    must_change_password: bool
    last_login_at: datetime | None = None
    created_at: datetime | None = None


class UserCreate(Clean):
    email: EmailStr
    name: str = Field(min_length=2, max_length=120)
    role: Literal["admin", "member"] = "member"


class UserUpdate(Clean):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    role: Literal["admin", "member"] | None = None
    is_active: bool | None = None


# ---------- ativos ----------
class AssetBase(Clean):
    specialty_id: int | None = None
    name: str | None = Field(default=None, max_length=200)
    molecule: str | None = Field(default=None, max_length=300)
    brand_reference: str | None = Field(default=None, max_length=200)
    territory: str | None = Field(default=None, max_length=150)
    indication: str | None = Field(default=None, max_length=4000)
    company: str | None = Field(default=None, max_length=200)
    country: str | None = Field(default=None, max_length=100)
    clinical_phase: str | None = Field(default=None, max_length=60)
    libbs_phase: str | None = None
    priority: str | None = None
    route: str | None = None
    business_model: str | None = Field(default=None, max_length=120)
    pharmaceutical_form: str | None = Field(default=None, max_length=120)
    administration_route: str | None = Field(default=None, max_length=120)
    mechanism: str | None = Field(default=None, max_length=4000)
    innovation_type: str | None = Field(default=None, max_length=120)
    patent: str | None = Field(default=None, max_length=300)
    idea_origin: str | None = Field(default=None, max_length=200)
    interest: str | None = None
    interest_reason: str | None = Field(default=None, max_length=4000)
    owner: str | None = Field(default=None, max_length=120)
    expected_launch: str | None = Field(default=None, max_length=40)
    next_review: date | None = None
    status_note: str | None = Field(default=None, max_length=4000)
    next_action: str | None = Field(default=None, max_length=4000)
    notes: str | None = Field(default=None, max_length=8000)

    @field_validator("libbs_phase")
    @classmethod
    def _ph(cls, v):
        return _opt_choice(v, PHASES, "Fase Libbs")

    @field_validator("priority")
    @classmethod
    def _pr(cls, v):
        return _opt_choice(v, PRIORITIES, "Prioridade")

    @field_validator("route")
    @classmethod
    def _ro(cls, v):
        return _opt_choice(v, ROUTES, "Rota")

    @field_validator("interest")
    @classmethod
    def _in(cls, v):
        return _opt_choice(v, INTEREST, "Interesse")


class AssetCreate(AssetBase):
    specialty_id: int
    name: str = Field(min_length=2, max_length=200)


class AssetUpdate(AssetBase):
    version: int


class EventIn(Clean):
    kind: str
    company: str | None = Field(default=None, max_length=200)
    category: str | None = Field(default=None, max_length=80)
    event_date: date | None = None
    description: str | None = Field(default=None, max_length=4000)
    source: str | None = Field(default=None, max_length=255)

    @field_validator("kind")
    @classmethod
    def _k(cls, v):
        if v not in EVENT_KINDS:
            raise ValueError("Tipo de evento inválido")
        return v


class FVIn(Clean):
    gate: str | None = Field(default=None, max_length=60)
    category: str | None = Field(default=None, max_length=120)
    business_model: str | None = Field(default=None, max_length=120)
    risks: str | None = Field(default=None, max_length=6000)
    conclusion: str | None = Field(default=None, max_length=6000)
    fv_date: date | None = None


# ---------- estrategia ----------
class Kpi(Clean):
    value: str = Field(max_length=30)
    label: str = Field(max_length=120)


class JourneyItem(Clean):
    phase: str = Field(max_length=80)
    status: str
    note: str | None = Field(default=None, max_length=200)

    @field_validator("status")
    @classmethod
    def _s(cls, v):
        if v not in JOURNEY_STATUS:
            raise ValueError("Status de jornada inválido")
        return v


class TerritoryItem(Clean):
    name: str = Field(max_length=120)
    decision: str
    note: str | None = Field(default=None, max_length=200)

    @field_validator("decision")
    @classmethod
    def _d(cls, v):
        if v not in DECISIONS:
            raise ValueError("Decisão inválida")
        return v


class TriggerItem(Clean):
    text: str = Field(max_length=200)
    date: dt.date | None = None


class StrategyIn(Clean):
    version: int
    headline: str | None = Field(default=None, max_length=200)
    problem: str | None = Field(default=None, max_length=400)
    choice: str | None = Field(default=None, max_length=400)
    action: str | None = Field(default=None, max_length=400)
    kpis: list[Kpi] = Field(default_factory=list, max_length=4)
    journey: list[JourneyItem] = Field(default_factory=list, max_length=10)
    territories: list[TerritoryItem] = Field(default_factory=list, max_length=30)
    triggers: list[TriggerItem] = Field(default_factory=list, max_length=12)
    source_note: str | None = Field(default=None, max_length=400)


class SearchIn(BaseModel):
    q: str = Field(min_length=2, max_length=300)
    specialty: str | None = Field(default=None, max_length=20)
