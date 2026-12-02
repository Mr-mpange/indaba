# Production readiness and limitations

## Implemented foundation

NestJS API bootstrap, Prisma schema, tenant-aware identity/RBAC primitives, sourcing state transitions, receipt/reconciliation invariants, audit/outbox records, OpenAPI generation, Docker local dependencies, and FastAPI AI boundary.

Platform administration is separated from tenant administration with the `User.platformAdmin` flag, `PlatformAdminGuard`, and `/api/v1/platform/organisations` plus `/api/v1/platform/users` endpoints. Authorised operators can activate the flag through the controlled `PLATFORM_ADMIN_EMAILS` seed configuration; tenant roles cannot reach platform routes merely by holding `*` permissions.

## Awaiting external credentials or adapters

S3/MinIO signed URLs, banks/mobile money/Alipay/WeChat Pay, FX, logistics carriers, email/SMS/WhatsApp, Redis/BullMQ worker runtime, OpenTelemetry, Prometheus/Grafana and CI deployment environments. The AI service has local OCR plus OpenAI-compatible/LM Studio and Ollama chat/embedding boundaries, but runtime verification requires Python dependencies, Tesseract data, or configured provider credentials.

## Implemented but runtime-unverified

Customer lifecycle CRM, supplier verification/catalogue workflows, quotation approval and purchase orders, warehouse booking, shipment tracking lifecycle, membership-aware messaging including authenticated WebSocket transport, accounting ledger/invoices/expenses, subscriptions, tenant analytics, queued JSON/CSV report exports, document retrieval/embeddings boundaries, Copilot including SSE streaming, provider administration, notification outbox fan-out, password recovery, encrypted TOTP MFA and tenant administration are implemented in the backend. Database migrations, provider-backed inference, external delivery and live WebSocket runtime verification remain unverified or pending; MFA enrollment and recovery delivery still require live runtime verification.

These areas are intentionally not represented as successful or connected. Production activation requires security review, regulatory/legal review for financial flows, provider credentials, real transaction datasets and restore/load testing. The 30-case evaluation harness is present, but no accuracy result is claimed until authorised receipt files are loaded and the AI service is reachable.
