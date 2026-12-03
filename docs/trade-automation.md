# MTC Global trade automation backend

## Runtime

The Docker stack includes PostgreSQL, Redis, MinIO, the AI service, and the NestJS API. Configure real credentials in `.env` before enabling external integrations; the example provider values are placeholders.

```sh
cp .env.example .env
# Set strong JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, APP_ENCRYPTION_KEY values.
docker compose up -d --build postgres redis minio ai-service api
docker compose exec api npx prisma migrate deploy
curl http://localhost:3000/api/v1/health/ready
```

The NestJS API hosts the queue worker in-process. Redis and PostgreSQL are required for persisted jobs, outbox events, deduplication, and recovery. `docker compose logs -f api ai-service` shows startup and provider failures. Swagger UI is served at `/docs` and the JSON contract at `/docs-json`.

For local development, run `npx prisma migrate deploy`, then `npm run build` and `npm run start:prod`. `npm run test` runs backend unit tests; `npm run test:e2e` requires a running API. Set `E2E_ALLOW_MUTATION=1` only when the API points to a disposable database.

## Provider setup

### WhatsApp Cloud API

Project Meta identifiers: App ID `1075777428568185`, Meta Business ID `1101600006183708`, test telephone number `+1 555-463-6131`, and WhatsApp Phone Number ID `1345764338627385`. The Meta Business ID is stored separately from the WhatsApp Business Account ID; obtain the WABA ID from the Meta WhatsApp account settings. The default Graph API version is `v25.0` at `https://graph.facebook.com`.

Use `POST /api/v1/whatsapp/configuration` as an authenticated administrator with `platform.integrations.manage`, or provide `WHATSAPP_ACCESS_TOKEN`, `META_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` in the deployment environment and save the configuration through that endpoint. Credentials are encrypted with `APP_ENCRYPTION_KEY` and are never returned. Generate a strong verify token on the deployment host with `openssl rand -hex 32`; keep it in the secret manager or untracked `.env`. Set the public Meta callback URL to `https://<public-host>/api/v1/integrations/whatsapp/webhook`, configure the matching verify token, subscribe the app to `messages`, and verify the webhook using Meta. Incoming payloads require `X-Hub-Signature-256`; message and status writes are deduplicated by provider ID. Customer initiated messages establish consent; `STOP`, `UNSUBSCRIBE`, `QUIT`, `CANCEL`, `SIMAMA`, `ACHA`, and `停止` opt out. Free-form delivery is restricted to the customer care window. Outside that window, only a provider-approved template may be sent.

For a local demonstration, expose the API with `ngrok http 3000`, use the HTTPS forwarding origin as `<public-host>`, and register a verified test recipient in Meta. Set `WHATSAPP_TEST_RECIPIENT` only in the local secret environment. Configure the approved `hello_world` template, send it from the Meta test number, and verify its outbound ID and delivery status before attempting a live inbound AI conversation. Subscribe the WhatsApp Business Account to the app's `messages` field in Meta Webhooks.

Configure approved template names in Meta before sending templates. Do not enable production sending until the Meta test number has verified inbound, outbound, delivery status, media download, and template cases.

### AI inference

Configure a tool-capable provider in the existing AI provider settings and assign it to feature `whatsapp_agent`; optionally assign `whatsapp_agent_fallback`. Provider URL, API key, provider kind, model, timeout, usage limits, and feature assignment remain controlled by the existing AI provider infrastructure. The AI service endpoint is `/v1/agent/turn` and requires `X-AI-Service-Token`. It returns `provider_unavailable` when a real tool-calling provider is not configured. The included smoke suite deliberately verifies that unavailable state; it does not represent live inference.

Negotiation rules are configured as an organisation setting with key `AI_NEGOTIATION_RULES`, through `POST /api/v1/admin/settings` and `platform.settings.manage`. Example value:

```json
{
  "quotationValidityHours": 24,
  "maxNegotiationRounds": 3,
  "services": {
    "warehouse_search": {
      "standardPriceMinor": "100000",
      "minimumPriceMinor": "85000",
      "serviceFeeMinor": "5000",
      "currency": "TZS",
      "maxDiscountPercent": 15,
      "terms": ["Subject to confirmed warehouse capacity"]
    }
  }
}
```

