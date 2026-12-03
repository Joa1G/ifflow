"""add_step_conditional_and_routes

Revision ID: c7d2e9a1f3b6
Revises: b1c8a7f2d4e5
Create Date: 2026-12-02 22:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c7d2e9a1f3b6"
down_revision: Union[str, Sequence[str], None] = "b1c8a7f2d4e5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Etapas condicionais e saidas (decisoes/retornos) em flow_steps.

    - `is_conditional`: booleano, default false — etapas existentes continuam
      "normais".
    - `routes`: JSON array de `{label, target_step_id}`, default `[]` —
      etapas existentes continuam seguindo para a proxima na ordem.

    Os server_defaults garantem que a migration rode em tabela ja populada
    sem precisar de backfill.
    """
    op.add_column(
        "flow_steps",
        sa.Column(
            "is_conditional",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    op.add_column(
        "flow_steps",
        sa.Column("routes", sa.JSON(), server_default="[]", nullable=False),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("flow_steps", "routes")
    op.drop_column("flow_steps", "is_conditional")
