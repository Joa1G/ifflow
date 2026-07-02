# ============================================================
# IFFLOW Backend — Dockerfile multi-stage
# ============================================================
# Build: docker build -t ifflow-backend .
# Run:   docker run -p 8000:8000 --env-file ../../.env ifflow-backend
# ============================================================

# --- Stage 1: build (instala dependências) ---
FROM python:3.12-slim AS builder

WORKDIR /build

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

COPY pyproject.toml uv.lock ./

RUN uv sync --frozen --no-dev --no-install-project

COPY app/ app/

# --- Stage 2: runtime (imagem final enxuta) ---
FROM python:3.12-slim AS runtime

WORKDIR /app

RUN addgroup --system app && adduser --system --ingroup app app

COPY --from=builder /build/.venv /app/.venv
COPY --from=builder /build/app /app/app

# Alembic precisa estar disponível para migrations no deploy
COPY alembic/ /app/alembic/
COPY alembic.ini /app/alembic.ini

ENV PATH="/app/.venv/bin:$PATH"

USER app

EXPOSE 8000

# --proxy-headers + --forwarded-allow-ips: em producao o backend fica atras do
# reverse proxy da plataforma (Railway/Render), que injeta X-Forwarded-For. Sem
# confiar nesse header, get_remote_address (slowapi) enxerga o IP do proxy para
# TODOS os clientes e o rate limit por IP vira um balde unico global (nao isola
# atacante e ainda gera DoS auto-infligido no login). "*" confia no proxy da
# plataforma, que sobrescreve o XFF de entrada. Restrinja ao CIDR do proxy se a
# plataforma expor esse dado.
#
# --workers 1: o rate limit (slowapi) guarda os contadores em memoria do
# processo. Com mais de um worker/instancia o limite multiplicaria e reiniciaria
# a cada restart, enfraquecendo a protecao de brute-force. No piloto rodamos
# processo unico (ver ADR-016); manter instancias=1 tambem na plataforma de
# deploy. Migrar para Redis (storage_uri do slowapi) quando precisar escalar.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--workers", "1"]