Prices are integer minor-unit strings. The API validates minimums, maximum discounts, supported currencies, service fees, quote validity and negotiation limits before offers are presented. Price or capacity exceptions are persisted for operator review.

### Digital collections

Create a connected integration of type `CUSTOMER_COLLECTION`, `PAYMENT_COLLECTION`, or `PAYMENT_PROVIDER` with a provider base URL, encrypted API credentials, encrypted webhook secret, and an authorized operator actor. The initiation contract is an idempotent JSON `POST` receiving `paymentReference`, `amountMinor`, `currency`, customer and invoice references, and optional callback URL. It must return a provider reference and optional HTTPS payment URL. The provider posts signed JSON to `/api/v1/integrations/whatsapp/payments/webhook/:integrationId` with `X-Signature: sha256=<HMAC-SHA256>`. Events must include `paymentReference`, `providerReference`, `status`, `amountMinor`, and `currency`. Only valid signatures and matching amounts/currency create ledger entries and activate orders.

This provider adapter is generic. It is not a live Tanzanian mobile money integration until the payment provider contract and sandbox credentials have been configured and verified.

### Snippe live collection

The dedicated Snippe adapter uses the production base URL `https://api.snippe.sh`; it does not select a sandbox URL. Snippe's general authentication guide documents `Authorization: Bearer <API key>`, collection scopes, and advises separate development/production keys. The payment session guide describes its merchant bearer token as a JWT, which conflicts with the general API key guidance. This implementation sends the configured API key as Bearer for sessions too; confirm this auth detail with Snippe before live checkout activation. See the [Snippe authentication guide](https://docs.snippe.sh/docs/2026-01-25/authentication), [mobile money API](https://docs.snippe.sh/docs/2026-01-25/payments/mobile-money), [payment sessions](https://docs.snippe.sh/docs/2026-01-25/sessions), and [webhook signatures](https://docs.snippe.sh/docs/2026-01-25/webhooks).

Set the live credentials in the deployment secret store or configure them through the Super Admin integration API. Never put real credentials in `.env.example` or frontend code.

```env
SNIPPE_API_BASE_URL=https://api.snippe.sh
SNIPPE_API_KEY=<live-key-with-collection-read-and-create-scopes>
SNIPPE_WEBHOOK_SECRET=<Snippe-dashboard-signing-key>
SNIPPE_WEBHOOK_URL=https://<public-host>/api/v1/webhooks/snippe
SNIPPE_REDIRECT_URL=https://<customer-portal>/payments
SNIPPE_PAYMENT_PROFILE_ID=<optional-profile-id>
SNIPPE_CURRENCY=TZS
SNIPPE_ENABLED=true
```

`POST /api/v1/integrations/snippe/configure` accepts these credentials, encrypts them with AES-256-GCM and returns only secret-presence flags. The configured webhook URL is extended with the tenant integration ID. Use the returned URL in Snippe's webhook configuration. `POST /api/v1/integrations/snippe/test` calls the live `GET /v1/payments/balance` endpoint, performs no transaction, and only reports `CONNECTED` when the live credential works. `GET /api/v1/integrations/snippe/status` reports configuration metadata without returning credentials.

The customer payment API exposes `GET /api/v1/payments/snippe/availability`, `GET /api/v1/payments/snippe/invoices`, `POST /api/v1/payments/snippe/mobile-money`, `POST /api/v1/payments/snippe/checkout`, and `GET /api/v1/payments/snippe/status/:id`. Client requests contain an invoice ID, never an amount. The server re-reads the invoice, subtracts prior allocations, checks customer ownership and TZS, and sends a fixed amount. Mobile-money requests require `authorized: true`, an entered Tanzania phone number and complete customer name/email in the persisted record. The PIN is entered only on the customer's handset. Snippe's documented mobile request creates the USSD push directly and includes an `Idempotency-Key` of at most 30 characters.

