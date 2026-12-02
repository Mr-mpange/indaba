# Backend implementation matrix

Status is based on code and checks in this workspace, not on successful compilation alone.

| Module | API/persistence | Status | Evidence or blocker |
|---|---|---|---|
| Authentication/RBAC | Argon2 authentication, tenant memberships/roles, organisation-bound sessions, membership-scoped active/suspended/disabled status, JWT guard, rotating refresh-token endpoint, awaited session persistence, revocation-aware authorization and current-role permission checks, privacy-preserving password-reset requests with hashed expiring one-time tokens, transactional reset and session/refresh-token revocation, plus encrypted TOTP enrollment, bounded-clock verification, MFA login challenge, single-use recovery codes and security events | IMPLEMENTED BUT UNTESTED | Guard, password-recovery, MFA and membership-status unit tests pass; live DB/auth, email delivery and MFA enrollment integration tests unavailable |
| Customer CRM | `crm.view`-gated tenant-scoped paginated/searchable status/segment/account-manager-filtered list/details/summary reads with totals and bounded page size, onboarding forced through `PROSPECT`, verification gate, guarded lifecycle states, audited contacts/addresses/activity timeline, segmentation, validated account-manager assignment and unassignment with active-membership checks and history, service records, document attachment with document-level restricted-access filtering, and operational summary with currency-grouped invoiced and approved-expense totals | IMPLEMENTED BUT UNTESTED | Database runtime unavailable; executable e2e workflow now covers onboarding, history, verification-gated activation and summary, but cannot run without the runtime |
| Suppliers | `suppliers.view`-gated tenant-scoped paginated/searchable/status/country-filtered queues and supplier detail reads with totals and bounded page size, plus supplier verification/suspension lifecycle, required approved verification documents, restricted-document access checks for verification attachments and detail reads, verified-only catalogue publication and ranking, locations, validated performance dates/quality evidence, positive quantified disputes with supported currencies and audited `OPEN → RESOLVED/CANCELLED` transitions requiring resolution evidence, supplier history and explainable product ranking from actual same-currency pricing, verification, delivery, quality and historical evidence without fabricated ratings | IMPLEMENTED BUT UNTESTED | Database runtime unavailable; supplier workflow integration tests remain pending |
| Product sourcing | `sourcing.view`-gated bounded paginated/searchable status/currency-filtered tenant queue and detail reads with JSON-safe budget/quotation amounts, plus permission-gated creation/transition API, string-safe non-negative minor-unit budgets with currency validation, controlled invalid-transition errors, version-checked optimistic concurrency with serializable retries, and state machine | IMPLEMENTED BUT UNTESTED | Unit/transition checks pass; executable e2e workflow covers creation, detail, invalid-transition rejection and valid submission/review, but database runtime is unavailable |
| Procurement/quotations | `procurement.view`-gated paginated/filterable purchase-order and quotation queues with bounded page sizes, status/currency validation and JSON-safe totals, actual commercial comparison with string-safe recommendation totals restricted to submitted/approved quotations, sourcing-state guard before quotation creation, TZS/CNY/USD catalogue and quotation currency enforcement, positive catalogue prices/quotation totals/item prices, future quotation expiry validation, approval rejection for missing or expired quotes, quotation creation, negotiation-only revisions with versioned item replacement, decimal-string purchase-order totals, tenant-configurable currency/amount approval policies, approval gates, purchase-order issuance, pre-fulfilment amendments that reset approval, normalized and validated case-insensitive lifecycle transitions, and order lifecycle history | IMPLEMENTED BUT UNTESTED | Database runtime unavailable; external fulfilment/provider sync pending; transition normalization regression covered by procurement rules tests |
| Receipt intelligence | `payments.view`-gated paginated tenant and restricted-document-permission-scoped receipt queue with validated status/review-state/date-range/document-name filters and reviewer detail endpoint with extracted fields, risk indicators, allocation evidence, status history and processing-job state, plus private upload with failed-transaction object cleanup, storage-root containment, size/MIME/magic-byte validation, durable idempotent extraction job, storage-read, AI and final-persistence failure retry/dead-letter handling, synchronous and worker finalized-receipt processing guards, structured nested-field `amount_minor` extraction contract, extraction persistence, trusted-evidence review with controlled validation errors for missing or mismatched allocations, submitter/reviewer separation, pending-state review guard, bounded serializable review-conflict retries, configurable amount/currency approval policies applied to both extracted and allocation-derived evidence amounts, atomic Cash/AR journal posting before approval, deterministic references and amount/currency reconciliation, and persisted receipt-extraction AI success/failure telemetry including provider/model/tokens and explicit cost metadata when returned | IMPLEMENTED BUT UNTESTED | Payment evidence, lifecycle and retry-policy rules pass; AI/runtime unavailable; database migration/runtime not executed |
| Reconciliation | `reconciliation.view`-gated paginated/filterable trusted-transaction queue with JSON-safe allocation summaries and mutation responses plus `reconciliation.import`-gated trusted transaction import restricted to TZS/CNY/USD with non-empty identifiers, valid-date checking, decimal-string-to-BigInt monetary parsing, currency normalization, tenant scope, serializable partial allocation with bounded serialization-conflict retries, transaction/receipt currency and remaining-balance guards, extracted-receipt over-allocation protection, finalized-receipt protection, idempotent identical allocation retries, conflicting-retry rejection and allocation audit events | IMPLEMENTED BUT UNTESTED | Database unavailable; provider feeds awaiting activation |
| Supplier payments | `payments.view`-gated paginated/filterable tenant queue with bounded page size, validated status/currency filters, redacted beneficiary payloads and JSON-safe monetary output; authorized tenant-scoped detail with beneficiary and history; mutation responses also normalize monetary fields; plus decimal-string-to-BigInt request amounts restricted to TZS/CNY/USD, non-empty structured beneficiary-object validation, tenant-scoped unique idempotency keys and provider settlement-reference uniqueness, initial DRAFT history, separation-of-duties beneficiary verification with transactional audit/history, configurable currency/amount approval policies, submitter/approver separation, approval workflow, immutable status history, transactional audit and outbox events for creation/transitions, and HMAC-authenticated provider settlement confirmation with provider reference, settlement timestamp, idempotency, mandatory settlement actor/open-period/account prerequisites, balanced AP-to-cash journal posting, history, audit and outbox records | IMPLEMENTED BUT UNTESTED | Database/provider runtime unavailable; signed provider settlement not executed |
| RMB exchange | `payments.view`-gated paginated/filterable tenant queue with bounded page size, validated status/currency filters and JSON-safe monetary output, plus decimal-string-to-BigInt source/fee amounts restricted to TZS/CNY/USD, tenant-scoped unique idempotency keys and provider settlement-reference uniqueness, initial DRAFT history, validated three-letter currencies and positive decimal indicative rates, persisted tenant-scoped `ExchangeRate` quote records linked to each request with source/observation/expiry metadata, required future quote expiry, explicit authorized `POST /exchange-requests/:id/expire` transition after deadline, configurable source-currency/amount approval policies, requester/approver separation, expiry-aware approval workflow, immutable status history, transactional audit and outbox events for creation/transitions, and signed provider settlement application requiring actual source/target/fee/rate evidence, persisted `ExchangeSettlement` evidence, source/target currency clearing journals, provider reference and settlement timestamp | IMPLEMENTED BUT UNTESTED | Licensed provider required; database runtime unavailable |
| Warehouses | `warehouse.view`-gated bounded status-filtered booking queues and bounded approved-warehouse search with validated location filters, totals and JSON-safe area/pricing values, plus `warehouse.manage`-gated warehouse and availability administration with string-safe decimal capacity/minor-unit pricing and three-letter currency validation, audited non-overlapping schedules, facilities/pricing metadata, audited enquiries, grounded provider-assisted recommendations over persisted candidates with deterministic fallback and source references, booking requests, approval/cancellation history, schedule-fit validation across every booking segment, approved-warehouse guard and serializable capacity/overlap guards covering pending and approved reservations | IMPLEMENTED BUT UNTESTED | Schedule and monetary rules are unit-tested; database/runtime and AI provider unavailable; external warehouse feeds inactive |
| Logistics | `logistics.view`-gated bounded searchable status/origin/destination/carrier-filtered shipment queues and detail reads with JSON-safe package dimensions/weights and freight quotation totals, tenant/document-permission-scoped shipment document attachment and reads, plus tenant-scoped shipment lifecycle, validated positive package quantities/dimensions/weights, `logistics.manage` + `documents.manage` gates for shipment document mutation and `logistics.manage` gates for shipment/milestone/exception/customs/delivery/freight-quotation mutations, future-expiry currency-safe freight quotations with history, acceptance conflict protection and terminal-shipment guards, duplicate customs-declaration protection, audited customs `PENDING → CLEARED/REJECTED` transitions with controlled `CUSTOMS → IN_TRANSIT` advancement after clearance, audited exception resolution with required resolution evidence and terminal-state protection, `ai.copilot.use`-gated shipment summaries grounded in persisted shipment/milestone/customs/delivery/exception records with source references and usage telemetry, shipment creation/customs/delivery/freight-quotation/document attachment audit events, duplicate-confirmation protection, delivery confirmations, exceptions and event history | IMPLEMENTED BUT UNTESTED | Carrier credentials unavailable; database runtime unavailable; live AI inference unavailable |
| Messaging | `messaging.use`/`messaging.manage`-gated bounded membership-scoped conversation queues with recent-message context and total counts, explicit conversation membership, sender/read authorization, audited conversation/member/message mutations, transactional outbox events for text and voice messages, tenant/document-permission-checked attachments, private signature-validated voice-object storage with persisted `VOICE` messages and transcription status, `ai.translation.use`/`ai.speech.use` gates for AI message features, persisted original messages, type metadata, per-member read receipts with all-member delivery-state derivation, membership-scoped message search, provider-backed English/Swahili/Mandarin translation storage with DTO/service language validation and voice transcription boundary, permission/entitlement-gated provider-backed conversation summarization and commercial-term extraction persisted with source message references and usage telemetry, and authenticated WebSocket join/send/read transport at `/api/v1/ws` | IMPLEMENTED BUT UNTESTED | Language, gateway authorization and membership-boundary tests pass; live WebSocket/database runtime and speech/intelligence providers remain unavailable |
| Notifications | `notifications.view`/`notifications.manage`-gated user-owned queues, preferences and read state with bounded delivery-status/channel/type filters and recent delivery-attempt history, event templates and fallback, targeted password-reset email events with public-link configuration gate, per-user channel preferences, channel-aware idempotent fan-out, permission-gated delivery worker, internal in-app delivery confirmation, activation-aware EMAIL/SMS/WHATSAPP adapter boundary requiring configured integration credentials, safe endpoint checks and an explicit provider delivery reference, re-queued `AWAITING_ACTIVATION` notifications after provider activation, durable `nextAttemptAt` scheduling with bounded exponential retry/backoff and dead failure recovery, and no fabricated external delivery | IMPLEMENTED BUT UNTESTED | Candidate-state, retry-policy and worker tests pass; authorized external provider credentials/contracts pending; no delivery is marked successful without provider confirmation |
| Documents | Tenant-scoped authenticated multipart uploads with organisation-namespaced private object keys, private-storage-integrity-checked metadata registration/versioning with SHA-256 and byte-size verification, classification and failed-transaction cleanup, size/MIME/magic-byte validation, future retention-date validation, `documents.manage` gates for upload/registration/index/extraction/version/grants/search/download, validated READ/WRITE/ADMIN restricted-document grants with audit events, retention enforcement across download/write/index/extraction paths, audited metadata registration/versioning, authenticated downloads, durable version records, idempotent queued document indexing and document extraction, provider-backed OCR/structured extraction persistence with manual-review fallback and usage telemetry, version-replace chunk ingestion, bounded/paginated source-referenced retrieval with tenant-assigned `document_embedding` provider context and subscription entitlement enforcement, lexical fallback without unauthorized embedding calls, embedding exclusion and untrusted-content warning, and embedding persistence boundary | IMPLEMENTED BUT UNTESTED | Namespace/integrity, entitlement and tenant embedding-context tests pass; S3/MinIO signed URL adapter, OCR/provider runtime remain pending |
| AI providers | `platform.ai.manage`-gated encrypted configuration, normalized supported provider types and feature keys, SSRF endpoint checks re-applied before every Nest and FastAPI outbound inference request, private-range/metadata/credential blocking except loopback local providers, redirect-safe requests, fail-closed AI-service token authentication and missing-assignment provider selection, separate verifiable inference test with persisted provider/model/latency/error usage telemetry, tenant-scoped feature/model assignment administration, bounded assignment identifiers, configured-or-connected-provider assignment and inference-selection guard, explicit OpenAI-compatible/LM Studio versus Ollama chat and embedding protocol selection, assigned provider URL/kind/model plus decrypted credential propagation through the authenticated internal AI boundary for receipt extraction, product sourcing, Copilot, translation, speech and background embeddings, and inference-success recovery to `CONNECTED` with stale health-error clearing | IMPLEMENTED BUT UNTESTED | Lifecycle, endpoint safety and fail-closed assignment tests are unit-tested; live model inference still requires configured provider runtime |
| AI extraction | FastAPI structured receipt endpoint, product requirement extraction, document OCR/structured extraction and conversation intelligence endpoints with provider adapter and provider/model/token/cost metadata preserved for receipt, document, speech, conversation and embedding responses when supplied | IMPLEMENTED BUT UNTESTED | Python dependencies/provider unavailable |
| AI sourcing | `ai.sourcing.use`-gated structured product requirements from text or bounded JPEG/PNG image payloads with entitlement enforcement before persistence, deterministic clarification questions for missing product/category/quantity/specification/budget/currency/delivery fields, safe provider-output monetary/currency parsing, currency-aware budget comparison, JSON-safe monetary responses, recommendations restricted to products with verified supplier catalogues, provider-backed semantic catalogue scoring with lexical fallback, actual catalogue ranking and explainable supplier signals | IMPLEMENTED BUT UNTESTED | Clarification and input rules are unit-tested; AI provider/database unavailable |
| AI usage monitoring | `platform.ai.manage`-gated paginated usage API with feature/status/date filters and persisted aggregate totals, plus feature/provider/model/status/latency records for receipt extraction, Copilot, sourcing, catalogue semantic search, translation, speech, conversation intelligence and background document embeddings, provider-reported prompt/completion tokens and explicit estimated/provider cost metadata when returned, feature-specific or aggregate quota enforcement excluding explicit failed/provider-unavailable calls and administrative provider inference checks, configurable tenant spending-limit enforcement using only recorded costs, exact feature-key entitlement checks without wildcard access, active-period checks and subscription entitlement enforcement before Copilot, sourcing, translation, speech and conversation intelligence calls | IMPLEMENTED BUT UNTESTED | Missing provider cost metadata remains null; live quota/spending execution unavailable |
| AI Copilot/RAG | `ai.copilot.use`-gated tenant/document-permission-scoped retrieval, retention filtering, bounded/paginated authorized document search with source references, Copilot embedding similarity with lexical fallback, safe embedding exclusion and untrusted-content warning, bounded membership-scoped chronological conversation history, per-domain permission-scoped summaries of actual customers/suppliers/products/quotations/sourcing/payments/warehouses/shipments/receipts, persisted conversation roles, embedding request telemetry, prompt-injection-resistant provider prompt, and genuine provider-backed SSE streaming for OpenAI-compatible and Ollama providers with persisted completion/source metadata; unrestricted SQL absent | IMPLEMENTED BUT UNTESTED | Stream parser and boundary tests pass; live vector/provider inference and authenticated streaming remain unavailable |
| Accounting | `accounting.view`-gated paginated/status/currency-filtered invoice, expense and financial-adjustment queues with JSON-safe monetary responses plus account/trial-balance/financial-statement reads; JSON-safe journal post/reversal responses; permission-gated chart-of-accounts administration restricted to TZS/CNY/USD with audit events, non-overlapping valid-date open period with authorized close transition, bounded retries for serializable period/journal/close/reversal/invoice-settlement conflicts, at-least-two-line decimal-string-to-BigInt currency-matched balanced journals with normalized posted currency and required references, immutable posted records, atomic reversal endpoint, validated date-filtered trial balance, tenant-scoped financial-statements endpoint covering AR, settled supplier payables, ledger revenue/expenses and approved expense records, explicit database-derived customer-funds invoice settlements and gross trusted-transaction volume separate from platform revenue, permission-gated invoice/expense creation restricted to TZS/CNY/USD with normalized currencies, invoice histories, approved expenses and separation of duties, tenant-configurable expense approval thresholds enforced before posting alongside submitter/approver separation, configurable adjustment/refund approval thresholds enforced before approval, approval-driven refund/adjustment lifecycle with immutable history and explicit tenant-owned debit/credit accounts, atomic posting only after approval, trusted-transaction invoice settlement with partial allocations, serializable over-allocation protection, unique-pair idempotent retries and balanced cash/receivable journals, default TZS/CNY/USD chart-of-accounts provisioning including FX clearing accounts, source/target currency exchange journals, plus an application-wide BigInt-to-decimal-string JSON serialization boundary for mutation responses | IMPLEMENTED BUT UNTESTED | Finance lifecycle, supported-currency filter and retry-boundary tests pass; database unavailable, so financial fixtures and live posting remain unexecuted |
| Reports | Tenant-scoped service-layer and DTO-validated date-range/currency-filtered analytics with customer activity, supplier performance/disputes, sourcing, procurement totals, warehouse utilization, logistics exceptions, payment/reconciliation totals, invoice/expense and revenue/expense ledger summaries, explicit customer-funds settlements and gross trusted-transaction volume separate from platform revenue, AI usage, status grouping, transactionally-created queued JSON/CSV/XLSX/PDF exports backed by ProcessingJob and ReportExport status polling, bounded client idempotency keys with unique-conflict recovery for concurrent export retries, and worker exports applying date/currency/status filters with actual monetary aggregates plus AI request counts, explicit estimated/provider costs and processing duration | IMPLEMENTED BUT UNTESTED | Worker/database runtime unavailable; live generated-file download verification remains pending |
| Subscriptions | Platform-admin-guarded plan administration with validated decimal-string non-negative pricing, non-empty identifiers, TZS/CNY/USD currency enforcement and JSON-safe plan/billing responses, automatic trial provisioning with bounded trial duration and a billing period extended through long `trialEndsAt` values, `subscriptions.view`-gated current/entitlement reads with exact feature-key matching, serializable organisation subscription lifecycle, plan changes with immutable history and paid-plan `PENDING_PAYMENT` fail-closed state, cancellation, signed provider billing confirmation that matches pending amount/currency before activating the subscription, idempotent tenant/provider billing references, billing history/audit/outbox evidence, AI quota enforcement and exact active-period feature entitlement enforcement for payment receipts, supplier payments and exchange requests | IMPLEMENTED BUT UNTESTED | Subscription billing confirmation and entitlement rules are unit-tested; authorized external billing provider unavailable |
| Background workers | Persistent outbox and receipt/document-index/report job claiming with subscription-entitlement-gated asynchronous receipt-extraction and document-embedding AI usage success/failure telemetry, stale `RUNNING` claim recovery, finalized-receipt idempotent skip protection, permission-gated worker health reporting outbox/jobs/notifications and job cancellation with terminal-state protection, transactional receipt extraction and document chunk replacement, notification delivery attempts including activation-waiting requeue, exponential retry scheduling honoring configured job retry ceilings, dead-letter state, terminal document failure state, idempotent notification fan-out, optional BullMQ/Redis dispatch across explicit receipt-processing, document-extraction, embedding-generation, notifications, report-generation, AI-task and integration-sync queues with deterministic job IDs, five-attempt exponential backoff and queue health, and explicit dispatch endpoint | IMPLEMENTED BUT UNTESTED | Worker candidate-state tests pass; Redis connection and live BullMQ worker execution unavailable; database worker remains the authoritative processor |
| Platform administration | Explicit `User.platformAdmin` boundary with dedicated guard, platform-scoped paginated organisation management/status control and user administration, plus tenant-scoped bounded member listing with membership status filters and total counts, tenant-scoped member status administration, role creation/assignment, `organisation.view`-gated current-organisation read, organisation settings/feature flags, validated normalized approval-policy administration with non-empty permission identifiers, permission-gated paginated tenant audit-event and security-event search by action/resource/event/severity/date, `platform.support.view`/`platform.support.create`/`platform.support.manage` and `platform.feedback.create` gates, audited support requests, validated support lifecycle transitions with required resolution notes, persisted support history, paginated/status-filtered support queues, audited feedback, permission gates and audit events | IMPLEMENTED BUT UNTESTED | Platform guard, policy and audit/security-filter validation are unit-tested; live DB/admin integration tests unavailable |
| Integrations | Bounded tenant-scoped integration queues with safe metadata projections that redact encrypted credentials/secrets, encrypted tenant integration configuration with normalized provider/channel types and credential-preserving reconfiguration, mandatory settlement actor attribution, SSRF validation re-applied before connection tests with redirects disabled, HMAC-authenticated replay-safe webhook receipt records with bounded event/payload sizes and unique-conflict race handling, database-enforced per-tenant provider settlement-reference uniqueness, signed provider settlement application for supplier payments and FX requests only from APPROVED state with provider references, actual FX settlement evidence, persisted FX settlement records, source/target clearing journals, signed subscription billing confirmation with pending amount/currency matching and activation history, settlement timestamps, idempotency, mandatory open period/currency-account prerequisites and balanced supplier-payment journal posting, histories, audits and outbox events, connection test, explicit activation state, tenant-scoped paginated/filterable sync-run history, bounded authorized retry endpoint with attempt history and non-fabricating adapter availability boundary | IMPLEMENTED BUT UNTESTED | Configuration, settlement, subscription billing, queue-validation and retry-boundary tests pass; authorized credentials, webhook contracts and provider adapters unavailable; unsupported syncs remain AWAITING_ACTIVATION |
| Runtime activation and external verification | Host activation script, PostgreSQL migration deployment, Redis/BullMQ execution, private storage runtime, authenticated API E2E workflows, live provider inference and authorized external adapter confirmation | BLOCKED | PostgreSQL and Redis listener processes are present, but sandbox access is denied; no API listener is present on ports 3000/8000, and storage/provider runtime is unavailable. Live persistence, workers, inference and external delivery/settlement are not claimed |
| Frontend integration | Intentionally excluded | NOT IMPLEMENTED | Backend-first scope |

