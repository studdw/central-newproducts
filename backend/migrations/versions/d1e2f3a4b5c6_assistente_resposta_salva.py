"""assistente: guarda a resposta mostrada em cada pergunta

Revision ID: d1e2f3a4b5c6
Revises: c9d8e7f6a5b4
"""
import sqlalchemy as sa
from alembic import op

revision = "d1e2f3a4b5c6"
down_revision = "c9d8e7f6a5b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("assistant_log") as b:
        b.add_column(sa.Column("answer", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("assistant_log") as b:
        b.drop_column("answer")
