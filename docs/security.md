# Security controls

- Passwords use Argon2id; access tokens are short-lived and refresh tokens are stored as SHA-256 hashes.
- All tenant-owned reads and writes include `organisationId` predicates derived from verified JWT membership.
- Monetary values use integer minor units or Prisma Decimal fields; no floating-point financial arithmetic is used.
- Receipt approval requires a trusted transaction allocation. OCR and AI outputs are untrusted evidence only.
- Audit events and outbox events are written in the same database transaction as critical state changes.
- The FastAPI AI service exposes health separately but fails closed on all inference endpoints unless `AI_SERVICE_TOKEN` is configured and presented; provider calls reject private/metadata targets and redirects.
- Helmet, strict validation, CORS allowlisting and private document object-key contracts are enabled.
- Production still requires HTTPS, secret management, malware scanning, rate limits, CSRF protection for cookie auth, database RLS review, dependency scanning and external-provider webhook signature verification.
