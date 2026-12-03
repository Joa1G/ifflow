# CONTRACTS.md — apps/backend

Este documento é a **fonte da verdade** para formatos de request/response. Em caso de discordância entre código e este documento, este documento manda — ajuste o código.

O FastAPI gera o OpenAPI automaticamente em `/openapi.json` e uma UI em `/docs`. **Mantenha os schemas Pydantic alinhados com este documento**, porque o frontend gera tipos TypeScript a partir do OpenAPI gerado.

## Formato geral

- Todas as respostas de sucesso retornam o objeto diretamente (sem envelope `{"data": ...}`).
- Todas as respostas de erro seguem o formato do `ErrorResponse` abaixo.
- Todos os timestamps são ISO 8601 em UTC.
- Todos os IDs são UUIDs v4 em string.

## Schema de erro

```json
{
  "error": {
    "code": "UPPER_SNAKE_CASE",
    "message": "Mensagem legível em português",
    "details": {}
  }
}
```

## Códigos de erro padrão

| Código | HTTP | Quando usar |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Input falhou validação de schema |
| `INVALID_CREDENTIALS` | 401 | Login com email/senha errados |
| `UNAUTHENTICATED` | 401 | Sem token ou token expirado |
| `INVALID_TOKEN` | 401 | Token malformado ou assinatura inválida |
| `ACCOUNT_PENDING` | 403 | Cadastro ainda não aprovado pelo admin |
| `ACCOUNT_REJECTED` | 403 | Cadastro rejeitado pelo admin |
| `FORBIDDEN` | 403 | Usuário autenticado mas sem permissão |
| `PROCESS_NOT_OWNED` | 403 | USER tentando alterar processo de outro autor |
| `PROCESS_ARCHIVE_REQUIRES_ADMIN` | 403 | USER tentando arquivar processo PUBLISHED (precisa admin) |
| `NOT_FOUND` | 404 | Recurso inexistente |
| `PROCESS_NOT_FOUND` | 404 | Processo inexistente |
| `STEP_NOT_FOUND` | 404 | Etapa inexistente ou fora do processo do path |
| `RESOURCE_NOT_FOUND` | 404 | Recurso inexistente ou fora do step do path |
| `SECTOR_NOT_FOUND` | 404 | Setor referenciado não existe |
| `INVALID_STEP_ROUTE` | 400 | Saída de etapa aponta para a própria etapa ou para uma etapa que não existe neste processo. `details.invalid_target_step_ids` lista os destinos inválidos |
| `EMAIL_ALREADY_EXISTS` | 409 | Email já cadastrado |
| `PROCESS_NOT_EDITABLE` | 409 | Processo está ARCHIVED — não aceita mais mutação |
| `PROCESS_LOCKED_IN_REVIEW` | 409 | Processo em IN_REVIEW — autor precisa fazer `withdraw` antes de editar |
| `PROCESS_ALREADY_ARCHIVED` | 409 | Tentativa de arquivar processo já ARCHIVED |
| `INVALID_STATE_TRANSITION` | 409 | Transição de status inválida (ex: aprovar DRAFT direto) |
| `PROCESS_NOT_PUBLISHED` | 409 | Tentativa de propor edição em processo que não é PUBLISHED |
| `PROCESS_HAS_PENDING_PROPOSAL` | 409 | Mutação no original bloqueada porque existe proposta de edição em DRAFT/IN_REVIEW (ver B-30). `details.proposal_id` aponta para a proposta |
| `PROPOSAL_BASE_NOT_PUBLISHED` | 409 | Submit/approve de proposta cuja versão publicada base deixou de estar PUBLISHED |
| `INVALID_EMAIL_DOMAIN` | 400 | Email não é @ifam.edu.br |
| `WEAK_PASSWORD` | 400 | Senha não atende requisitos |
| `RATE_LIMITED` | 429 | Muitas tentativas |
| `INTERNAL_ERROR` | 500 | Bug no servidor |

## Endpoints — Autenticação

