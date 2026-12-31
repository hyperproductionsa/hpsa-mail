# HPSA Mail IMAP + SMTP Bridge

Runs a local (or VPS) **IMAPS (`993`) + SMTPS (`465`) + SMTP STARTTLS (`587`)** bridge backed by the HPSA Mail Cloudflare Worker API.

## Why this exists

- Allows standard IMAP/SMTP clients (including **Gmail on Android** via *Add another account → Other*, Thunderbird, Apple Mail, etc.) to read and organize `hpsa-mail` folders (`INBOX`, `Sent`, `Drafts`, `Archive`, `Trash`, `Spam`, `Starred`, `Important`).
- Routes outgoing mail through `POST /api/send`, automatically fetching and injecting the sender alias's HTML signature from the `SIGNATURES` KV namespace (`GET /api/signature`) and saving sent messages to D1 `Sent`.

## Setup

1. Install dependencies:
   ```sh
   npm install
   ```
2. Copy `.env.example` to `.env` and set `WORKER_URL` to your deployed Cloudflare Worker URL:
   ```sh
   cp .env.example .env
   ```
3. Start the bridge:
   ```sh
   npm start
   ```

On first run without `TLS_CERT_PATH` / `TLS_KEY_PATH`, a self-signed TLS certificate is generated automatically in `./certs/`. For external clients (like Gmail on Android over the internet or Tailscale), use a real domain and Let's Encrypt certificate via `TLS_CERT_PATH` and `TLS_KEY_PATH`.

## Running Tests

```sh
npm test
```
