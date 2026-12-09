"""Tabelas do assistente: registro de perguntas (para medir e treinar) e vocabulário ensinado pela equipe."""
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class AssistantLog(Base):
    """Cada pergunta feita ao assistente, com o que ele entendeu, a resposta dada e o retorno do usuário."""
    __tablename__ = "assistant_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    question: Mapped[str] = mapped_column(String(300))
    question_norm: Mapped[str] = mapped_column(String(400), index=True)
    intent: Mapped[str] = mapped_column(String(40), index=True)
    confidence: Mapped[int] = mapped_column(Integer, default=0)  # 0 a 100
    filters: Mapped[dict] = mapped_column(JSON, default=dict)
    result_count: Mapped[int] = mapped_column(Integer, default=0)
    answer: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # cópia resumida da resposta mostrada
    useful: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed: Mapped[bool] = mapped_column(Boolean, default=False)


class AssistantTerm(Base):
    """Vocabulário ensinado.
    kind = sinonimo : phrase equivale a target (ex.: "glp1" -> "obesidade")
    kind = gatilho  : phrase indica a intenção target (ex.: "quem esta na fila" -> "competitive")
    kind = exemplo  : pergunta inteira de exemplo cuja intenção é target
    """
    __tablename__ = "assistant_terms"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), index=True)
    phrase: Mapped[str] = mapped_column(String(300))
    target: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
