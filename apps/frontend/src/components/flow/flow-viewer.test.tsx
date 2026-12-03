import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { components } from "../../types/api";
import { FlowViewer } from "./flow-viewer";

type ProcessFullFlow = components["schemas"]["ProcessFullFlow"];

const PROAD = {
  id: "sec-proad",
  name: "Pró-Reitoria de Administração",
  acronym: "PROAD",
};
const DRH = {
  id: "sec-drh",
  name: "Departamento de Recursos Humanos",
  acronym: "DRH",
};

const flow: ProcessFullFlow = {
  process: {
    id: "00000000-0000-0000-0000-000000000001",
    title: "Solicitação de Capacitação",
  },
  steps: [
    {
      id: "s1",
      order: 1,
      sector: PROAD,
      title: "Autuar processo no SIPAC",
      description: "Abertura do processo pelo servidor.",
      responsible: "Servidor interessado",
      estimated_time: "1 dia útil",
      is_conditional: false,
      routes: [],
      resources: [],
    },
    {
      id: "s2",
      order: 2,
      sector: DRH,
      title: "Análise dos requisitos",
      description: "Verificar elegibilidade conforme Lei 11.091/2005.",
      responsible: "Chefe de Divisão DRH",
      estimated_time: "5 dias úteis",
      is_conditional: false,
      routes: [],
      resources: [],
    },
    {
      id: "s3",
      order: 3,
      sector: PROAD,
      title: "Consolidar parecer",
      description: "Consolidar análise e encaminhar ao Reitor.",
      responsible: "Coordenação PROAD",
      estimated_time: "2 dias úteis",
      is_conditional: false,
      routes: [],
      resources: [],
    },
  ],
};

describe("<FlowViewer />", () => {
  it("renderiza uma swimlane por setor na ordem de primeira aparição", () => {
    render(<FlowViewer flow={flow} />);

    const swimlanes = screen.getAllByRole("group", { name: /raia/i });
    expect(swimlanes).toHaveLength(2);
    expect(swimlanes[0]).toHaveAccessibleName(/PROAD/);
    expect(swimlanes[1]).toHaveAccessibleName(/DRH/);
  });

  it("renderiza sequência linear sem swimlanes quando viewMode=linear", () => {
    render(<FlowViewer flow={flow} viewMode="linear" />);

    expect(
      screen.getByRole("list", { name: /Etapas do fluxo em sequência linear/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: /raia/i }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText(/PROAD/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/DRH/).length).toBeGreaterThan(0);
  });

  it("renderiza modo tabela com colunas e sem marcadores de fluxo", () => {
    render(<FlowViewer flow={flow} viewMode="table" />);

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Etapa/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Setor/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Responsável/i })).toBeInTheDocument();
    expect(screen.getByText(/3 etapas · 2 setores/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("separator", { name: /início do fluxo/i }),
    ).not.toBeInTheDocument();
  });

  it("exibe todos os steps em ordem global numérica", () => {
    render(<FlowViewer flow={flow} />);

    expect(
      screen.getByRole("article", { name: /Etapa 1:/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: /Etapa 2:/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: /Etapa 3:/i }),
    ).toBeInTheDocument();
  });

  it("ordena raias pela primeira aparição mesmo com payload embaralhado", () => {
    // Embaralha a ordem de entrada: DRH (2), PROAD (3), PROAD (1). Após a
    // ordenação por `order`, PROAD aparece primeiro (tem o step 1) e DRH
    // depois — o viewer não pode depender da ordem do array recebido.
    const shuffled: ProcessFullFlow = {
      process: flow.process,
      steps: [flow.steps[1]!, flow.steps[2]!, flow.steps[0]!],
    };
    render(<FlowViewer flow={shuffled} />);

    const swimlanes = screen.getAllByRole("group", { name: /raia/i });
    expect(swimlanes[0]).toHaveAccessibleName(/PROAD/);
    expect(swimlanes[1]).toHaveAccessibleName(/DRH/);
    // Todos os 3 steps continuam presentes com seu próprio order preservado.
    expect(
      screen.getByRole("button", { name: /Etapa 1:.*Autuar/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: /Etapa 2:.*Análise/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: /Etapa 3:.*Consolidar/i }),
    ).toBeInTheDocument();
  });

  it("propaga o click de um step para onSelectStep com o step correto", () => {
    const onSelectStep = vi.fn();
    render(<FlowViewer flow={flow} onSelectStep={onSelectStep} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /Ver detalhes da etapa 2: Análise/i,
      }),
    );

    expect(onSelectStep).toHaveBeenCalledTimes(1);
    expect(onSelectStep).toHaveBeenCalledWith(flow.steps[1]);
  });

  it("passa o statusControl renderizado para cada step via renderStatusControl", () => {
    render(
      <FlowViewer
        flow={flow}
        renderStatusControl={(step) => (
          <span data-testid={`status-${step.id}`}>status:{step.id}</span>
        )}
      />,
    );

    expect(screen.getByTestId("status-s1")).toBeInTheDocument();
    expect(screen.getByTestId("status-s2")).toBeInTheDocument();
    expect(screen.getByTestId("status-s3")).toBeInTheDocument();
  });

  it("renderiza marcadores de início e fim do fluxo", () => {
    render(<FlowViewer flow={flow} />);

    expect(
      screen.getByRole("separator", { name: /início do fluxo/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("separator", { name: /fim do fluxo/i }),
    ).toBeInTheDocument();
  });
});