### POST /auth/register

Cria um novo cadastro em status `PENDING`. NÃO faz login automático.

**Request:**
```json
{
  "name": "João da Silva",
  "email": "joao.silva@ifam.edu.br",
  "siape": "1234567",
  "sector": "PROAD",
  "password": "minhasenha123",
  "password_confirmation": "minhasenha123"
}
```

**Validações:**
- `email` deve terminar em `@ifam.edu.br` → erro `INVALID_EMAIL_DOMAIN`
- `email` não pode estar cadastrado → erro `EMAIL_ALREADY_EXISTS`
- `password` mínimo 8 caracteres → erro `WEAK_PASSWORD`
- `password == password_confirmation` → erro `VALIDATION_ERROR`
- `siape` não é validado além de ser string não vazia no MVP

**Response 201:**
```json
{
  "id": "uuid",
  "name": "João da Silva",
  "email": "joao.silva@ifam.edu.br",
  "status": "PENDING",
  "message": "Cadastro recebido. Aguarde aprovação do administrador."
}
```

### POST /auth/login

**Request:**
```json
{
  "email": "joao.silva@ifam.edu.br",
  "password": "minhasenha123"
}
```

**Validações:**
- Credenciais corretas → erro `INVALID_CREDENTIALS` (NÃO diferenciar "email não existe" de "senha errada" — mesma mensagem)
- Status do usuário `PENDING` → erro `ACCOUNT_PENDING`
- Status do usuário `REJECTED` → erro `ACCOUNT_REJECTED`

**Response 200:**
```json
{
  "access_token": "eyJhbGc...",
  "token_type": "bearer",
  "expires_in": 86400,
  "user": {
    "id": "uuid",
    "name": "João da Silva",
    "email": "joao.silva@ifam.edu.br",
    "role": "USER",
    "sector": "PROAD"
  }
}
```

**Rate limit:** 5 tentativas/min por IP.

### POST /auth/logout

Apenas limpa o estado do frontend. No backend, o token continua válido até expirar — no MVP não implementamos blacklist de token. Documentar isso nos comentários.

**Response 204:** (sem corpo)

### GET /auth/me

Requer autenticação.

**Response 200:**
```json
{
  "id": "uuid",
  "name": "João da Silva",
  "email": "joao.silva@ifam.edu.br",
  "siape": "1234567",
  "sector": "PROAD",
  "role": "USER",
  "status": "APPROVED",
  "created_at": "2026-04-15T10:30:00Z"
}
```

### POST /auth/request-password-reset

**Request:**
```json
{ "email": "joao.silva@ifam.edu.br" }
```

**Comportamento:**
- Sempre retorna 200, mesmo se o email não existir (não vazar existência de conta).
- Se o email existe e está APROVADO, envia email com link contendo token temporário (válido por 1h).
- Token é armazenado em tabela `password_reset_tokens` com hash (não salvar o token em plaintext).

**Response 200:**
```json
{ "message": "Se o email estiver cadastrado, um link de redefinição foi enviado." }
```

**Rate limit:** 3 tentativas/hora por IP.

### POST /auth/reset-password

**Request:**
```json
{
  "token": "token-recebido-por-email",
  "new_password": "novasenha123",
  "new_password_confirmation": "novasenha123"
}
```

**Response 204:** (sem corpo)

## Endpoints — Gerenciamento de Usuários (Admin)

Todos exigem role `ADMIN` ou `SUPER_ADMIN`.

### GET /admin/users/pending

Lista todos os cadastros pendentes.

**Response 200:**
```json
{
  "users": [
    {
      "id": "uuid",
      "name": "...",
      "email": "...",
      "siape": "...",
      "sector": "...",
      "created_at": "..."
    }
  ],
  "total": 3
}
```

### POST /admin/users/{user_id}/approve

**Response 200:**
```json
{
  "id": "uuid",
  "status": "APPROVED"
}
```

**Side effect:** envia email ao usuário avisando que foi aprovado.