Checkout sessions use `allow_custom_amount: false`, TZS, the invoice's outstanding amount, real customer details, server-generated order/invoice/attempt metadata, the configured payment profile, redirect and webhook URLs, and a one-hour expiry. Snippe returns a full checkout URL and short payment link. Expired attempts can be replaced after provider reconciliation. Redirect completion is never treated as payment proof.

Snippe posts to `POST /api/v1/webhooks/snippe/:integrationId`. The handler verifies HMAC-SHA256 over `<X-Webhook-Timestamp>.<raw-body>` using the Snippe signing key, enforces a five-minute replay window and constant-time signature comparison, stores a minimized event and BullMQ processing job, and responds only after persistent storage. Payment reconciliation uses `payment.completed`, `payment.failed`, `payment.voided`, and `payment.expired`; duplicate event IDs and provider payment references are idempotent. A successful status query may reconcile an ambiguous response. Payment settlement journals net cash, provider fees, receivable settlement and any overpayment liability; an excess collection raises an operational exception instead of disappearing.

Customer portal invoice access is limited to invoices whose customer email matches the authenticated account unless the user has accounting-wide permissions. Existing customer accounts therefore need a matching account email. No amount, redirect parameter, or provider credential from the browser authorizes a charge.

Snippe's published payout documentation covers Tanzanian mobile money and Tanzanian bank transfer channels. Even though its bank list includes a bank operating in Tanzania with “China” in its name, that is not evidence of RMB settlement or cross-border Chinese bank payout capability. International supplier payouts remain disabled until Snippe verifies the required corridor and MTC approves the payout product. See [Snippe mobile payouts](https://docs.snippe.sh/docs/2026-01-25/disbursements/mobile-money) and [bank payouts](https://docs.snippe.sh/docs/2026-01-25/disbursements/bank-transfer).

Live collection activation needs a valid Snippe API key, webhook signing key, public HTTPS host, real invoice/customer records and an authorised integration operator. No test charge is run by the connectivity check. Actual live payment testing requires a customer-authorized charge and provider credentials; no live result is claimed until that transaction and its signed callback are observed.

### Supplier payouts

Use the existing supplier payment and beneficiary verification / approval workflow. AI tools do not initiate payouts. International payout support remains gated by a connected provider with verified corridor and settlement capabilities; no cross-border capability is assumed by this backend.

## Business outcome APIs

All APIs are under `/api/v1` and require the existing role and permission model.

| API | Permission | Purpose |
|---|---|---|
| `GET /whatsapp/deals` | `crm.view` | Persisted AI deals, offers, requirements, order and reservation |
| `GET /whatsapp/orders` | `accounting.view` | Trade orders, invoice, warehouse booking and shipment |
| `GET /whatsapp/activity` | `ai.copilot.use` | Persisted agent execution traces and outcomes |
| `GET /whatsapp/analytics` | `ai.copilot.use` | Counts, conversion, usage, cost and paid order revenue |
| `GET /whatsapp/exceptions` | `platform.integrations.manage` | Tenant-scoped operational exceptions |
| `POST /whatsapp/exceptions/:id/resolve` | `platform.integrations.manage` | Audited exception resolution |
| `GET /warehouses`, `POST /warehouses/:id/status` | Existing warehouse permissions | Inventory and approval lifecycle |
| `GET /shipments`, `POST /shipments/:id/events` | Existing logistics permissions | Shipment status and actual staff-recorded milestones |
| `POST /integrations/whatsapp/payments/webhook/:integrationId` | Provider HMAC | Authenticated provider payment evidence |

List APIs accept `page`, `pageSize` (maximum 100), and documented filters. Monetary values are returned as integer minor-unit strings.

## Migration and verification

Apply database migrations with `npx prisma migrate deploy` or `docker compose exec api npx prisma migrate deploy`. The trade automation migration is `20261204000000_trade_automation`. The WhatsApp foundation migration is `20261203000000_whatsapp_automation`.

The repository test script is `npm test -- --runInBand`. `npm run ai:smoke` exercises AI-service validation and provider-unavailable behavior; it does not call a live model. `scripts/api-e2e.mjs` protects against accidentally mutating a non-disposable database by requiring `E2E_ALLOW_MUTATION=1` for its authenticated workflow tests.