## Runtime verification boundary

`npm run build`, `npm test`, `npm run ai:smoke` (boundary-only; provider inference explicitly unavailable) and FastAPI syntax checks execute successfully. The new `npm run test:e2e` harness correctly reports `E2E_BLOCKED` with exit code 2 when no API runtime is reachable; it requires `E2E_ALLOW_MUTATION=1` and a disposable database for authenticated workflow checks. The Prisma schema now has a checked-in initial PostgreSQL migration and connector lock file; schema validation and Prisma Client generation pass offline. Docker Compose reported PostgreSQL, Redis and MinIO start attempts, but direct PostgreSQL migration deployment failed with `P1001: Can't reach database server at localhost:5432`, and a subsequent Docker status query was denied by the Docker socket policy. Database deployment, live persistence, worker execution, provider inference and authenticated e2e execution therefore remain BLOCKED/UNTESTED rather than VERIFIED.

`npm run test:db:setup` provides a repeatable disposable test-database setup through `TEST_DATABASE_URL`, checked-in migration deployment, and optional `TEST_DB_SEED=1`; missing or unavailable infrastructure exits as `TEST_DB_BLOCKED` rather than passing.

Worker completion and failure writes now require the current organisation-scoped running claim and attempt number, preventing a lost or cancelled claim from overwriting terminal job state; notification delivery claims also recover stale `DELIVERING` records and require the current attempt before recording terminal delivery state.

