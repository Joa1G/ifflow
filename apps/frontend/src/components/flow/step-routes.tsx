import { CircleDashed, CornerDownRight, GitBranch } from "lucide-react";

import type { components } from "../../types/api";
import { Badge } from "../ui/badge";
import { padOrder, useFlowNavigation } from "./flow-navigation";

type FlowStepRead = components["schemas"]["FlowStepRead"];

/**
 * Selo "Condicional". Não usa cor nova (Regra #0 do DESIGN_SYSTEM.md):
 * badge outline tracejado + ícone + texto — a informação não depende de cor.
 */
export function ConditionalBadge() {
  return (
    <Badge
      variant="outline"
      className="gap-1 border-dashed border-foreground/40 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"
      title="Só acontece em alguns casos — por exemplo, quando há pendências."
    >
      <CircleDashed aria-hidden className="h-3 w-3" />
      Condicional
    </Badge>
  );
}

interface StepRoutesProps {
  step: FlowStepRead;
}

/**
 * Bloco de saídas de uma etapa: "Decisão" (2+ saídas) ou "Próximo passo"
 * (1 saída, ex.: um retorno). Cada saída é um botão que leva à etapa de
 * destino. Etapa sem saídas não renderiza nada — segue para a próxima na
 * ordem, como sempre.
 */
export function StepRoutes({ step }: StepRoutesProps) {
  const { stepsById, goToStep } = useFlowNavigation();

  const routes = step.routes
    .map((route) => ({ route, target: stepsById.get(route.target_step_id) }))
    .filter(
      (item): item is { route: (typeof step.routes)[number]; target: FlowStepRead } =>
        item.target !== undefined,
    );

  if (routes.length === 0) return null;

  const isDecision = routes.length > 1;
  const HeadingIcon = isDecision ? GitBranch : CornerDownRight;

  return (
    <div className="mt-3 border-t border-border pt-3">
      <p className="mb-2 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">
        <HeadingIcon aria-hidden className="h-3.5 w-3.5" />
        {isDecision ? "Decisão" : "Próximo passo"}
      </p>
      <ul className="flex flex-col gap-1.5">
        {routes.map(({ route, target }) => (
          <li
            key={`${route.label}-${route.target_step_id}`}
            className="flex items-center justify-between gap-2"
          >
            <span className="min-w-0 truncate text-xs text-foreground/80">
              {route.label}
            </span>
            <button
              type="button"
              onClick={() => goToStep(target.id)}
              aria-label={`${route.label}: ir para a etapa ${target.order}, ${target.title} (${target.sector.acronym})`}
              className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              → Etapa {padOrder(target.order)}
              <span className="font-medium text-foreground/70">
                · {target.sector.acronym}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
