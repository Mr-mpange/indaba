# MTC Global Trade Operations Platform

The MTC Global platform is a Tanzania–China trade and business-operations workspace. It brings customer requests, sourcing, suppliers, procurement, payments, warehouse enquiries, shipments, documents, messaging, AI assistance, and administration into one connected frontend.

## Purpose

MTC Global helps businesses coordinate:

- Product sourcing and supplier quotations from China
- Customer and order management
- Supplier payments, receipt verification, and RMB exchange requests
- Warehouse discovery and enquiries in China
- Shipment records, status updates, and supporting documents
- AI-assisted sourcing and operational communication

## Architecture

- **Frontend:** React, TypeScript, Vite, TanStack Router, and Tailwind CSS
- **Backend:** NestJS REST API in `/Users/user/Documents/indaba`
- **Database:** PostgreSQL through Prisma
- **Local supporting services:** Redis and MinIO via Docker Compose
- **API base URL:** `VITE_MTC_API_URL`, defaulting to `http://localhost:3000/api/v1`

The frontend uses the backend API for operational data. It does not use mocked dashboard, sourcing, payment, warehouse, shipment, messaging, or administration records.

## Main routes

The application includes routes for:

`/website`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/sourcing`, `/suppliers`, `/customers`, `/procurement`, `/quotations`, `/warehouses`, `/shipments`, `/payments`, `/verification`, `/exchange`, `/messages`, `/documents`, `/copilot`, `/analytics`, `/reports`, `/notifications`, `/users`, `/integrations`, `/ai-usage`, `/security`, `/settings`, and `/support`.

## Frontend development

```sh
npm install
npm run dev
```

The development server normally runs at `http://localhost:5173`.

Configure the API when needed:

```sh
VITE_MTC_API_URL=http://localhost:3000/api/v1 npm run dev
```

## Backend development

From `/Users/user/Documents/indaba`:

### Option A: Docker services

```sh
docker compose up -d postgres redis minio
npm install
npm run prisma:generate
npm run prisma:deploy
npm run start:dev
```

The Docker database uses:

```text
DATABASE_URL=postgresql://mtc:mtc@localhost:5433/mtc_global?schema=public
```

### Option B: Installed PostgreSQL without Docker

Docker is not required for PostgreSQL. Start the local PostgreSQL service and create the MTC database and user:

```sh
brew services start postgresql@18
psql postgres
```

Run this SQL inside `psql`:

```sql
CREATE USER mtc WITH PASSWORD 'mtc';
CREATE DATABASE mtc_global OWNER mtc;
\q
```

Set the backend `.env` connection to the local database:

```text
DATABASE_URL=postgresql://mtc:mtc@localhost:5433/mtc_global?schema=public
```

Then run the same Prisma and backend commands:

```sh
npm run prisma:generate
npm run prisma:deploy
npm run start:dev
```

If the `mtc` role or database already exists, do not run the `CREATE` statements again. Use `ALTER USER mtc WITH PASSWORD 'mtc';` when the password needs to be aligned with `DATABASE_URL`.

Redis and MinIO are also used by some backend features. Run them with Docker, or provide equivalent local service URLs in `.env` before testing queues, file uploads, and document storage.

The backend API normally runs at `http://localhost:3000`.

## Verification

Frontend checks:

```sh
npm run build
npm test
```

The frontend route smoke test covers every route listed above. Authentication, protected API responses, and data mutations require the backend services and a configured test account.

## Current local database note

Use exactly one PostgreSQL service on port `5432` at a time: either the Docker container or the installed PostgreSQL service. After changing database providers, run `npm run prisma:deploy` before starting the API. Keep the Prisma schema and migration history in sync when making future database changes.