### POST /admin/users/{user_id}/reject

**Request:**
```json
{ "reason": "Motivo opcional" }
```

**Response 200:**
```json
{
  "id": "uuid",
  "status": "REJECTED"
}
```

### GET /super-admin/users

Lista todos os usuários com status `APPROVED` com suas roles atuais. Usado
pela tela de gestão de papéis (F-24). Ordenação alfabética por `name`.

Exige role `SUPER_ADMIN` apenas. ADMIN e USER recebem 403 `FORBIDDEN`.

**Response 200:**
```json
{
  "users": [
    {
      "id": "uuid",
      "name": "Amanda Servidora",
      "email": "amanda@ifam.edu.br",
      "siape": "1234567",
      "sector": "PROAD",
      "role": "USER",
      "created_at": "2026-04-20T10:00:00Z"
    }
  ],
  "total": 1
}
```

Não retorna usuários `PENDING` ou `REJECTED` — moderação desses é feita em
`GET /admin/users/pending`. Não expõe `password_hash` nem `updated_at`.

### POST /super-admin/users/{user_id}/promote

Exige role `SUPER_ADMIN`. Promove um USER para ADMIN.

**Response 200:**
```json
{
  "id": "uuid",
  "role": "ADMIN"
}
```

### POST /super-admin/users/{user_id}/demote

Exige role `SUPER_ADMIN`. Rebaixa um ADMIN para USER. Não permite rebaixar a si mesmo.

## Endpoints — Setores

### GET /sectors

Lista os setores institucionais cadastrados, em ordem alfabética por `name`.
Usado pelo editor admin de processos (F-22) para popular o Select de
`sector_id` em cada etapa, e pelo fluxograma público para renderizar as
swimlanes com o nome completo + sigla.

**Autenticação:** exige token válido (qualquer role — USER, ADMIN ou
SUPER_ADMIN). Não é informação sensível dentro do portal.

**Response 200:**
```json
{
  "sectors": [
    {
      "id": "uuid",
      "name": "Diretoria de Administração e Planejamento",
      "acronym": "DAP"
    },
    {
      "id": "uuid",
      "name": "Pró-Reitoria de Administração",
      "acronym": "PROAD"
    }
  ],
  "total": 2
}
```

O catálogo é gerenciado via seed (`python -m app.scripts.seed_sectors`),
não há endpoint de create/update/delete no MVP. Seed é idempotente por
`acronym` — reexecutar não duplica registros.

## Endpoints — Processos (público)

### GET /processes

Lista processos publicados. Público (não exige auth).

**Query params:**
- `search`: busca em título, descrição curta, categoria (case-insensitive)
- `category`: filtro por categoria

**Response 200:**
```json
{
  "processes": [
    {
      "id": "uuid",
      "title": "Solicitação de Capacitação",
      "short_description": "...",
      "category": "RH",
      "estimated_time": "30 a 45 dias",
      "step_count": 12,
      "access_count": 45
    }
  ],
  "total": 8
}
```

### GET /processes/{process_id}

Retorna detalhes básicos do processo, SEM o fluxo. Público.

Incrementa `access_count` em 1.

**Response 200:**
```json
{
  "id": "uuid",
  "title": "...",
  "short_description": "...",
  "full_description": "...",
  "category": "RH",
  "estimated_time": "30 a 45 dias",
  "requirements": ["Ser servidor efetivo", "Ter chefia imediata"],
  "step_count": 12,
  "access_count": 46
}
```

### GET /processes/{process_id}/flow

Retorna o fluxo completo com etapas, setores e recursos. **Exige autenticação.**