Supplier-payment and RMB-exchange transition endpoints normalize case and surrounding whitespace before approval, beneficiary, expiry, settlement and audit checks; provider-confirmed settlement remains the only path to `SETTLED`.

Provider-confirmed supplier-payment and FX settlement histories and audit events now require and preserve the configured integration actor; supported settlement webhooks fail closed when that actor is missing.

Supplier, CRM customer, and logistics shipment queue status filters now validate against canonical lifecycle states at both the DTO and service boundaries and trim/normalize input; the shared operational status-filter boundary applies the same normalization to payment, exchange and purchase-order queues.

Warehouse booking queue status filters now use the canonical booking lifecycle at DTO and service boundaries and normalize surrounding whitespace; invalid booking states are rejected before querying.

Notification queue status and delivery-channel filters now validate against supported persisted states at the DTO boundary and normalize surrounding whitespace in the service boundary.

Invoice, expense, and financial-adjustment queue filters now reject unknown finance lifecycle states at both DTO and service boundaries while preserving supported status normalization.

Invoice, expense, and adjustment mutation targets now normalize and validate lifecycle states before approval, journal posting, compare-and-set persistence, history, and audit writes.

AI quota and spending checks now include parent/child provider calls for Copilot and product sourcing embeddings, while failed/provider-unavailable calls remain excluded from quota counts and recorded costs remain the only spending input.

