"""Model FlowStep — etapa ordenada dentro de um Process.

Relacionamentos:
- process (N-1, FK CASCADE): etapas desaparecem quando o processo e deletado
  de verdade (diferente de ARCHIVED, que e soft delete).
- sector (N-1, FK RESTRICT): impede apagar um setor em uso e quebrar a
  visualizacao do fluxo. Quem quiser remover um setor precisa antes trocar
  as etapas para outro setor.
- resources (1-N, cascade delete-orphan).

`cloned_from_step_id` (B-30) e um UUID "best-effort" (sem FK constraint)
populado quando uma etapa e clonada para uma proposta de edicao. No
approve_process com proposta, o merge usa esse campo pra preservar o id
original da etapa quando ela ainda existe — assim o progresso pessoal
(`user_progress.step_statuses` indexado por step_id) sobrevive ao merge.
Sem FK porque o id apontado pode legitimamente sumir entre clonagem e
merge (admin nao consegue editar, mas hard-delete via fluxo extremo
poderia).

Etapas condicionais e saidas (decisoes/retornos):
- `is_conditional`: a etapa so acontece em alguns casos (ex.: quando ha
  pendencias). Puramente informativo — muda a apresentacao no fluxo.
- `routes`: JSON array `[{"label": str, "target_step_id": str}]` com as
  saidas da etapa (ex.: "Conforme" -> etapa 14, "Nao conforme" -> etapa 10).
  Lista vazia = segue para a proxima etapa na ordem. Os destinos sao
  sempre etapas DO MESMO processo; o service valida na escrita, remove as
  saidas que apontam para uma etapa apagada e remapeia os ids na clonagem
  e no merge de propostas (B-30). Sem FK porque e um array JSON — a
  integridade e responsabilidade do process_service.

Nota sobre o nome `order_index`: o SQL tem `ORDER BY` como palavra reservada.
Usar `order` como nome de coluna obriga quoting e cria ambiguidade em querys
— `order_index` deixa explicito que e o indice ordinal da etapa no fluxo.
"""

from datetime import datetime, timezone
from uuid import UUID, uuid4

import sqlalchemy as sa
from sqlalchemy import JSON, Column, ForeignKey
from sqlmodel import Field, Relationship, SQLModel


class FlowStep(SQLModel, table=True):
    __tablename__ = "flow_steps"

    id: UUID = Field(default_factory=uuid4, primary_key=True)
    process_id: UUID = Field(
        sa_column=Column(
            sa.Uuid(),
            ForeignKey("processes.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        )
    )
    sector_id: UUID = Field(
        sa_column=Column(
            sa.Uuid(),
            ForeignKey("sectors.id", ondelete="RESTRICT"),
            nullable=False,
            index=True,
        )
    )
    order_index: int = Field(nullable=False)
    cloned_from_step_id: UUID | None = Field(default=None, nullable=True)
    title: str = Field(max_length=255, nullable=False)
    description: str = Field(sa_column=Column(sa.Text(), nullable=False))
    responsible: str = Field(max_length=255, nullable=False)
    estimated_time: str = Field(max_length=100, nullable=False)
    is_conditional: bool = Field(
        default=False,
        sa_column=Column(sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    routes: list[dict[str, str]] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False, server_default="[]"),
    )
    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    process: "Process" = Relationship(back_populates="steps")  # noqa: F821
    sector: "Sector" = Relationship(back_populates="steps")  # noqa: F821
    resources: list["StepResource"] = Relationship(  # noqa: F821
        back_populates="step",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )
