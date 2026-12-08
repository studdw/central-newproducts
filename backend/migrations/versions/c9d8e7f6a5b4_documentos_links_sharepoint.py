"""documentos: links do SharePoint, tipo de arquivo e resumo

Revision ID: c9d8e7f6a5b4
Revises: b7c1d2e3f4a5
"""
import sqlalchemy as sa
from alembic import op

revision = "c9d8e7f6a5b4"
down_revision = "b7c1d2e3f4a5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("documents") as b:
        b.add_column(sa.Column("source_type", sa.String(10), nullable=False, server_default="file"))
        b.add_column(sa.Column("url", sa.String(2000), nullable=True))
        b.add_column(sa.Column("file_kind", sa.String(20), nullable=True))
        b.add_column(sa.Column("notes", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("documents") as b:
        b.drop_column("notes")
        b.drop_column("file_kind")
        b.drop_column("url")
        b.drop_column("source_type")
