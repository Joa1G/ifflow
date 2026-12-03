import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { __resetApiClientForTests } from "../../lib/api-client";
import { useAuthStore, wireAuthStoreToApiClient } from "../../stores/auth-store";
import { StepEditorDialog } from "./step-editor-dialog";

const BASE = "http://localhost:8000";
const PROCESS_ID = "11111111-1111-4111-8111-111111111111";
const SECTOR_ID = "22222222-2222-4222-8222-222222222222";

const sectorsPayload = {
  sectors: [{ id: SECTOR_ID, name: "PROAD", acronym: "PROAD" }],
  total: 1,
};

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());

let queryClient: QueryClient;

beforeEach(() => {
  localStorage.clear();
  useAuthStore.setState({ token: "t", user: null, isHydrating: false });
  __resetApiClientForTests();
  wireAuthStoreToApiClient();
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
});

afterEach(() => server.resetHandlers());

const EXISTING_STEP_ID = "33333333-3333-4333-8333-333333333333";
const existingStep = {
  id: EXISTING_STEP_ID,
  order: 1,
  sector: { id: SECTOR_ID, name: "PROAD", acronym: "PROAD" },
  title: "Receber o processo",
  description: "Recebe o processo do Protocolo.",
  responsible: "PROAD",
  estimated_time: "No mesmo dia",
  is_conditional: false,
  routes: [],
  resources: [],
};

function renderDialog(allSteps: (typeof existingStep)[] = []) {
  const onOpenChange = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <StepEditorDialog
        processId={PROCESS_ID}
        step={null}
        nextOrder={allSteps.length + 1}
        allSteps={allSteps}
        open
        onOpenChange={onOpenChange}
      />
    </QueryClientProvider>,
  );
  return { onOpenChange };
}

describe("<StepEditorDialog /> em modo create", () => {
  it("submete POST /processes/:id/steps com os campos preenchidos", async () => {
    let receivedBody: unknown = null;
    server.use(
      http.get(`${BASE}/sectors`, () => HttpResponse.json(sectorsPayload)),
      http.post(
        `${BASE}/processes/${PROCESS_ID}/steps`,
        async ({ request }) => {
          receivedBody = await request.json();
          return HttpResponse.json({});
        },
      ),
    );

    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();

    // Radix Select trigger é um <button role="combobox">; FormLabel
    // associa via htmlFor que não funciona para botões — então buscamos
    // pela posição: o 1º combobox é o setor, o 2º o tipo de etapa.
    await waitFor(() =>
      expect(screen.getAllByRole("combobox")[0]).not.toBeDisabled(),
    );
    await user.click(screen.getAllByRole("combobox")[0]!);
    await user.click(screen.getByRole("option", { name: /PROAD/i }));

    await user.type(screen.getByLabelText(/^Título$/i), "Autuar processo");
    await user.type(
      screen.getByLabelText(/Descrição/i),
      "Abertura do processo no SIPAC.",
    );
    await user.type(
      screen.getByLabelText(/Responsável/i),
      "Servidor interessado",
    );
    await user.type(screen.getByLabelText(/Tempo estimado/i), "1 dia");

    await user.click(screen.getByRole("button", { name: /Criar etapa/i }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(receivedBody).toMatchObject({
      sector_id: SECTOR_ID,
      order: 1,
      title: "Autuar processo",
      responsible: "Servidor interessado",
      is_conditional: false,
      routes: [],
    });
  });

  it("envia etapa condicional com uma saída para outra etapa", async () => {
    let receivedBody: unknown = null;
    server.use(
      http.get(`${BASE}/sectors`, () => HttpResponse.json(sectorsPayload)),
      http.post(
        `${BASE}/processes/${PROCESS_ID}/steps`,
        async ({ request }) => {
          receivedBody = await request.json();
          return HttpResponse.json({});
        },
      ),
    );

    const user = userEvent.setup();
    const { onOpenChange } = renderDialog([existingStep]);

    await waitFor(() =>
      expect(screen.getAllByRole("combobox")[0]).not.toBeDisabled(),
    );
    await user.click(screen.getAllByRole("combobox")[0]!);
    await user.click(screen.getByRole("option", { name: /PROAD — PROAD/i }));

    await user.type(screen.getByLabelText(/^Título$/i), "Devolver à PROAD");
    await user.type(
      screen.getByLabelText(/Descrição/i),
      "Envia o processo corrigido de volta.",
    );
    await user.type(screen.getByLabelText(/Responsável/i), "CGCC");
    await user.type(screen.getByLabelText(/Tempo estimado/i), "1 dia útil");

    // Tipo de etapa -> Condicional
    await user.click(screen.getAllByRole("combobox")[1]!);
    await user.click(screen.getByRole("option", { name: /Condicional/i }));

    // Adiciona uma saída: "Retorno" -> etapa 01
    await user.click(screen.getByRole("button", { name: /Adicionar saída/i }));
    await user.type(screen.getByLabelText(/Rótulo da saída 1/i), "Retorno");
    await user.click(screen.getAllByRole("combobox")[2]!);
    await user.click(
      screen.getByRole("option", { name: /01 · PROAD — Receber o processo/i }),
    );

    await user.click(screen.getByRole("button", { name: /Criar etapa/i }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(receivedBody).toMatchObject({
      is_conditional: true,
      routes: [{ label: "Retorno", target_step_id: EXISTING_STEP_ID }],
    });
  });

  it("desabilita 'Adicionar saída' quando não há outras etapas", async () => {
    server.use(
      http.get(`${BASE}/sectors`, () => HttpResponse.json(sectorsPayload)),
    );

    renderDialog([]);

    expect(
      screen.getByRole("button", { name: /Adicionar saída/i }),
    ).toBeDisabled();
    expect(
      screen.getByText(/Cadastre outras etapas para poder apontar saídas/i),
    ).toBeInTheDocument();
  });
});
