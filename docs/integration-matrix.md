# Frontend-to-backend integration matrix

The frontend was not included in the supplied backend workspace. This is the initial contract matrix for the backend endpoints; populate the route column when the frontend repository is provided.

| Frontend area | API contract | Persistence | Permission/business rule | Status |
|---|---|---|---|---|
| Auth/register/login | `POST /api/v1/auth/register`, `POST /api/v1/auth/login` | users, organisations, memberships, roles, sessions | Argon2id; tenant membership in token | Implemented |
| Organisation context | `GET /api/v1/organisations/current` | organisations, memberships | JWT + membership-derived tenant | Implemented |
| Sourcing | `GET/POST /api/v1/sourcing-requests`, `GET /:id`, `PATCH /:id/status` | sourcing requests, activities, products | Server-side transition graph; tenant filter | Implemented |
| Private documents | `POST /api/v1/documents/register`, `GET /api/v1/documents/:id/download`, `POST /api/v1/documents/:id/index`, `GET /api/v1/documents/search` | documents, chunks | Tenant authorization, private object-key validation, source references | Implemented; storage/embedding runtime pending |
| Payment receipts | `POST /api/v1/payment-receipts/upload`, `GET /api/v1/payment-receipts`, `GET /:id`, `POST /:id/process`, `POST /:id/review` | receipts, documents, audit, outbox | Cannot approve without trusted allocation; private upload and reviewer separation | Implemented |
| Trusted transactions | `POST /api/v1/reconciliation/transactions` | trusted transactions | Idempotent source/reference uniqueness | Implemented |
| Reconciliation | `POST /api/v1/reconciliation/transactions`, `POST /api/v1/reconciliation/transactions/:id/allocate` | trusted transactions, receipt allocations | Idempotent import, conflicting-duplicate rejection, serializable allocation and tenant checks | Implemented; live DB verification pending |
| Provider settlement webhooks | `POST /api/v1/integration-webhooks/:id` | integration sync runs, supplier payments, exchange requests, audit and outbox | HMAC verification, replay protection, APPROVED-state gate, provider reference and settlement history; unknown adapters remain awaiting activation | Implemented; authorized provider verification pending |
| AI receipt extraction | `POST /v1/receipt-extraction` AI service | AI result owned by core API | Extraction is never authoritative | Boundary implemented |
| Suppliers, warehouses, logistics, messaging, reports | Versioned REST contracts | Supplier/procurement, booking, shipment, conversation, analytics modules | No fake data returned; provider boundaries explicit | Implemented but runtime-unverified |