Entitlement denials for sourcing embeddings are outside the provider fallback path and therefore fail closed instead of being misreported as provider-unavailable lexical fallback.

The subscription plan catalogue now requires the tenant `subscriptions.view` permission; the route-level permission contract is covered by a metadata test.

Approval-policy currency validation now matches the supported financial set TZS/CNY/USD, preventing inert policies for unsupported currencies.

Subscription subscribe, plan-change, and cancellation transactions now retry bounded serializable conflicts; the conflict-window rule is unit-tested.

Accounting period creation now rejects overlaps with both open and closed periods, preventing duplicate ledger date coverage; this is covered by a service-level test.

Invoice, expense and financial-adjustment lifecycle writes now use serializable transactions and organisation/status compare-and-set claims before recording histories or approval metadata, preventing stale concurrent transitions from duplicating financial workflow evidence.

External minor-unit inputs across accounting, finance, reconciliation, operations and subscriptions now fail closed outside PostgreSQL signed-BIGINT range before arithmetic or persistence; allocation and import paths share the same boundary.

Migration `20261128170000_financial_integrity_checks` adds database-level non-negative/positive amount checks, invoice total reconciliation, valid accounting-period and FX-rate checks, one-sided journal-line checks, and deferred balance validation for every posted journal entry; live deployment remains BLOCKED until PostgreSQL is available.