**Response 200:**
```json
{
  "process": { "id": "uuid", "title": "..." },
  "steps": [
    {
      "id": "uuid",
      "order": 1,
      "sector": { "id": "uuid", "name": "Gabinete PROAD", "acronym": "PROAD" },
      "title": "Preencher formulário de solicitação",
      "description": "...",
      "responsible": "Solicitante",
      "estimated_time": "1 dia",
      "is_conditional": false,
      "routes": [
        { "label": "Conforme", "target_step_id": "uuid" },
        { "label": "Não conforme", "target_step_id": "uuid" }
      ],
      "resources": [
        {
          "id": "uuid",
          "type": "DOCUMENT",
          "title": "Formulário de Solicitação",
          "url": "https://..."
        },
        {
          "id": "uuid",
          "type": "LEGAL_BASIS",
          "title": "Lei nº 8.112/1990, Art. 87",
          "url": null,
          "content": "..."
        }
      ]
    }
  ]
}
```

## Endpoints — Progresso do usuário

Todos exigem autenticação.

### GET /progress/{process_id}

Retorna o progresso do usuário autenticado naquele processo. Se não existir, cria automaticamente com todas as etapas em `PENDING` e retorna.

**Response 200:**
```json
{
  "id": "uuid",
  "process_id": "uuid",
  "step_statuses": {
    "step-uuid-1": "COMPLETED",
    "step-uuid-2": "IN_PROGRESS",
    "step-uuid-3": "PENDING"
  },
  "last_updated": "2026-04-15T10:30:00Z"
}
```

### PATCH /progress/{process_id}/steps/{step_id}

**Request:**
```json
{ "status": "COMPLETED" }
```

**Validações:**
- `status` ∈ {`PENDING`, `IN_PROGRESS`, `COMPLETED`}
- `step_id` deve pertencer a `process_id` → erro `VALIDATION_ERROR`

**Response 200:** retorna o UserProgress completo atualizado.

## Endpoints — Gestão de Processos (autor + admin)

Refatoração `feat/user-can-create-processes`: qualquer USER autenticado cria/edita seus próprios processos. Admin tem override (edita/arquiva qualquer processo) e é o único que aprova (`POST /admin/processes/{id}/approve`).

A regra geral é "**autor ou admin**": o `created_by` (gravado a partir do JWT na criação) determina ownership. Service eleva `PROCESS_NOT_OWNED` (403) quando um USER tenta tocar processo alheio.

### POST /processes
Cria um processo em `DRAFT`. `created_by` vem do JWT (campo no body é ignorado por mass assignment). Permissão: USER+.

### GET /processes/mine
Lista processos cujo `created_by` é o usuário autenticado. Aceita query params `status_filter` e `category`. Permissão: USER+.

### GET /processes/{process_id}/management
Visão completa (`ProcessAdminView`) para o autor ou admin gerenciar o processo. Diferente de `GET /processes/{id}` (público, só PUBLISHED), retorna qualquer status. Permissão: autor ou admin.

### PATCH /processes/{process_id}
Edita campos do processo. Bloqueia se status=`ARCHIVED` (409 `PROCESS_NOT_EDITABLE`) ou `IN_REVIEW` (409 `PROCESS_LOCKED_IN_REVIEW` — autor precisa chamar `/withdraw` antes). Se o processo for um PUBLISHED com proposta de edição pendente apontando pra ele, bloqueia também com 409 `PROCESS_HAS_PENDING_PROPOSAL` (com `details.proposal_id`). Permissão: autor ou admin.

### DELETE /processes/{process_id}
Soft delete → status `ARCHIVED`. Autor pode em DRAFT/IN_REVIEW; admin pode em qualquer status. Autor tentando PUBLISHED recebe 403 `PROCESS_ARCHIVE_REQUIRES_ADMIN`. Já arquivado é 409 `PROCESS_ALREADY_ARCHIVED`. Original com proposta pendente é 409 `PROCESS_HAS_PENDING_PROPOSAL` (admin precisa resolver a proposta antes — ver B-30). Arquivar a proposta em si funciona normalmente e libera o slot de unique partial index para nova proposta.

