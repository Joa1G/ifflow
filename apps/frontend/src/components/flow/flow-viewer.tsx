import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { components } from "../../types/api";
import { LinearFlow } from "./linear-flow";
import { FlowTable } from "./flow-table";
import { FlowNavigationProvider, flowStepDomId } from "./flow-navigation";
import { Swimlane } from "./swimlane";

type FlowStepRead = components["schemas"]["FlowStepRead"];
type ProcessFullFlow = components["schemas"]["ProcessFullFlow"];
type SectorRef = components["schemas"]["SectorRef"];

interface FlowViewerProps {
  flow: ProcessFullFlow;
  viewMode?: FlowViewMode;
  onSelectStep?: (step: FlowStepRead) => void;
  /**
   * Função chamada por cada StepCard para montar o controle de status do
   * checklist pessoal (F-20). Fica opcional para não acoplar o viewer à
   * store de progresso — quem sabe do usuário logado é a page.
   */
  renderStatusControl?: (step: FlowStepRead) => ReactNode;
}

export type FlowViewMode = "swimlane" | "linear" | "table";

/** Quanto tempo a etapa de destino fica destacada após "→ Etapa X". */
const HIGHLIGHT_MS = 2500;

/**
 * Ordena os setores pela ORDEM DA PRIMEIRA APARIÇÃO no fluxo: o setor
 * que executa a primeira etapa aparece no topo, e assim por diante.
 * Isso preserva a leitura "de cima para baixo no começo do processo".
 */
function collectSectorsInFlowOrder(steps: FlowStepRead[]): SectorRef[] {
  const seen = new Map<string, SectorRef>();
  for (const step of steps) {
    if (!seen.has(step.sector.id)) {
      seen.set(step.sector.id, step.sector);
    }
  }
  return [...seen.values()];
}

function FlowMarker({
  id,
  label,
  position,
}: {
  id?: string;
  label: string;
  position: "start" | "end";
}) {
  return (
    <div
      id={id}
      role="separator"
      aria-label={label}
      className="relative flex scroll-mt-24 items-center py-8"
    >
      <div aria-hidden className="h-px flex-1 bg-foreground/30" />
      <div className="flex items-center gap-3 bg-background px-4">
        {position === "start" ? (
          <span aria-hidden className="h-2 w-2 bg-primary" />
        ) : null}
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.25em] text-foreground">
          {label}
        </span>
        {position === "end" ? (
          <span aria-hidden className="h-2 w-2 bg-primary" />
        ) : null}
      </div>
      <div aria-hidden className="h-px flex-1 bg-foreground/30" />
    </div>
  );
}

export function FlowViewer({
  flow,
  viewMode = "swimlane",
  onSelectStep,
  renderStatusControl,
}: FlowViewerProps) {
  const sortedSteps = [...flow.steps].sort((a, b) => a.order - b.order);
  const sectors = collectSectorsInFlowOrder(sortedSteps);

  const stepsById = useMemo(
    () => new Map(flow.steps.map((step) => [step.id, step])),
    [flow.steps],
  );
  const [highlightedStepId, setHighlightedStepId] = useState<string | null>(
    null,
  );
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    [],
  );

  // "→ Etapa X": rola até o card de destino na visualização atual e o
  // destaca por alguns segundos, para o olho achar onde caiu.
  const goToStep = useCallback((stepId: string) => {
    setHighlightedStepId(stepId);
    // scrollIntoView não existe no jsdom (testes) — chamada opcional.
    document
      .getElementById(flowStepDomId(stepId))
      ?.scrollIntoView?.({ behavior: "smooth", block: "center", inline: "center" });
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(
      () => setHighlightedStepId(null),
      HIGHLIGHT_MS,
    );
  }, []);

  const navigation = useMemo(
    () => ({ stepsById, highlightedStepId, goToStep }),
    [stepsById, highlightedStepId, goToStep],
  );

  return (
    <FlowNavigationProvider value={navigation}>
    <div className="overflow-x-auto">
      <div className="min-w-fit">
        {viewMode === "swimlane" ? (
          <>
            <FlowMarker
              id="flow-start"
              label="Início do fluxo"
              position="start"
            />
          <div role="list" aria-label="Etapas do fluxo agrupadas por setor">
            {sectors.map((sector) => (
              <div key={sector.id} role="listitem">
                <Swimlane
                  sector={sector}
                  allSteps={sortedSteps}
                  onSelectStep={onSelectStep}
                  renderStatusControl={renderStatusControl}
              />
            </div>
          ))}
          </div>
            <FlowMarker id="flow-end" label="Fim do fluxo" position="end" />
          </>
        ) : viewMode === "linear" ? (
          <>
            <FlowMarker
              id="flow-start"
              label="Início do fluxo"
              position="start"
            />
          <LinearFlow
            steps={sortedSteps}
            onSelectStep={onSelectStep}
            renderStatusControl={renderStatusControl}
          />
            <FlowMarker id="flow-end" label="Fim do fluxo" position="end" />
          </>
        ) : (
          <FlowTable
            steps={sortedSteps}
            onSelectStep={onSelectStep}
            renderStatusControl={renderStatusControl}
          />
        )}
      </div>
    </div>
    </FlowNavigationProvider>
  );
}
