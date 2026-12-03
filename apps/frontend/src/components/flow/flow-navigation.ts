import { createContext, useContext } from "react";

import type { components } from "../../types/api";

type FlowStepRead = components["schemas"]["FlowStepRead"];

/**
 * Navegação entre etapas dentro do fluxograma.
 *
 * As saídas de uma etapa (`routes`) guardam só o id da etapa de destino.
 * Para mostrar "Etapa 14 · CGEO" e rolar até ela, cada card precisa
 * enxergar o fluxo inteiro — em vez de repassar isso por props em três
 * visualizações diferentes, o FlowViewer publica neste contexto.
 *
 * Fora de um provider (ex.: card isolado em teste), `stepsById` fica vazio
 * e as saídas não são renderizadas: sem o fluxo não dá para saber o número
 * nem o setor do destino.
 */
interface FlowNavigation {
  stepsById: ReadonlyMap<string, FlowStepRead>;
  highlightedStepId: string | null;
  goToStep: (stepId: string) => void;
}

const FlowNavigationContext = createContext<FlowNavigation>({
  stepsById: new Map(),
  highlightedStepId: null,
  goToStep: () => {},
});

export const FlowNavigationProvider = FlowNavigationContext.Provider;

export function useFlowNavigation(): FlowNavigation {
  return useContext(FlowNavigationContext);
}

/** Id do elemento DOM de uma etapa — alvo da rolagem do "→ Etapa X". */
export function flowStepDomId(stepId: string): string {
  return `flow-step-${stepId}`;
}

export function padOrder(order: number): string {
  return String(order).padStart(2, "0");
}
