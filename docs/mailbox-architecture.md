# HPSA Mail mailbox architecture

Status: target architecture and implementation plan. This document does not claim that the current D1 database or Worker implements every item below. Audit the live schema and current queries before applying database changes.

## Design goals

HPSA Mail should behave as a real multi-identity email client, not as a UI backed by a flat list of messages. The data model must support:

- Multiple sender identities owned by one account.
- Incoming and outgoing email, with RFC 5322 headers preserved.
- Conversation grouping and true parent/child message nesting.
- To, Cc and Bcc recipients without flattening them into display strings.
- Mailbox-specific folders and read state.
- Starred, important and custom labels.
- Drafts, attachments, inline images and original RFC822 retention.
- Reliable outgoing delivery, retries and provider delivery events.
- Incremental sync across Android devices.
- Search, pagination, deduplication and safe deletion.

## Core modelling rules

### Message, thread and mailbox membership are separate concepts

A message is one immutable email item. A thread is a conversation grouping. A mailbox membership says which local mailbox contains or sent that message and carries mailbox-specific state.

Do not store an entire conversation as one message. Do not duplicate a message merely because it is visible in more than one local mailbox. Use a unique message row plus membership rows.

### Threading must preserve both RFC identity and local tree structure

Store the original RFC headers and a local parent pointer:

- `message_id`: RFC Message-ID, normalised for matching but preserve the original header value.
- `in_reply_to`: original In-Reply-To header.
- `references_header`: original References header.
- `parent_message_id`: local FK to the direct parent when resolved.
- `thread_id`: local conversation grouping.

Use In-Reply-To first, then References, then conservative fallback heuristics. Never group solely by subject. A reply to an older message must remain a child of that older message, not automatically become a child of the latest message. Handle messages arriving out of order by reconciling unresolved parent references later. Deduplicate inbound delivery using mailbox identity plus RFC Message-ID, with a fallback fingerprint for malformed messages.

Keep a stable thread root and deterministic ordering (sent/received timestamp plus a stable tie-breaker). A missing or malformed Message-ID must not crash ingestion.

### Mailbox state belongs to membership, not the global message

Read/unread, folder placement, archive/trash state and per-mailbox visibility belong to a mailbox-message relation. A message delivered to two HPSA aliases can therefore appear in both without duplicating its MIME content.

Starred and important should be labels/flags attached at the appropriate mailbox-message or message scope. Decide scope explicitly; for an email client, mailbox-specific state is the safer default. Custom labels should be separate records and many-to-many associations.

## Target logical tables

The current Worker README names nine existing tables: `users`, `mailboxes`, `folders`, `threads`, `messages`, `contacts`, `drafts`, `attachments` and `device_tokens`. Their actual columns, constraints and indexes must be audited before changing them.

The target model is the following. Existing tables should be extended or reused where they already serve the same purpose; do not create duplicate parallel tables blindly.

### Accounts and local mailboxes

- **users** — login identity, password hash, account status, created/updated timestamps.
- **mailboxes** — owned sender/receiving identities, address, display name, role, enabled state and user FK.
- **folders** — mailbox-scoped system/custom folders; stable type key for Inbox, Sent, Drafts, Archive, Trash and Spam.
- **contacts** — user- or mailbox-scoped contacts, normalised email, display name, source and last-used timestamp.

A single HPSA account owns the seven configured sender identities. They are not seven independent login accounts. If multi-user access is introduced later, add an explicit mailbox-access relation rather than sharing credentials.

### Messages and conversations

- **threads** — conversation identity, owner/user, stable root message, subject snapshot, participant summary, latest activity timestamp and optional muted/closed state.
- **messages** — one row per email; thread FK, sender name/address, subject, text and HTML bodies, RFC header data, message-id, in-reply-to, references, sent/received timestamps, direction, MIME metadata and ingestion status.
- **message_recipients** — message FK, recipient type (to/cc/bcc), address, display name and ordering.
- **mailbox_messages** — mailbox FK, message FK, folder FK, read state, starred/important state if mailbox-scoped, archived/trash timestamps and membership timestamps. Enforce uniqueness for a message/mailbox pair where one membership is intended.
- **message_labels** and a join table — custom labels and their associations, with explicit mailbox/user scope.

Use foreign keys, uniqueness constraints and indexes for all lookup paths. Avoid storing recipient lists only as JSON: structured recipient rows are needed for filtering, display and correct reply-all construction. JSON may still be retained for raw header fidelity.

### Drafts and attachments

- **drafts** — owner/mailbox, optional thread and draft-message references, recipients, subject/body, version, updated timestamp and send-in-progress state. Autosave should be idempotent and should not create a new draft on every keystroke.
- **attachments** — message/draft FK, R2 object key, filename, MIME type, byte size, content disposition, Content-ID, checksum, inline flag and scan/processing state.

Keep binary content out of D1. Store original RFC822 messages and attachment/inline-image bytes in private R2. Store metadata and object keys in D1. Preserve MIME part relationships so multipart/related inline images render correctly. Use authorised Worker endpoints or short-lived signed access rather than exposing private bucket objects publicly.

### Delivery, reliability and synchronisation

- **outbox** — one durable send job per outgoing message, unique idempotency key, status, attempt count, next-attempt time, provider message ID, last error and timestamps.
- **delivery_events** — provider event ID, message/outbox reference, event type, recipient, event timestamp and raw/minimised event payload. Deduplicate webhook events by provider event ID.
- **sync_events** — monotonically ordered change cursor scoped to account/device strategy, entity type/id, operation and timestamp. Do not rely on timestamps alone as a cursor.
- **device_tokens** — user/device token, platform, last-seen and enabled state.

