"""Modelos da Central de Dados, Inteligência Competitiva, Análises de Mercado, Automações e preparação para ML.

Princípios:
- Todo registro de dado de mercado tem rastreabilidade: fonte, lote de importação, data de coleta,
  data de atualização, responsável e status de validação. Alterações vão para o audit_log existente.
- Dados de demonstração usam a fonte de código DEMO e podem ser removidos em bloco.
- Preço observado (PriceObservation) e preço estimado (PriceScenario) ficam em tabelas separadas.
"""
from datetime import date, datetime, timezone

from sqlalchemy import (JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, LargeBinary, Numeric, String, Text,
                        UniqueConstraint)
from sqlalchemy.orm import Mapped, declared_attr, mapped_column, relationship

from .db import Base

VALIDATION = ("pendente", "validado", "rejeitado")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Traceable:
    """Campos de rastreabilidade comuns aos registros de mercado."""

    @declared_attr
    def source_id(cls) -> Mapped[int | None]:
        return mapped_column(ForeignKey("data_sources.id"), nullable=True, index=True)

    @declared_attr
    def batch_id(cls) -> Mapped[int | None]:
        return mapped_column(ForeignKey("import_batches.id", ondelete="SET NULL"), nullable=True, index=True)

    @declared_attr
    def created_by(cls) -> Mapped[int | None]:
        return mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    @declared_attr
    def validated_by(cls) -> Mapped[int | None]:
        return mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    collected_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    validation_status: Mapped[str] = mapped_column(String(12), default="pendente", index=True)
    validated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ---------------------------------------------------------------- fontes e lotes

class DataSource(Base):
    __tablename__ = "data_sources"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(20))          # arquivo | manual | api | demo
    status: Mapped[str] = mapped_column(String(30))        # ativo | pendente_licenca | pendente_autorizacao | planejado | desativado
    url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    requires: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ImportBatch(Base):
    """Lote de importação. Os dados ficam em staging (camada bruta + normalizada) até a aprovação humana."""
    __tablename__ = "import_batches"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id"), nullable=True)
    entity: Mapped[str] = mapped_column(String(30))        # produtos | precos | mercado
    filename: Mapped[str] = mapped_column(String(255))
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    observed_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    options: Mapped[dict] = mapped_column(JSON, default=dict)
    rows_total: Mapped[int] = mapped_column(Integer, default=0)
    rows_valid: Mapped[int] = mapped_column(Integer, default=0)
    rows_error: Mapped[int] = mapped_column(Integer, default=0)
    rows_ambiguous: Mapped[int] = mapped_column(Integer, default=0)
    rows_created: Mapped[int] = mapped_column(Integer, default=0)
    rows_updated: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="em_validacao", index=True)  # em_validacao | aplicado | rejeitado
    staged: Mapped[list] = mapped_column(JSON, default=list)
    columns: Mapped[dict] = mapped_column(JSON, default=dict)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ---------------------------------------------------------------- dicionário de dados

