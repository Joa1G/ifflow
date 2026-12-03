import { ArrowRight, Clock, User } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import type { components } from "../../types/api";
import {
  flowStepDomId,
  padOrder,
  useFlowNavigation,
} from "./flow-navigation";
import { ConditionalBadge, StepRoutes } from "./step-routes";

type FlowStepRead = components["schemas"]["FlowStepRead"];

interface StepCardProps {
  step: FlowStepRead;
  onSelect?: (step: FlowStepRead) => void;
  /**
   * Controle opcional de status do checklist pessoal (F-20). Quando
   * ausente (ex: visitante não autenticado — rota hoje é protegida, mas
   * mantém a flexibilidade), o card renderiza só a parte informativa.
   */
  statusControl?: ReactNode;
}

/**
 * Card de uma etapa dentro da swimlane.
 *
 * A raiz é um `<article>` (não um `<button>` como na F-17) porque o card
 * agora hospeda dois controles interativos distintos — o seletor de status
 * e o botão "Ver detalhes" — e aninhar botão dentro de botão é inválido
 * em HTML. O clique que abre o modal passou a acontecer só no botão
 * dedicado, mantendo as duas ações semanticamente separadas.
 *
 * Etapa condicional ganha borda tracejada + selo "Condicional"; etapa com
 * saídas (`routes`) mostra o bloco "Decisão"/"Próximo passo" com botões que
 * levam à etapa de destino (ver step-routes.tsx).
 */
export function StepCard({ step, onSelect, statusControl }: StepCardProps) {
  const paddedOrder = padOrder(step.order);
  const { highlightedStepId } = useFlowNavigation();
  const isHighlighted = highlightedStepId === step.id;

  return (
    <article
      id={flowStepDomId(step.id)}
      aria-label={`Etapa ${step.order}: ${step.title}${step.is_conditional ? " (condicional)" : ""}`}
      className={cn(
        "group flex w-[280px] flex-shrink-0 scroll-mt-24 rounded-md border bg-card p-4 text-left transition-[border-color,box-shadow] duration-200 focus-within:border-foreground/40 hover:border-foreground/40",
        step.is_conditional ? "border-dashed border-foreground/40" : "border-border",
        isHighlighted && "ring-2 ring-primary ring-offset-2 ring-offset-background",
      )}
    >
      <div className="grid w-full grid-cols-[auto_1fr] gap-x-4">
        <div className="flex flex-col items-center justify-center border-r border-border pr-4">
          <span className="font-mono text-5xl font-light leading-none tabular-nums text-foreground/80">
            {paddedOrder}
          </span>
          <span className="mt-2 text-[9px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Etapa
          </span>
        </div>

        <div className="flex min-w-0 flex-col">
          {step.is_conditional ? (
            <div className="mb-2">
              <ConditionalBadge />
            </div>
          ) : null}
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-[1.3] text-foreground">
            {step.title}
          </h3>

          <div className="mt-2 flex flex-col gap-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <User aria-hidden className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Responsável: {step.responsible}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock aria-hidden className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Prazo: {step.estimated_time}</span>
            </span>
          </div>

          {step.description ? (
            <p className="mt-2 line-clamp-2 text-xs leading-[1.5] text-muted-foreground">
              {step.description}
            </p>
          ) : null}

          <StepRoutes step={step} />

          <div className="mt-3 flex flex-col gap-2">
            {statusControl ? <div>{statusControl}</div> : null}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onSelect?.(step)}
                aria-label={`Ver detalhes da etapa ${step.order}: ${step.title}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-sm text-[11px] font-medium text-primary transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                Ver detalhes
                <ArrowRight aria-hidden className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
