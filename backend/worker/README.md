# HPSA Mail API Worker

Cloudflare Worker source for HPSA Mail's browser webmail and Android client.

## Responsibilities

- Account registration, password hashing and bearer-token authentication
- User mailboxes and system folders
- Thread and message retrieval, pagination and search
- Read, starred, important, archive and trash state
- Draft persistence
- Outbound email through Brevo SMTP Relay (STARTTLS on port 587)
- Inbound mail through the Worker Email Routing handler
- Conservative inbound spam scoring with per-sender owner feedback (Report spam / Not spam)
- Cloudflare Email Routing SPF/DKIM/DMARC authentication assessment and Workers AI content classification
- Contacts and recipient autocomplete
- Attachment storage in private R2 objects
- FCM push notifications, device-token registration and incremental sync

## Cloudflare resources

Create a D1 database named `hpsa-mail` and an R2 bucket named `hpsa-mail-attachments`. Set the D1 database ID in `wrangler.toml`. Configure these Worker secrets:

- `AUTH_SECRET`: long random secret used to sign account tokens
- `BREVO_SMTP_USERNAME`: SMTP login shown in Brevo under SMTP & API settings
- `BREVO_SMTP_KEY`: generated Brevo SMTP key (not the API key)
- `FIREBASE_CLIENT_EMAIL`: service-account email for Firebase Cloud Messaging HTTP v1
- `FIREBASE_PRIVATE_KEY`: matching service-account private key (keep this secret)

Set `FIREBASE_PROJECT_ID` to the Firebase project ID (a Worker variable is sufficient). The Worker uses the service account to mint short-lived OAuth access tokens and calls FCM HTTP v1. If these values are absent, inbound mail continues normally and push alerts are skipped. See [`docs/firebase-setup.md`](../../docs/firebase-setup.md) for Android and Worker configuration steps.

The database schema is intentionally provisioned separately in the Cloudflare D1 console. The Worker expects the provisioned HPSA Mail D1 schema. Inbound and outbound messages write RFC threading data to the dedicated `message_id`, `in_reply_to`, `references_json`, and `parent_message_id` columns as well as `headers_json`. To backfill those columns for existing messages, run this once from `backend/worker`:

```sh
npx wrangler d1 execute hpsa-mail --remote --file=./migrations/0001_backfill_message_threading.sql
```

Outbound mail is sent directly from the Worker to `smtp-relay.brevo.com:587` using STARTTLS; no SMTP server or mail credentials are placed in the Android app.

## HPSA primary account and sender aliases

Register the single account using `contact@hyperproduction.co.za` as the login email and `Hyper Production (SA)` as the display name. The registration handler provisions these seven sender identities under that one user:

| Sender address | From display name | Role |
|---|---|---|
| contact@hyperproduction.co.za | Hyper Production (SA) | Primary |
| demo@hyperproduction.co.za | Demo Dept | Alias |
| legal@hyperproduction.co.za | Legal Dept | Alias |
| info@hyperproduction.co.za | Mahlogonolo Dinake | Alias |
| shop@hyperproduction.co.za | Mahlogonolo Dinake | Alias |
| promo@hyperproduction.co.za | Promo Dept | Alias |
| services@hyperproduction.co.za | Service Dept | Alias |

Only the primary address is the account login. All seven identities are returned by `GET /api/mailboxes`, can be selected as the sender, and are matched by the inbound Email Routing handler. Each address must also be verified/authorized in Brevo before it can send outbound mail. Configure inbound routing for all seven addresses (or route the whole domain to the Worker).

The account is not created in D1 until the primary account is registered with a password. Do not share the password in chat.

## Local development

From this directory:

```sh
npm install
npx wrangler dev
```

## Deployment

After D1 and R2 are created and the secrets are configured:

```sh
npx wrangler deploy
```