### POST /processes/{process_id}/submit-for-review (DRAFT → IN_REVIEW)
Permissão: autor ou admin. Outro estado é 409 `INVALID_STATE_TRANSITION`. Se o processo for uma proposta de edição (`proposed_change_for` setado) cuja base não está mais `PUBLISHED`, retorna 409 `PROPOSAL_BASE_NOT_PUBLISHED`.

### POST /processes/{process_id}/propose-edit (PUBLISHED → cria proposta DRAFT)
Apenas o **autor original** pode chamar — admins editam o publicado direto via `PATCH /processes/{id}`. O backend cria (ou recupera, se já existir) uma proposta DRAFT clonando o processo: `proposed_change_for` aponta para o id do original, e cada step/resource recebe `cloned_from_step_id`/`cloned_from_resource_id` apontando para o item original (insumo do merge ID-preserving no approve).

**Regras:**
- Original deve estar `PUBLISHED` → 409 `PROCESS_NOT_PUBLISHED` caso contrário.
- Apenas o autor original (`created_by == requester`) → 403 `PROCESS_NOT_OWNED` para qualquer outro usuário (inclusive admins).
- Idempotente: a unique partial index em `processes.proposed_change_for` garante no máximo uma proposta pendente (DRAFT/IN_REVIEW) por original. Segunda chamada devolve a mesma proposta com 201.

**Response 201:** `ProcessAdminView` da proposta (status `DRAFT`, com `proposed_change_for` setado).

**Body:** vazio. `requester_id` vem do JWT.

### POST /processes/{process_id}/withdraw (IN_REVIEW → DRAFT)
Volta o processo para rascunho para o autor (ou admin) editar. Outro estado é 409. Permissão: autor ou admin.

### POST /processes/{process_id}/steps
### PATCH /processes/{process_id}/steps/{step_id}
### DELETE /processes/{process_id}/steps/{step_id}
### POST /processes/{process_id}/steps/{step_id}/resources
### DELETE /processes/{process_id}/steps/{step_id}/resources/{resource_id}
Mutações no fluxo seguem ownership do processo pai e exigem que o processo esteja editável (não ARCHIVED, não IN_REVIEW). IDOR é barrado (step_id precisa pertencer ao process_id, resource_id ao step_id; mismatch → 404). Permissão: autor ou admin.

**Etapas condicionais e saídas.** O body de criação/edição de etapa (e a resposta `FlowStepAdminView`) inclui:

| Campo | Tipo | Regra |
|---|---|---|
| `is_conditional` | bool, padrão `false` | A etapa só acontece em alguns casos (ex.: quando há pendências). Informativo. |
| `routes` | lista de `{label, target_step_id}`, padrão `[]`, máx. 5 | Saídas da etapa (decisões e retornos). Lista vazia = segue para a próxima na ordem. `label`: 1–100 caracteres. |

- `target_step_id` precisa ser uma etapa **do mesmo processo** e diferente da própria etapa; senão → 400 `INVALID_STEP_ROUTE`.
- No PATCH, `routes` substitui a lista inteira (`[]` limpa); omitir mantém. `null` em `is_conditional`/`routes` é ignorado.
- Ao apagar uma etapa, as saídas de outras etapas que apontavam para ela são removidas.
- Na proposta de edição (B-30), o clone e o merge da aprovação remapeiam os destinos para os ids corretos (da proposta e, depois, do original).

## Endpoints — Moderação (admin)

Restritos a `ADMIN` ou `SUPER_ADMIN`.

### GET /admin/processes
Lista TODOS os processos (qualquer autor, qualquer status). Aceita filtros `status` e `category`. Único lugar onde admin vê DRAFT/IN_REVIEW de outros autores.

### POST /admin/processes/{process_id}/approve (IN_REVIEW → PUBLISHED **ou** merge de proposta)
Dois caminhos:

1. **Aprovação comum** (target sem `proposed_change_for`): IN_REVIEW → PUBLISHED. Seta `approved_by` a partir do JWT. Outro estado é 409 `INVALID_STATE_TRANSITION`. Auto-aprovação (autor == aprovador) é permitida no MVP mas registra `WARNING` no log para auditoria.