Outbound integration, notification and AI-provider connection tests now resolve hostnames before connecting and reject private, link-local, metadata, internal and local resolutions; explicit loopback AI providers remain supported, while public hostnames resolving to loopback/private addresses fail closed.

FastAPI provider URL validation now applies the same loopback exception only to explicit loopback hostnames, preventing a public hostname that resolves to `127.0.0.1` from bypassing SSRF protection; the smoke harness covers this boundary.

RAG retrieval evidence was re-audited: document embeddings are persisted on tenant-scoped `DocumentChunk` records and ranked with cosine similarity over permission/retention-filtered chunks, with lexical fallback when embedding inference is unavailable; pgvector is not claimed as deployed.

Document retrieval tests now assert that organisation scope, restricted-document grants and retention expiry are pushed into the database query predicate, rather than applied only after retrieval.

Messaging REST and WebSocket transports now enforce the same bounded message/attachment inputs, and REST attachment authorization excludes expired documents just like the WebSocket path; focused transport and DTO tests pass.

Platform administration membership and support lifecycle mutations now use organisation-scoped status compare-and-set updates before audit/history writes, preventing stale concurrent administration actions from recording false transitions.

Approval-policy thresholds now use the shared PostgreSQL signed-BIGINT minor-unit parser, preventing oversized thresholds from bypassing validation and failing later during policy persistence or comparison.

Supplier-payment lifecycle transitions now use an organisation-scoped compare-and-set predicate, so concurrent stale approvals/submissions cannot overwrite a newer status or append a false history event.

RMB exchange approval and quote-expiry transitions now use the same compare-and-set protection, preventing stale approval/expiry writes and duplicate lifecycle history under concurrency.

Beneficiary verification is now a one-time compare-and-set operation on draft, unverified supplier payments, preventing concurrent duplicate verification history.

Supplier-payment idempotency now canonicalizes nested beneficiary object keys, so semantically identical retries remain idempotent even when JSON key order differs.

Integration sync retries now use an organisation-scoped compare-and-set on run status and attempt count, preventing concurrent retries from bypassing the bounded retry ceiling.

Integration tests now explicitly verify credential-free configuration and connected integrations without registered adapters remain `AWAITING_ACTIVATION`; no provider success is fabricated.

Provider supplier-payment settlement now claims the approved request with a transactional compare-and-set before posting its journal, preventing concurrent webhook deliveries from posting duplicate settlement evidence.

Provider exchange settlement now applies the same approved-only claim before posting source/target journals, preventing concurrent FX webhook deliveries from duplicating settlement evidence.

AI provider connectivity checks now use Ollama's native `/api/tags` endpoint and OpenAI-compatible `/v1/models` for other providers, matching the inference protocol instead of conflating a healthy Ollama service with a failed health check.

AI provider administration tests now cover both non-verifiable inference (persisted `DEGRADED` state plus failed usage telemetry) and failed connectivity (`FAILED` with the provider response error), preserving the distinction between health and actual model inference.

Provider connectivity checks now emit an `ai_provider.health_checked` audit event with the observed status and error, preserving an administrative trail for both successful and failed health probes.

Verifiable and failed provider inference tests now emit `ai_provider.inference_tested` audit events alongside their persisted usage telemetry and provider state changes.

AI feature assignment validation now explicitly supports text generation, vision, embeddings, speech recognition and translation alongside the operational extraction, Copilot, document and conversation features; arbitrary feature keys remain rejected.

Receipt approval now revalidates every persisted trusted allocation as positive and bounded by its source transaction amount before issuing verification evidence or posting the customer-payment journal.

Receipt review now retries bounded unique-key races alongside serialization conflicts, allowing deterministic payment-journal creation races to re-enter the existing idempotent journal path rather than leaking a raw database error.

FastAPI embedding dispatch now uses `/v1/embeddings` for OpenAI-compatible/LM Studio providers, `/api/embeddings` for Ollama, and permits keyless local Ollama embeddings while retaining credential requirements for hosted providers.

FastAPI chat, translation, document, receipt and conversation-intelligence paths now share the same keyless-local-Ollama rule and omit an empty Authorization header; hosted providers still require credentials.