Configure the Worker Email Routing destination for the mail domain after deployment. Inbound mail is parsed by PostalMime in the Worker (20 MB maximum raw message size). Each inbound MIME attachment larger than 5 MiB is rejected at SMTP before the message is stored or forwarded. The original RFC 822 message and accepted MIME attachments are stored privately in R2, with message and attachment metadata recorded in D1 before the Gmail forwarding copy is sent. Incoming messages receive a conservative spam assessment using sender/reply-to consistency, suspicious links, executable attachment names, and common scam language. The Worker reads only the first Authentication-Results field from the original ordered RFC 822 header block and trusts it only when its authserv-id is mx.cloudflare.net; it records SPF, DKIM and DMARC outcomes without treating sender-supplied or later duplicate fields as authoritative. Workers AI (@cf/meta/llama-3.1-8b-instruct-fast) provides an additional content classification signal; its output is advisory and combined with deterministic signals rather than being allowed to delete or reject mail. If trusted authentication results or AI inference are unavailable, the filter falls back to the remaining signals. High-confidence matches are filed in Spam; borderline scores are retained in Inbox and recorded as review metadata. Reporting a message as spam or restoring it with Not spam records sender feedback in the existing message metadata, so later messages from that sender follow the latest owner decision. The filter never automatically deletes mail. A durable R2 marker prevents routine Email Routing retries from forwarding the same Message-ID to Gmail repeatedly. Outbound attachments are loaded from R2 and sent through Brevo SMTP. The browser clients support authenticated attachment upload, download, and removal of unsent temporary uploads. Uploads are limited to 5 MiB per file, 20 attachments per message, and 20 MiB combined per outgoing message; inbound extraction is capped at 50 attachments per message. The Worker enforces the 5 MiB per-file limit even if a client bypasses its upload validation.

## Rebuilding the archived email data

The original inbound RFC 822 messages are retained as private `.eml` objects in the `hpsa-mail-attachments` R2 bucket. The owner account can rebuild the richer D1 records from those originals using **Rebuild email archive** in the account menu. The resumable operation reparses the original MIME, preserves the complete ordered header block (including upstream spam and authentication headers), restores recipient rows and attachment metadata, links existing attachment objects, and fills missing mailbox-message memberships. It does not delete or replace original R2 objects, resend mail, or change existing read, folder, star, important, archive, trash, or spam-feedback state. Failed messages can be retried by starting the rebuild again.

The rebuild only processes raw objects already referenced by the authenticated owner's `messages.raw_object_key`; it does not import unrelated objects belonging to old or unknown account IDs. Messages without an original raw-object key are reported separately and are not fabricated from incomplete data.

## API

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me`
- `GET /api/mailboxes`, `GET /api/folders`
- `GET /api/threads`, `GET /api/threads/:id`, `PATCH /api/threads/:id`
- `GET /api/contacts?q=`, `POST /api/contacts`, `DELETE /api/contacts/:id`
- `GET /api/drafts`, `POST /api/drafts`, `DELETE /api/drafts/:id`
- `POST /api/send` (uses the draft ID or an idempotency key; otherwise a stable payload fingerprint prevents accidental duplicate sends. Supply a new idempotency key when intentionally sending identical content again)
- `GET /api/outbox` lists unresolved/uncertain sends; `POST /api/outbox/:id` reconciles a locally missing Sent record only after the caller explicitly confirms Brevo accepted delivery (`{ "confirmDelivered": true }`)
- `POST /api/attachments`, `GET /api/attachments/:id`, `DELETE /api/attachments/:id` (temporary uploads only)
- `GET /api/sync?since=`, `POST /api/device-tokens`, `DELETE /api/device-tokens`
- `GET /health`

All routes except health and auth require a bearer token. Every data query is scoped to the authenticated user.

## Browser webmail

The Worker serves the first-party browser client from its static assets at the Worker root URL. Open the deployed Worker URL in a browser to use webmail. The browser client and Android app use the same `/api/auth/login` endpoint, bearer session tokens, D1 user identity, and mailbox-authorisation checks. There is one owner account; public registration is disabled after the one-time owner bootstrap.

The owner bootstrap form is available in both clients and requires the `OWNER_SETUP_SECRET` Worker secret. After the owner account has been created, the registration endpoint returns a conflict and cannot create another account.