2. **Aprovação de proposta** (target com `proposed_change_for` setado): aplica o **merge ID-preserving** (decisão 5B) no original — steps/resources com `cloned_from_*` apontando pra itens ainda existentes recebem update in-place (preserva id, progresso pessoal não reseta); itens novos da proposta viram inserts; itens do original sem correspondência viram delete. Em seguida, hard-deleta a proposta e atualiza `approved_by`/`updated_at` no original. **Resposta retorna o ORIGINAL atualizado**, não a proposta. Defesa em profundidade: se o original deixou de ser `PUBLISHED` entre criação e approve, retorna 409 `PROPOSAL_BASE_NOT_PUBLISHED`.

## Notas sobre o fluxo de aprovação de processos

- Processos começam em `DRAFT`. Autor (USER ou admin) edita livremente.
- Autor (ou admin) move para `IN_REVIEW` (`POST /processes/{id}/submit-for-review`).
- Em `IN_REVIEW`, edição direta é bloqueada — autor (ou admin) chama `POST /processes/{id}/withdraw` para voltar a `DRAFT`, edita, e re-submete.
- Admin aprova → `PUBLISHED` (`POST /admin/processes/{id}/approve`). Auto-aprovação permitida no MVP, mas com log de auditoria.
- Arquivamento (`ARCHIVED`) é terminal e esconde o processo da listagem pública (mas preserva o progresso dos usuários). Autor pode arquivar próprio DRAFT/IN_REVIEW; só admin arquiva PUBLISHED.

## Edição de processos PUBLISHED — proposta de edição (B-30)

Decisões fechadas em `WIP_PUBLISHED_PROCESS_EDIT.md`:

1. **Admin edita direto**: `PATCH /processes/{id}` em PUBLISHED é aplicado direto pelo backend (a UI destrava em F-27).
2. **Autor passa por proposta**: o autor original chama `POST /processes/{id}/propose-edit` que cria uma **sombra-draft** — um clone DRAFT com FK `proposed_change_for` apontando pro original. O autor edita a proposta como qualquer DRAFT (steps, resources, metadados), submete (`/submit-for-review`), e o admin aprova (merge no original) ou rejeita (arquiva a proposta).
3. **Workflow linear**: enquanto há proposta pendente (DRAFT/IN_REVIEW) apontando pro original, mutações no original (PATCH, DELETE, step/resource CRUD) retornam 409 `PROCESS_HAS_PENDING_PROPOSAL` com `details.proposal_id`. Admin precisa resolver a proposta antes (aprovar = merge, ou rejeitar via DELETE da proposta).
4. **No máximo uma proposta pendente por original**: garantido por unique partial index (`WHERE proposed_change_for IS NOT NULL`). Segunda chamada de `/propose-edit` devolve idempotente a mesma proposta. Arquivar a proposta limpa `proposed_change_for` e libera o slot.
5. **Merge ID-preserving (decisão 5B)**: steps clonados levam `cloned_from_step_id` apontando pra etapa do original. No approve, o backend usa esse campo pra decidir update in-place (preserva id, progresso pessoal `user_progress.step_statuses[step_id]` continua válido) vs insert (steps novos da proposta) vs delete (steps que sumiram da proposta). Mesma lógica para resources via `cloned_from_resource_id`.
6. **Defesa em profundidade**: o `submit-for-review` da proposta valida que o original ainda está PUBLISHED; o approve também (PROPOSAL_BASE_NOT_PUBLISHED). Caso contrário a proposta seria órfã.

`ProcessAdminView` expõe dois campos derivados desse fluxo:
- `proposed_change_for: UUID | null` — quando preenchido, este registro É uma proposta de edição apontando pro original.
- `pending_proposal_id: UUID | null` — campo computado (não existe no model). Quando preenchido, indica que existe uma proposta pendente apontando pra ESTE registro. Use para renderizar banner no editor admin do original ("Resolva a proposta pendente antes de editar").