class Substance(Base):
    __tablename__ = "substances"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    name_norm: Mapped[str] = mapped_column(String(300), unique=True)
    therapeutic_class: Mapped[str | None] = mapped_column(String(200), nullable=True)
    atc: Mapped[str | None] = mapped_column(String(20), nullable=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Company(Base):
    __tablename__ = "companies"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    name_norm: Mapped[str] = mapped_column(String(200), unique=True)
    cnpj: Mapped[str | None] = mapped_column(String(20), nullable=True)
    country: Mapped[str | None] = mapped_column(String(80), nullable=True)
    is_libbs: Mapped[bool] = mapped_column(Boolean, default=False)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Alias(Base):
    """Tabela de equivalência (de-para). Sugestões automáticas ficam como 'sugerido' até validação humana."""
    __tablename__ = "aliases"
    __table_args__ = (UniqueConstraint("entity", "raw_norm"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    entity: Mapped[str] = mapped_column(String(20), index=True)   # substancia | empresa | forma | classe
    raw: Mapped[str] = mapped_column(String(300))
    raw_norm: Mapped[str] = mapped_column(String(300))
    target_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_value: Mapped[str | None] = mapped_column(String(300), nullable=True)
    status: Mapped[str] = mapped_column(String(12), default="sugerido", index=True)  # aprovado | sugerido | rejeitado
    score: Mapped[int] = mapped_column(Integer, default=0)
    candidates: Mapped[list] = mapped_column(JSON, default=list)
    occurrences: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------- produtos de mercado

class MarketProduct(Traceable, Base):
    """Produto registrado/comercializado (concorrente ou Libbs). Diferente de Asset, que é o pipeline interno."""
    __tablename__ = "market_products"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    brand_name: Mapped[str] = mapped_column(String(200))
    substance_id: Mapped[int | None] = mapped_column(ForeignKey("substances.id"), nullable=True, index=True)
    company_id: Mapped[int | None] = mapped_column(ForeignKey("companies.id"), nullable=True, index=True)
    specialty_id: Mapped[int | None] = mapped_column(ForeignKey("specialties.id"), nullable=True, index=True)
    asset_id: Mapped[int | None] = mapped_column(ForeignKey("assets.id", ondelete="SET NULL"), nullable=True)
    therapeutic_class: Mapped[str | None] = mapped_column(String(200), nullable=True)
    indication: Mapped[str | None] = mapped_column(Text, nullable=True)
    category: Mapped[str | None] = mapped_column(String(30), nullable=True)
    registration_number: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    registration_status: Mapped[str] = mapped_column(String(30), default="Desconhecido", index=True)
    registration_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_libbs: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    dedupe_key: Mapped[str] = mapped_column(String(400), default="", index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)

    substance: Mapped["Substance | None"] = relationship()
    company: Mapped["Company | None"] = relationship()
    source: Mapped["DataSource | None"] = relationship(foreign_keys="MarketProduct.source_id")
    presentations: Mapped[list["Presentation"]] = relationship(back_populates="product", cascade="all, delete-orphan")


class Presentation(Traceable, Base):
    __tablename__ = "presentations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("market_products.id", ondelete="CASCADE"), index=True)
    description: Mapped[str] = mapped_column(String(300))
    pharmaceutical_form: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    strength_text: Mapped[str | None] = mapped_column(String(120), nullable=True)
    strength_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    strength_unit: Mapped[str | None] = mapped_column(String(20), nullable=True)
    pack_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    route: Mapped[str | None] = mapped_column(String(60), nullable=True)
    ean: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    ggrem: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    dedupe_key: Mapped[str] = mapped_column(String(400), default="", index=True)
    product: Mapped[MarketProduct] = relationship(back_populates="presentations")


class PriceObservation(Base):
    """Preço observado em uma fonte (lista CMED, compra pública, etc.). Nunca guarda estimativas."""
    __tablename__ = "price_observations"
    __table_args__ = (UniqueConstraint("presentation_id", "price_type", "tax_rate", "observed_on", "source_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    presentation_id: Mapped[int] = mapped_column(ForeignKey("presentations.id", ondelete="CASCADE"), index=True)
    price_type: Mapped[str] = mapped_column(String(20))      # PF | PMC | PMVG | Praticado | Compra pública
    tax_rate: Mapped[str] = mapped_column(String(10), default="")
    value: Mapped[float] = mapped_column(Numeric(14, 4))
    observed_on: Mapped[date] = mapped_column(Date, index=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id"), nullable=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("import_batches.id", ondelete="SET NULL"), nullable=True)
    validation_status: Mapped[str] = mapped_column(String(12), default="pendente")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MarketObservation(Base):
    """Dados de mercado (unidades e valor) por período. Fontes licenciadas, como IQVIA, entram por arquivo."""
    __tablename__ = "market_observations"
    __table_args__ = (UniqueConstraint("product_id", "period", "channel", "source_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("market_products.id", ondelete="CASCADE"), index=True)
    period: Mapped[date] = mapped_column(Date, index=True)
    channel: Mapped[str] = mapped_column(String(20), default="Varejo")
    units: Mapped[float | None] = mapped_column(Float, nullable=True)
    revenue: Mapped[float | None] = mapped_column(Float, nullable=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id"), nullable=True)
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("import_batches.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PriceScenario(Base):
    """Cenário de preço: sempre estimativa ou hipótese, nunca dado observado."""
    __tablename__ = "price_scenarios"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    substance_id: Mapped[int] = mapped_column(ForeignKey("substances.id", ondelete="CASCADE"), index=True)
    pharmaceutical_form: Mapped[str | None] = mapped_column(String(120), nullable=True)
    price_type: Mapped[str] = mapped_column(String(20), default="PMC")
    unit_value: Mapped[float] = mapped_column(Float)              # preço por unidade (comprimido, mL...)
    nature: Mapped[str] = mapped_column(String(20), default="estimativa")  # estimativa | hipotese
    rationale: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------- monitoramento e automações

class RegulatoryEvent(Base):
    __tablename__ = "regulatory_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("market_products.id", ondelete="CASCADE"), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(30), index=True)  # novo_registro | mudanca_status | vencimento_proximo | cancelamento | atualizacao
    title: Mapped[str] = mapped_column(String(300))
    old_value: Mapped[str | None] = mapped_column(String(300), nullable=True)
    new_value: Mapped[str | None] = mapped_column(String(300), nullable=True)
    event_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id"), nullable=True)
    run_id: Mapped[int | None] = mapped_column(ForeignKey("job_runs.id", ondelete="SET NULL"), nullable=True)
    dedupe_key: Mapped[str] = mapped_column(String(300), unique=True)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False)
    ack_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    ack_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class JobRun(Base):
    __tablename__ = "job_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job: Mapped[str] = mapped_column(String(40), index=True)
    trigger: Mapped[str] = mapped_column(String(20), default="manual")
    status: Mapped[str] = mapped_column(String(20), default="executando", index=True)  # executando | sucesso | parcial | erro | interrompido
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    processed: Mapped[int] = mapped_column(Integer, default=0)
    created: Mapped[int] = mapped_column(Integer, default=0)
    updated: Mapped[int] = mapped_column(Integer, default=0)
    skipped: Mapped[int] = mapped_column(Integer, default=0)
    errors: Mapped[list] = mapped_column(JSON, default=list)
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    triggered_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


class WatchItem(Base):
    """Escopo do monitoramento automático (evita baixar e guardar o registro inteiro da Anvisa)."""
    __tablename__ = "watch_items"
    __table_args__ = (UniqueConstraint("kind", "value_norm"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(20))   # substancia | empresa
    value: Mapped[str] = mapped_column(String(200))
    value_norm: Mapped[str] = mapped_column(String(200))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------- avaliação de oportunidades

class Opportunity(Base):
    __tablename__ = "opportunities"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    asset_id: Mapped[int | None] = mapped_column(ForeignKey("assets.id", ondelete="SET NULL"), nullable=True)
    substance_id: Mapped[int | None] = mapped_column(ForeignKey("substances.id", ondelete="SET NULL"), nullable=True)
    specialty_id: Mapped[int | None] = mapped_column(ForeignKey("specialties.id"), nullable=True)
    target_market: Mapped[str | None] = mapped_column(Text, nullable=True)
    competition: Mapped[str | None] = mapped_column(Text, nullable=True)
    regulatory: Mapped[str | None] = mapped_column(Text, nullable=True)
    data_availability: Mapped[str | None] = mapped_column(Text, nullable=True)
    prices: Mapped[str | None] = mapped_column(Text, nullable=True)
    risks: Mapped[str | None] = mapped_column(Text, nullable=True)
    assumptions: Mapped[list] = mapped_column(JSON, default=list)   # [{texto, natureza: fato|calculo|estimativa|hipotese, fonte}]
    scores: Mapped[dict] = mapped_column(JSON, default=dict)        # {criterio: 1..5}
    weights: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="Em análise")
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------- preparação para machine learning

class DatasetVersion(Base):
    """Foto congelada de um conjunto de dados (versionamento). O conteúdo fica compactado no banco."""
    __tablename__ = "dataset_versions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    entity: Mapped[str] = mapped_column(String(30))     # precos | mercado | oportunidades
    purpose: Mapped[str] = mapped_column(String(20))    # treino | validacao | inferencia
    filters: Mapped[dict] = mapped_column(JSON, default=dict)
    columns: Mapped[list] = mapped_column(JSON, default=list)
    row_count: Mapped[int] = mapped_column(Integer, default=0)
    includes_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    sha256: Mapped[str] = mapped_column(String(64))
    payload: Mapped[bytes] = mapped_column(LargeBinary)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ModelVersion(Base):
    """Registro de modelos (metadados). Nenhum modelo é treinado automaticamente pela aplicação."""
    __tablename__ = "model_versions"
    __table_args__ = (UniqueConstraint("name", "version"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    version: Mapped[str] = mapped_column(String(30))
    task: Mapped[str] = mapped_column(String(40))
    train_dataset_id: Mapped[int | None] = mapped_column(ForeignKey("dataset_versions.id", ondelete="SET NULL"), nullable=True)
    validation_dataset_id: Mapped[int | None] = mapped_column(ForeignKey("dataset_versions.id", ondelete="SET NULL"), nullable=True)
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="registrado")  # registrado | validado | rejeitado | aposentado
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    validated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
