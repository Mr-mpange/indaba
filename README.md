# MTC Global Backend

Secure, tenant-aware backend foundation for the MTC Global Africa–China trade platform.

## Current implementation

- NestJS REST API under `/api/v1` with Swagger at `/docs`.
- Prisma/PostgreSQL persistence with tenant-owned records, immutable audit events and transactional outbox records.
- Argon2id authentication, short-lived JWT access tokens, rotating refresh-token hashes, MFA-ready identity fields and RBAC permissions.
- Sourcing requests with server-side state-transition validation.
- Payment receipt submission and verification workflows that require trusted transaction evidence; OCR/AI is never authoritative.
- Trusted transaction imports and idempotent reconciliation allocation constraints.
- Private document metadata and signed-download contract boundary.
- FastAPI AI service boundary with structured Pydantic schemas and no business-authority permissions.
- Docker Compose for PostgreSQL, Redis, MinIO and AI service.

External payment, banking, SMS, WhatsApp, logistics and AI provider integrations are intentionally disabled until credentials, contracts and regulatory approvals are supplied. No successful financial result is fabricated.

## Run locally

```bash
cp .env.example .env
docker compose up -d postgres redis minio
npm install
npx prisma generate
npx prisma migrate deploy
npm run start:dev
```

For the AI service, use a virtual environment or the Docker image:

```bash
python3 -m venv .venv-ai
.venv-ai/bin/pip install -r ai-service/requirements.txt
.venv-ai/bin/uvicorn ai-service.app.main:app --host 127.0.0.1 --port 8000
```

API: `http://localhost:3000/api/v1`; Swagger: `http://localhost:3000/docs`; AI service: `http://localhost:8000/docs`.

## Host activation when Docker is unavailable to the agent

Run these commands from a normal macOS Terminal with Docker Desktop open:

```bash
cd /Users/user/Documents/indaba
docker compose up -d postgres redis minio
cp .env.example .env
DATABASE_URL='postgresql://mtc:mtc@localhost:5433/mtc_global?schema=public' npx prisma migrate deploy
npm run start:dev
```

For OCR, install Tesseract and language data on the host, then verify `eng`, `swa` and `chi_sim` appear in `tesseract --list-langs`. If Swahili data is unavailable from the package manager, use a hosted vision provider through `AI_PROVIDER_URL` and `AI_PROVIDER_API_KEY`; the service will report provider failure rather than fabricate fields.

## Verification

```bash
npm run build
npm test
npm run contracts:verify
# Against an authorized disposable PostgreSQL-backed API runtime:
E2E_ALLOW_MUTATION=1 npm run test:e2e
```

For a repeatable disposable database, set `TEST_DATABASE_URL` and apply the checked-in migrations with `npm run test:db:setup`. Add `TEST_DB_SEED=1` to run the idempotent seed after migration. Missing or unreachable infrastructure is reported as `TEST_DB_BLOCKED` with exit code 2.

`npm run test:e2e` performs API-level health, authentication, tenant-context, protected-read and logout-revocation checks. If the API or disposable test database is unavailable, it exits with `E2E_BLOCKED` (exit code 2); that result must not be reported as a passing test.

See `docs/integration-matrix.md`, `docs/security.md` and `docs/production-readiness.md` for scope, controls, and activation requirements.

Receipt evaluation uses `npm run evaluate:receipts`. It reports `null` metrics until authorised receipt files and a configured OCR/VLM provider are supplied; it never fabricates accuracy.

## WhatsApp trade automation

The backend WhatsApp workflow and Meta configuration are documented in [`docs/trade-automation.md`](docs/trade-automation.md). It contains the Meta callback path, environment map, encrypted setup flow, AI negotiation rules, collection webhook contract, business outcome APIs, and the exact Docker start and verification commands. The supplied Meta phone number and application IDs are configuration defaults; live connection, LLM inference, and payments require owner-provided secrets and a verified test recipient.

The complete OpenAPI contract is maintained in [`docs/openapi.json`](docs/openapi.json). Regenerate it with `npm run openapi:export`.