AI provider configuration now accepts validated capability metadata, and feature assignments reject providers that explicitly do not advertise the requested capability while preserving compatibility for providers without metadata.

Document registration now shares the upload classification allowlist, preventing private object registration from bypassing supported document-type validation.

The Nest AI client now rechecks provider capabilities on every tenant-assigned request, so capability metadata changes cannot leave stale incompatible assignments active.

Outbox workers now claim events with an organisation-scoped observed-attempt compare-and-set and guard failure updates with the claimed attempt, preventing duplicate fan-out from concurrent workers.

Report export idempotency keys now require the same format and filter payload on retries; conflicting reuse is rejected instead of returning an unrelated previously generated report.

Notification delivery now resolves both canonical channel integration types and normalized provider-suffixed types such as `EMAIL_PROVIDER`, while still requiring a connected tenant integration and provider confirmation.

Notification provider references are now bounded to 200 characters before external delivery can be marked successful, preventing oversized provider payloads from entering delivery history or status records.

Webhook event identifiers are now trimmed at DTO ingress so equivalent whitespace variants cannot bypass replay deduplication.

Private storage now validates organisation/object path segments before filesystem access, checks resolved parent paths before writes, and rejects symlink targets during reads/removals, preventing path traversal and storage-root escapes through filesystem links.

Reconciliation allocation now applies the receipt's restricted-document READ/WRITE/ADMIN grant predicate, preventing a reconciliation operator from allocating against a private receipt solely by knowing its identifier.

Expense creation now applies the same restricted-document access predicate before attaching a receipt document, preventing private document disclosure through financial records.

CRM document attachment now requires the caller's document grant, rejects expired documents, and prevents reassignment of a document already attached to another customer.

Document registration and versioning now validate declared MIME types against private-object magic bytes, not only SHA-256 and size metadata; unsupported document MIME values are rejected at DTO validation as well.

Refresh-token rotation now claims the presented token with a compare-and-set update requiring the original hash and unused/revoked-null state, preventing concurrent replay from issuing multiple successor refresh tokens.

Password-reset confirmation now claims the hashed reset token with a compare-and-set predicate requiring an unused token whose expiry is still in the future, preventing concurrent reset replay.

MFA recovery-code consumption now conditionally replaces the encrypted recovery-code list only when it still matches the originally read list, preventing concurrent reuse of one recovery code.

Freight quotation acceptance now rejects expired quotes and quotes attached to delivered or cancelled shipments, matching the terminal-shipment rule already enforced at quotation creation.

Supplier-payment detail responses now redact beneficiary instructions unless the caller has the dedicated `payments.beneficiary.view` permission or platform wildcard; queue responses continue to expose presence without sensitive payloads.

Accounting reversal validation now rejects reversal journals themselves, preventing reversal-of-reversal chains while retaining immutable original entries and explicit reversal posting.

Invoice settlement now retries bounded unique-key races inside the serializable finance wrapper, allowing concurrent duplicate allocation attempts to resolve through the persisted idempotent-or-conflicting settlement path instead of leaking a raw database error.

Chart-of-accounts creation now restricts account types to ASSET, LIABILITY, EQUITY, REVENUE and EXPENSE, preventing unsupported types from entering financial statements.

Warehouse availability-slot creation now runs at serializable isolation, closing the concurrent overlapping-schedule race while booking capacity and approval transactions retain their existing serializable boundaries.

Websocket message attachments now require tenant ownership, document READ/WRITE/ADMIN access, and an unexpired retention period before persistence or broadcast; inaccessible attachment references are rejected.

Notification read-state mutations now emit `notification.read` audit events after the tenant/user ownership check and persisted state update.

`operations.audit.spec.ts` verifies the notification read audit boundary with a tenant-scoped mutation and persisted `READ` result.

Message translation persistence now emits `message.translated` audit events with the authorized conversation context, language pair and provider processing status; original message content remains unchanged.

The operations audit regression suite verifies translation output persistence, original-message preservation and the language-pair audit metadata together.

Shipment event updates now use an organisation-scoped status compare-and-set, preventing concurrent lifecycle events from both advancing the same shipment and creating conflicting milestone histories.

Delivery confirmation creation now converts a concurrent unique-key race into the controlled `Delivery has already been confirmed` business error; the audit regression suite covers this path.

Quotation and purchase-order lifecycle transitions now use stale-state compare-and-set predicates (quotation status/version and purchase-order status), preventing concurrent procurement actions from overwriting newer state or appending false history.

Supplier verification status, verification-document review, and supplier-dispute transitions now also use status compare-and-set updates, preventing concurrent review actions from creating conflicting lifecycle history.

Tenant role creation now requires a non-empty normalized permission set, removes duplicates, trims role names, and rejects wildcard privilege escalation; the wildcard business administrator remains limited to the controlled bootstrap flow.

Tenant role assignment now also rejects assigning the controlled wildcard bootstrap role through tenant administration, closing the privilege-escalation path left by pre-existing wildcard roles.

Processing-job cancellation now uses an organisation-scoped status/attempt compare-and-set, so a concurrent worker completion or retry cannot be overwritten by a stale cancellation request; dependent report/document cleanup only follows a successful cancellation claim.

Synchronous receipt processing now uses the same organisation-scoped attempt/status compare-and-set for job claim, completion, and failure writes, preventing cancellation or asynchronous worker activity from overwriting payment-processing state.

Financial-adjustment posting now runs with serializable retries and claims only an organisation-owned APPROVED adjustment with no existing journal entry, preventing concurrent duplicate adjustment journals and histories.

Platform organisation status administration now enforces explicit ACTIVE ↔ SUSPENDED transitions and uses an organisation-status compare-and-set update, preventing no-op or stale concurrent platform state changes.

FastAPI AI request models now bound receipt/document/image/audio payload sizes, validate product-image base64 and JPEG/PNG signatures before provider selection, and reject malformed audio base64 at the request boundary; the smoke harness covers malformed image and audio inputs.

Warehouse booking status changes now use an organisation/status compare-and-set after capacity and schedule validation, preventing stale approval or cancellation requests from appending false booking history.

Customs record transitions now claim the observed PENDING status, and customs clearance advances the tenant shipment with a second status compare-and-set before recording IN_TRANSIT evidence, preventing concurrent customs decisions from moving logistics state incorrectly.

