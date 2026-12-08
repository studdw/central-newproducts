"""assistente: registro de perguntas e vocabulario de treinamento

Revision ID: b7c1d2e3f4a5
Revises: f84a4bd423d0
"""
import sqlalchemy as sa
from alembic import op

revision = "b7c1d2e3f4a5"
down_revision = "f84a4bd423d0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "assistant_log",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("question", sa.String(300), nullable=False),
        sa.Column("question_norm", sa.String(400), nullable=False),
        sa.Column("intent", sa.String(40), nullable=False),
        sa.Column("confidence", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("filters", sa.JSON(), nullable=False),
        sa.Column("result_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("useful", sa.Boolean(), nullable=True),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("reviewed", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("ix_assistant_log_at", "assistant_log", ["at"])
    op.create_index("ix_assistant_log_intent", "assistant_log", ["intent"])
    op.create_index("ix_assistant_log_question_norm", "assistant_log", ["question_norm"])
    op.create_table(
        "assistant_terms",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("phrase", sa.String(300), nullable=False),
        sa.Column("target", sa.String(120), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
    )
    op.create_index("ix_assistant_terms_kind", "assistant_terms", ["kind"])


def downgrade() -> None:
    op.drop_table("assistant_terms")
    op.drop_table("assistant_log")