Use Cloudflare Queues to wake/dispatch outbox work if appropriate, but treat the D1 outbox as the durable source of truth. Queue delivery is at-least-once: make processing idempotent, track attempts and prevent duplicate submission where possible. Do not claim exactly-once email delivery; provider acceptance followed by a Worker crash creates an unavoidable ambiguity that needs a reconciliation policy.

### Search

Use SQLite FTS5 for message subject/body/sender search if supported by the chosen D1 configuration. Maintain the FTS index transactionally or through a reliable update path. Use normal B-tree indexes for exact address, thread, folder, timestamp and state filters. Search results must remain scoped to the authenticated user and mailbox.

## Essential indexes and constraints

Final index definitions depend on the audited schema and query patterns, but the design requires indexes for:

- `messages(thread_id, sent_at, received_at)`
- Unique normalised RFC Message-ID where the chosen deduplication scope permits it.
- `messages(parent_message_id)`
- `message_recipients(message_id, recipient_type)` and normalised address lookup.
- `mailbox_messages(mailbox_id, folder_id, is_read, updated_at)`
- `mailbox_messages(mailbox_id, message_id)` unique.
- `threads(user_id, latest_activity_at)`
- `attachments(message_id)`
- `outbox(status, next_attempt_at)` and unique idempotency key.
- `sync_events(user_id, sequence)` unique/ordered.
- `delivery_events(provider_event_id)` unique.

Use SQLite foreign keys with deliberate ON DELETE behavior. Prefer soft-delete/tombstone semantics for synchronisation; do not cascade-delete an email's R2 objects until retention and recovery rules are explicit.

## Inbound processing

1. Accept the Email Routing message.
2. Resolve all matching local recipient mailboxes.
3. Persist the original raw message to private R2 using a stable, collision-safe key.
4. Parse MIME with a Worker-compatible parser.
5. Deduplicate the message.
6. Resolve thread and parent using Message-ID, In-Reply-To and References.
7. Insert message, recipients, mailbox memberships and attachment metadata consistently.
8. Store attachment and inline content in R2.
9. Update thread activity and participant summaries.
10. Emit sync events.
11. Forward to the external Gmail archive only according to the configured forwarding policy; forwarding failure must not silently erase the local archive.

Use an ingestion status/retry mechanism so partial R2/D1 failures can be recovered. R2 and D1 do not share a transaction, so the workflow must be idempotent and repairable.

## Outbound processing

1. Validate the authenticated user and selected sender mailbox.
2. Validate sender authorisation and recipients.
3. Persist the outgoing message and structured recipients.
4. Create an outbox job with a unique idempotency key.
5. Submit via the selected transport (Brevo API or SMTP); keep the transport behind one interface.
6. Persist provider acceptance ID and submission status.
7. Process delivery/bounce events and update delivery state.
8. Emit sync events.

SMTP versus HTTP API is a transport choice; it must not change the message/thread schema. Keep provider credentials in Worker secrets, never in Android.

## Android synchronisation contract

Use a monotonically increasing cursor. The client asks for changes after its last acknowledged cursor and receives created/updated/deleted/tombstoned entities. The server must scope every response to the authenticated user and permitted mailboxes. Support pagination, cursor expiry/reset and idempotent replay. Push notifications are hints to sync, not the source of truth.

## D1 and R2 considerations

- D1 is SQLite; use prepared statements/bind parameters and indexes aligned to actual queries.
- Keep large MIME bodies and binary content out of oversized rows where practical; D1 has row-size and database storage limits.
- Use D1 batch/transaction facilities for related relational writes, but remember R2 operations are outside the D1 transaction.
- Track `rows_read` and query performance to identify scans.
- Keep private R2 objects private; authorise downloads through the Worker.
- Apply retention and deletion rules before implementing permanent purge.

## Implementation plan

1. **Audit only:** inspect live D1 schema (tables, columns, indexes, foreign keys), existing data, every Worker SQL query, API response shapes and Android models. No schema writes during this step.
2. **Blueprint:** map current columns to this target, identify safe additive changes and any incompatible assumptions. Produce reviewed SQL for manual execution in the Cloudflare D1 console. Do not commit D1 SQL migrations to this repository.
3. **Core data model:** implement message identity, recipient rows, mailbox membership, parent links, constraints and indexes.
4. **Inbound correctness:** MIME parsing, deduplication, thread reconstruction, out-of-order reconciliation and R2 recovery.
5. **Outbound reliability:** drafts, outbox, idempotency, delivery events and provider transport adapter.
6. **Mailbox features:** folders, labels, search, read state, pagination and multi-mailbox behavior.
7. **Sync and push:** cursor-based sync, tombstones, device registration and push hints.
8. **Validation:** tests for branching replies, missing/out-of-order parents, duplicate delivery, multi-recipient/multi-mailbox delivery, MIME alternatives, inline images, attachments, retries and concurrent sync.

## Acceptance criteria

- A reply to any message nests under that exact parent, including branching replies.
- Messages with the same subject do not merge without stronger thread evidence.
- Duplicate inbound delivery does not create duplicate messages or attachments.
- A message delivered to multiple local aliases is stored once and has separate mailbox membership/state.
- To/Cc/Bcc are retained and reply-all excludes the current sender and duplicates.
- HTML, plain text, inline images and regular attachments survive MIME parsing.
- Sending failures remain visible and retryable without silently losing drafts or creating avoidable duplicate sends.
- Folder, label and read state synchronise across devices.
- Every endpoint and query enforces authenticated account/mailbox ownership.
- Search and pagination use indexed, user-scoped queries.
- No SQL migration files are committed; reviewed SQL is applied through the Cloudflare D1 console.