Shipment exception resolution now claims the observed OPEN status before recording resolution evidence, preventing concurrent resolution attempts from creating duplicate terminal history.

Receipt and document extraction now validate decoded payload signatures against declared PDF/JPEG/PNG content types before OCR or provider calls; malformed declared document content is rejected at the AI boundary and covered by smoke checks.

CRM verification and customer lifecycle transitions now reject duplicate verification and use organisation/state compare-and-set updates before appending activity and audit history.

CRM account-manager assignment now also claims the observed tenant/customer assignment before writing ownership history, preventing stale reassignment overwrites.

Provider FX webhook amounts now pass through a bounded non-negative integer parser before BigInt conversion, while provider request identifiers are trimmed and bounded to keep malformed settlement evidence inside the controlled failure path.

BullMQ dispatch identifiers now include the persisted processing-job attempt, preserving idempotency for repeated dispatches of the same attempt while allowing a database retry attempt to be enqueued after a completed prior queue record.

Procurement quotation and purchase-order amount inputs now share the signed-BIGINT minor-unit boundary; quotation creation and revision require the sourcing-request currency, and purchase-order item amendments require positive validated items plus an explicit replacement total.

Provider settlement webhook amounts and AI-extracted sourcing budgets now use the same signed-BIGINT boundary, so oversized external or model-produced amounts are rejected or treated as unavailable before persistence or accounting.

Trusted-transaction imports now trim and bound provider identifiers/recipient names and recover concurrent unique-key races as idempotent identical imports, while conflicting commercial data remains rejected and audited.

Receipt approval evidence now accepts only supported TZS/CNY/USD currencies and signed-BIGINT positive extracted amounts, normalizing whitespace/case and treating unsupported or oversized AI values as unusable rather than allowing them into verification or ledger posting.

Migration `20261128180000_currency_integrity_checks` adds PostgreSQL checks for the supported TZS/CNY/USD set across approval policies, subscriptions, sourcing/procurement, warehouse/logistics, payments, reconciliation and accounting tables; nullable requirement/catalogue currencies remain nullable but are constrained when present.

Migration `20261128190000_journal_line_scope_checks` adds deferred PostgreSQL triggers requiring every journal line account to match its journal entry organisation and currency, closing a cross-tenant/mixed-currency path that relational foreign keys alone do not prevent.

Migration `20261128200000_allocation_organisation_checks` adds deferred PostgreSQL triggers requiring receipt allocations and invoice payment allocations to join records from the same organisation, protecting financial tenant isolation below the service layer.

Tenant role assignment now uses an organisation-scoped compare-and-set on the observed role, so concurrent administrators cannot silently overwrite a newer membership role assignment.

Supplier-payment and exchange creation now recover tenant-scoped concurrent idempotency unique-key conflicts by reloading and comparing the persisted request; identical retries return the existing request, while mismatched key reuse remains rejected.

`operations.idempotency.spec.ts` now exercises both race-recovery paths and conflicting supplier-payment key reuse with mocked transaction ordering; this remains application-level evidence, not a substitute for PostgreSQL concurrency execution.

Catalogue embedding now uses the distinct `product_catalogue_search` entitlement, provider assignment and usage feature instead of consuming the product-requirement extraction budget; the sourcing service test asserts both feature boundaries.

Reconciliation list currency filters now share the import/allocation supported-currency boundary and reject unsupported three-letter values instead of silently returning an empty queue.

Sourcing requests now enforce the supported TZS/CNY/USD currency set for creation and filters and use the bounded minor-unit parser for budgets; procurement quotation filters now use the same currency validation as quotation creation.

Warehouse booking/enquiry currencies now enforce TZS/CNY/USD, bookings and price-fit recommendations require the warehouse pricing currency, quoted/max prices use the bounded minor-unit parser, and recommendations include both REQUESTED and APPROVED overlapping bookings so pending reservations cannot be ignored when calculating remaining capacity.

Shipment exception creation now claims the observed shipment lifecycle state with an organisation-scoped compare-and-set before advancing to EXCEPTION, preventing a concurrent milestone from being overwritten.

Document extraction now verifies an explicitly requested version belongs to the tenant-owned document before creating a processing job; invalid cross-document version references are rejected at the API boundary.

Notification worker terminal-failure calculation now uses the post-claim attempt number, so the configured fifth attempt becomes dead-letter/FAILED without an extra delivery retry.

Report workers now revalidate queued date ranges and TZS/CNY/USD currency filters before running database aggregates, keeping asynchronous exports subject to the same input boundary as synchronous analytics.

Subscription plan changes and cancellations now invalidate pending billing records transactionally, preventing late provider evidence for a superseded plan from activating the current subscription.

Messaging REST and WebSocket creation now share a strict TEXT/VOICE/FILE message-type boundary; unsupported types are rejected before persistence.

WebSocket message creation now converts invalid types, attachment failures and other persistence-boundary errors into protocol-level error events instead of unhandled handler exceptions.

Migration `20261128210000_posted_journal_immutability` adds a database guard against updating or deleting POSTED/REVERSED journal entries and lines; only the controlled POSTED-to-REVERSED reversal transition is allowed.

`accounting.migrations.spec.ts` verifies the checked-in immutability migration and trigger names; this is migration-artifact evidence only and does not replace live PostgreSQL execution.

The backend TypeScript build now explicitly excludes the unrelated `frontend` and `pixel-perfect-replica` trees through `tsconfig.build.json`; frontend dependencies are not part of backend verification.

Document indexing now stores the requested content hash, clears it on version replacement/cancellation, and uses an organisation/status/hash compare-and-set before replacing chunks; superseded workers complete without overwriting newer index results.

Document extraction now stores a version key, clears it on version replacement/cancellation, and applies the same organisation/status/version compare-and-set before persisting OCR fields; stale extraction jobs complete without marking newer versions ready.

Migration `20261128240000_allocation_balance_checks` adds deferred database checks preventing receipt allocations from exceeding trusted transactions and invoice-payment allocations from exceeding invoices or trusted transactions, with currency consistency checks; live deployment remains BLOCKED until PostgreSQL is available.