describe("<FlowViewer /> — decisões e retornos", () => {
  // s2 decide entre seguir para s3 ou voltar para s1; s3 é condicional.
  const flowWithRoutes: ProcessFullFlow = {
    ...flow,
    steps: flow.steps.map((step) => {
      if (step.id === "s2") {
        return {
          ...step,
          routes: [
            { label: "Conforme", target_step_id: "s3" },
            { label: "Não conforme", target_step_id: "s1" },
          ],
        };
      }
      if (step.id === "s3") return { ...step, is_conditional: true };
      return step;
    }),
  };

  it.each(["swimlane", "linear", "table"] as const)(
    "mostra o bloco de decisão com o destino (número e setor) em %s",
    (viewMode) => {
      render(<FlowViewer flow={flowWithRoutes} viewMode={viewMode} />);

      expect(screen.getByText("Decisão")).toBeInTheDocument();
      expect(
        screen.getByRole("button", {
          name: /Conforme: ir para a etapa 3, Consolidar parecer \(PROAD\)/i,
        }),
      ).toHaveTextContent("→ Etapa 03· PROAD");
      expect(
        screen.getByRole("button", { name: /Não conforme: ir para a etapa 1/i }),
      ).toBeInTheDocument();
      expect(screen.getByText("Condicional")).toBeInTheDocument();
    },
  );

  it("clicar no destino destaca a etapa de destino", () => {
    render(<FlowViewer flow={flowWithRoutes} />);
    const target = screen.getByRole("article", {
      name: /Etapa 1: Autuar processo no SIPAC/i,
    });
    expect(target.className).not.toMatch(/ring-primary/);

    fireEvent.click(
      screen.getByRole("button", { name: /Não conforme: ir para a etapa 1/i }),
    );

    expect(target.className).toMatch(/ring-primary/);
  });

  it("ignora saída cujo destino não está no fluxo", () => {
    const broken: ProcessFullFlow = {
      ...flow,
      steps: flow.steps.map((step) =>
        step.id === "s1"
          ? { ...step, routes: [{ label: "Fantasma", target_step_id: "nao-existe" }] }
          : step,
      ),
    };
    render(<FlowViewer flow={broken} />);

    expect(screen.queryByText("Fantasma")).not.toBeInTheDocument();
    expect(screen.queryByText("Próximo passo")).not.toBeInTheDocument();
  });
});
