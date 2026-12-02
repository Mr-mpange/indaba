#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

log() { printf '\n[mtc] %s\n' "$*"; }
fail() { printf '\n[mtc] ERROR: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "Missing dependency: $1"; }
wait_http() { local url="$1"; local i; for i in $(seq 1 30); do curl -fsS "$url" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }

need node; need npm; need npx; need docker; need curl; need python3
docker info >/dev/null 2>&1 || fail "Docker Desktop is not running or this terminal cannot access the Docker socket. Open Docker Desktop and rerun from a normal macOS Terminal."

if [[ ! -f .env ]]; then cp .env.example .env; log "Created .env from .env.example; review secrets before production use."; fi
set -a; source .env; set +a

log "Installing Node dependencies"
npm install --no-audit --no-fund

log "Starting PostgreSQL, Redis, MinIO and the AI container"
docker compose up -d postgres redis minio ai-service

for i in $(seq 1 30); do
  docker compose exec -T postgres pg_isready -U "${POSTGRES_USER:-mtc}" -d "${POSTGRES_DB:-mtc_global}" >/dev/null 2>&1 && break
  [[ "$i" == 30 ]] && fail "PostgreSQL did not become ready"
  sleep 2
done

log "Generating Prisma client and applying migrations"
npx prisma generate
npx prisma migrate deploy

log "Checking OCR installation"
if command -v tesseract >/dev/null 2>&1; then
  langs="$(tesseract --list-langs 2>/dev/null || true)"
  for lang in eng swa chi_sim; do
    grep -qx "$lang" <<<"$langs" || log "WARNING: OCR language pack missing: $lang"
  done
else
  log "WARNING: Tesseract is not installed; hosted vision provider is required for structured extraction."
fi

if [[ ! -x .venv-ai/bin/python ]]; then python3 -m venv .venv-ai; fi
.venv-ai/bin/pip install -r ai-service/requirements.txt

log "Starting core API"
npm run build
mkdir -p .runtime
if [[ -f .runtime/api.pid ]] && kill -0 "$(cat .runtime/api.pid)" 2>/dev/null; then :; else
  npm run start:prod >.runtime/api.log 2>&1 & echo $! >.runtime/api.pid
fi

if wait_http "http://127.0.0.1:8000/health"; then
  log "Using the AI service exposed by Docker Compose"
elif [[ -f .runtime/ai.pid ]] && kill -0 "$(cat .runtime/ai.pid)" 2>/dev/null; then
  :
else
  log "Docker AI service is unavailable; starting the host AI service"
  .venv-ai/bin/uvicorn ai-service.app.main:app --host 127.0.0.1 --port 8000 >.runtime/ai.log 2>&1 & echo $! >.runtime/ai.pid
fi

wait_http "http://127.0.0.1:${PORT:-3000}/api/v1/health" || fail "Core API health check failed; inspect .runtime/api.log"
wait_http "http://127.0.0.1:8000/health" || fail "AI service health check failed; inspect .runtime/ai.log"

if [[ -n "${FRONTEND_DIR:-}" && -f "${FRONTEND_DIR}/package.json" ]]; then
  log "Starting frontend from ${FRONTEND_DIR}"
  (cd "$FRONTEND_DIR" && npm install --no-audit --no-fund && npm run dev) >.runtime/frontend.log 2>&1 & echo $! >.runtime/frontend.pid
else
  log "Frontend not started: set FRONTEND_DIR to the existing frontend project path."
fi

log "Runtime activation completed; API and AI health checks passed."
docker compose ps