Reconciliation allocation now recovers same-pair `P2002` races by reloading the tenant-scoped allocation and returning identical amounts idempotently, while conflicting amounts remain rejected; both paths are covered by service-level tests.

Notification reads, notification-preference changes and message translations now execute their persisted mutation and audit event in one Prisma transaction, preventing an unaudited committed state if audit persistence fails; regression coverage verifies the tenant-scoped audit boundary and preserves original message text.

Copilot conversation creation and question/answer persistence now emit tenant-scoped audit events; the assistant message and its actual usage record are committed atomically, while retrieved document references remain source-linked and permission-filtered.

Report export job and report-record creation now emits an atomic `report.export_queued` audit event with normalized format/filter metadata; idempotent retries continue to return the original queued export without creating a second audit event.

Integration configuration now reads credential-preservation state, encrypts supplied secrets, upserts the tenant configuration, and records `integration.configured` in one transaction; concurrent reconfiguration cannot commit a changed activation state without its audit event.

AI provider configuration and feature assignment now commit their tenant-scoped state changes and audit events transactionally; capability checks and encrypted-key handling remain inside the controlled provider-administration boundary.

AI provider health checks and inference tests now commit provider state, inference telemetry and their corresponding audit events in one transaction, preserving the distinction between connectivity and verifiable model inference without leaving unaudited status changes.

AI product sourcing now audits persistent requirement creation and both provider-unavailable and completed extraction outcomes before grounded catalogue ranking; image presence, provider/model and clarification metadata are retained without fabricating recommendations.

Integration sync requests and bounded retries now persist their queue state and audit events transactionally, including explicit `AWAITING_ACTIVATION` outcomes when no authorized adapter is available.

Integration connection tests now persist the observed status and `integration.connection_tested` audit event transactionally; missing credentials remain `AWAITING_ACTIVATION` and are never reported as connected.

Invoice settlement now records invoice lifecycle history for every trusted-transaction allocation, including partial settlements, with transaction/amount/resulting-status evidence; a service-level regression test covers the partial path.

Receipt review now has service-level coverage proving an approval attempt without trusted transaction allocations fails before receipt mutation or verification-reference issuance; AI extraction remains evidence only until an authorized reviewer supplies trusted financial evidence.

Shipment AI summaries now commit actual usage telemetry and the `shipment.ai_summary_requested` audit event transactionally, while the prompt explicitly treats persisted shipment content as untrusted and returns source references to actual shipment records.

Conversation intelligence now commits summary/commercial-term persistence, actual AI usage telemetry and `conversation.intelligence_generated` audit evidence in one transaction, with source message references preserved.

Subscription plan creation now commits the platform plan record and `subscription.plan.created` audit metadata transactionally, including normalized currency and price evidence.

Subscription cancellation now commits billing invalidation, lifecycle history, status change and `subscription.cancelled` audit evidence in the same serializable transaction.

Voice transcription now commits actual speech usage telemetry together with the persisted voice message, audit event and notification outbox event, while provider-unavailable transcription remains explicitly represented in message metadata.

Successful authenticated provider webhooks now write the integration sync-run audit event inside the same transaction as settlement journals, business-state transitions and outbox records, preventing a committed settlement from being left without its audit evidence.

Webhook failure handling now transactionally records the failed sync-run state together with `integration.webhook.failed` audit evidence, so provider-processing errors are also durable and traceable.

Finance and receipt-payment journal retries now validate existing reference evidence (currency and balanced debit/credit totals) before reusing it; conflicting journal references fail with a controlled conflict instead of silently masking accounting corruption. Focused idempotency tests cover both rejection and safe reuse.

Tenant administration role, settings and approval-policy mutations now commit their state changes and audit records transactionally; role assignment also performs its tenant-scoped role and membership reads inside that transaction.

The cross-module mutation audit confirms sourcing, supplier, procurement, warehouse, messaging, notification and operational workflows already place their state changes, lifecycle history and audit/outbox effects inside transaction boundaries; remaining runtime classifications are unchanged because database/provider execution is unavailable.

## Acceptance artifacts

- Runtime OpenAPI is generated from the Nest application at `/docs`; `npm run openapi:export` now compiles the application with Prisma and encryption providers overridden only for schema generation, enriches DTO-backed query parameters for bounded list/report/search routes, and writes the contract to `docs/openapi.json` without requiring a live database.
- `npm run postman:export` produces `docs/postman/mtc-global-backend.postman_collection.json` with curated business workflows plus generated authenticated coverage for every OpenAPI route; generated JSON bodies resolve OpenAPI `$ref` schemas into executable request shapes.
- `npm run contracts:verify` verifies that every generated OpenAPI method/path (182 routes in the current artifact) is represented in the generated Postman coverage folder, with expected `/api/v1` and path-parameter normalization.
- `prisma/migrations/20261127000000_initial/migration.sql` is the generated baseline for the current schema, with follow-on migrations such as `20261128120000_payment_request_idempotency`; apply the checked-in migration set with `npx prisma migrate deploy` on an authorized PostgreSQL runtime.
- `scripts/setup-host.sh` now builds NestJS before production startup, always uses the checked-in migration set, and avoids launching a duplicate host AI process when the compose AI health endpoint is already available.
- `npm run test:e2e` runs `scripts/api-e2e.mjs`, covering live health, unauthenticated denial, registration/login, organisation context, tenant-scoped accounting/reconciliation/report/document/warehouse/logistics/procurement/receipt/messaging/Copilot/worker reads, CRM onboarding/history/verification-gated activation, sourcing creation and lifecycle rejection/transition checks, supplier-payment idempotency/beneficiary separation, exchange requester separation, and logout revocation; unavailable infrastructure or an active service missing this API's health route is reported as `E2E_BLOCKED`, never as a pass.
- `npm run verify:offline` is the repeatable backend-only gate for placeholder-URL Prisma validation, host-script syntax, AI boundary smoke, Nest build, the full Jest suite, regeneration of OpenAPI/Postman artifacts and contract coverage; it ends with `live_runtime=NOT_EXECUTED` so it cannot be mistaken for runtime acceptance.
- `VERIFIED` is reserved for behavior covered by executed tests or live runtime evidence. Compilation alone remains `IMPLEMENTED BUT UNTESTED`.
