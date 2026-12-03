# HPSA Mail API Worker

Cloudflare Worker source for the HPSA Mail Android client.

## Responsibilities

- Account registration, password hashing and bearer-token authentication
- User mailboxes and system folders
- Thread and message retrieval, pagination and search
- Read, starred, important, archive and trash state
- Draft persistence
- Outbound email through Brevo's transactional email API
- Inbound mail through the Worker Email Routing handler
- Contacts and recipient autocomplete
- Attachment storage in private R2 objects
- Device-token registration and incremental sync

## Cloudflare resources

Create a D1 database named `hpsa-mail` and an R2 bucket named `hpsa-mail-attachments`. Set the D1 database ID in `wrangler.toml`. Configure these Worker secrets:

- `AUTH_SECRET`: long random secret used to sign account tokens
- `BREVO_API_KEY`: Brevo transactional API key
- `BREVO_SENDER_EMAIL`: verified sender address

The database schema is intentionally provisioned separately in the Cloudflare D1 console rather than committed as a SQL migration. The Worker expects tables for users, mailboxes, folders, threads, messages, contacts, drafts, attachments and device_tokens.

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

Configure the Worker Email Routing destination for the mail domain after deployment. Inbound mail is retained as raw RFC 822 content in R2; MIME parsing and attachment extraction are a separate processing stage.

## API

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me`
- `GET /api/mailboxes`, `GET /api/folders`
- `GET /api/threads`, `GET /api/threads/:id`, `PATCH /api/threads/:id`
- `GET /api/contacts?q=`, `POST /api/contacts`, `DELETE /api/contacts/:id`
- `GET /api/drafts`, `POST /api/drafts`, `DELETE /api/drafts/:id`
- `POST /api/send`
- `POST /api/attachments`, `GET /api/attachments/:id`
- `GET /api/sync?since=`, `POST /api/device-tokens`
- `GET /health`

All routes except health and auth require a bearer token. Every data query is scoped to the authenticated user.
