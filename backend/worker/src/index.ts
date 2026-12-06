import PostalMime from "postal-mime";
import {
  WorkerMailer,
  InvalidEmailError,
  InvalidContentError,
  SmtpAuthError,
  SmtpConnectionError,
  SmtpRecipientError
} from "@workermailer/smtp";

export interface Env {
  DB: D1Database;
  ATTACHMENTS: R2Bucket;
  AUTH_SECRET: string;
  BREVO_SMTP_USERNAME?: string;
  BREVO_SMTP_KEY?: string;
  OWNER_SETUP_SECRET?: string;
  APP_ORIGIN?: string;
  ASSETS: Fetcher;
}

type AuthedRequest = Request & { userId?: string };
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const encoder = new TextEncoder();

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}
function cors(request: Request, response: Response, env: Env): Response {
  const origin = request.headers.get("Origin") || "";
  const allowed = env.APP_ORIGIN ? origin === env.APP_ORIGIN : origin.length === 0;
  const headers = new Headers(response.headers);
  if (allowed && origin) headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Authorization,Content-Type");
  headers.set("Vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}
function id(): string { return crypto.randomUUID(); }
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}
async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
function b64url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromB64url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}
async function hmac(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}
async function issueToken(userId: string, secret: string): Promise<string> {
  const header = b64url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = b64url(encoder.encode(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30 })));
  const input = header + "." + payload;
  return input + "." + b64url(await hmac(secret, input));
}
async function verifyToken(token: string, secret: string): Promise<string | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const expected = await hmac(secret, parts[0] + "." + parts[1]);
    const actual = fromB64url(parts[2]);
    if (expected.length !== actual.length) return null;
    let mismatch = 0;
    for (let i = 0; i < expected.length; i++) mismatch |= expected[i] ^ actual[i];
    if (mismatch) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(parts[1]))) as { sub?: string; exp?: number };
    return payload.sub && payload.exp && payload.exp > Date.now() / 1000 ? payload.sub : null;
  } catch {
    return null;
  }
}
async function passwordHash(password: string, salt = crypto.getRandomValues(new Uint8Array(16))): Promise<{ salt: string; hash: string }> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, material, 256);
  return { salt: b64url(salt), hash: b64url(new Uint8Array(bits)) };
}
async function authenticate(request: Request, env: Env): Promise<string | null> {
  const value = request.headers.get("Authorization") || "";
  if (!value.startsWith("Bearer ")) return null;
  const userId = await verifyToken(value.slice(7), env.AUTH_SECRET);
  if (!userId) return null;
  const user = await env.DB.prepare("SELECT id FROM users WHERE id=? AND status='active'")
    .bind(userId).first<{ id: string }>();
  return user?.id || null;
}
async function body<T>(request: Request): Promise<T> {
  return await request.json() as T;
}
function routeId(path: string, prefix: string): string | null {
  const rest = path.slice(prefix.length).split("/")[0];
  return rest && rest !== " " ? decodeURIComponent(rest) : null;
}
async function sendViaBrevoSmtp(
  env: Env,
  senderEmail: string,
  senderName: string,
  to: string[],
  cc: string[],
  bcc: string[],
  subject: string,
  html: string,
  textBody: string,
  rfcMessageId: string,
  threadingHeaders: { inReplyTo?: string; references?: string[] } = {},
  attachments: Array<{filename:string;content:string;mimeType:string;cid?:string;inline?:boolean}> = []
): Promise<string> {
  if (!env.BREVO_SMTP_USERNAME || !env.BREVO_SMTP_KEY) {
    throw new Error("Brevo SMTP credentials are not configured");
  }

  // BCC recipients are delivered through SMTP RCPT TO. The library also
  // generates a BCC header, so override it with a generic group to protect
  // blind-copy addresses from appearing in the delivered message headers.
  let smtpResponse = "";
  const mailer = await WorkerMailer.connect({
    host: "smtp-relay.brevo.com",
    port: 587,
    secure: false,
    startTls: true,
    authType: "plain",
    credentials: {
      username: env.BREVO_SMTP_USERNAME,
      password: env.BREVO_SMTP_KEY
    },
    socketTimeoutMs: 20000,
    responseTimeoutMs: 30000,
    hooks: { onSent: (_email, response) => { smtpResponse = response; } }
  });

  try {
    await mailer.send({
      from: { email: senderEmail, name: senderName },
      to,
      ...(cc.length ? { cc } : {}),
      ...(bcc.length ? { bcc } : {}),
      subject,
      html,
      text: textBody || undefined,
      ...(attachments.length ? { attachments } : {}),
      headers: {
        "Message-ID": rfcMessageId,
        ...(threadingHeaders.inReplyTo ? { "In-Reply-To": threadingHeaders.inReplyTo } : {}),
        ...(threadingHeaders.references?.length ? { "References": threadingHeaders.references.join(" ") } : {}),
        ...(bcc.length ? { "BCC": "undisclosed-recipients:;" } : {})
      }
    });
  } finally {
    await mailer.close();
  }
  if (!smtpResponse) throw new Error("SMTP send completed without a server acceptance response");
  return smtpResponse;
}

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  const method = request.method;

  if (method === "GET" && path === "/health") return json({ ok: true, service: "hpsa-mail-api", version: 1 });

  if (method === "GET" && path === "/api/auth/status") {
    const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{ count: number }>();
    return json({ initialized: (row?.count || 0) > 0 });
  }

  if (method === "POST" && path === "/api/auth/register") {
    // One-time owner bootstrap only. There is no public account registration.
    const input = await body<{ email: string; password: string; setupKey: string }>(request);
    const email = input.email?.trim().toLowerCase();
    if (!env.OWNER_SETUP_SECRET || input.setupKey !== env.OWNER_SETUP_SECRET) {
      return fail("Account setup is not authorised", 403);
    }
    if (email !== "contact@hyperproduction.co.za") {
      return fail("Only the primary HPSA mailbox can initialise this account", 403);
    }
    if (!input.password || input.password.length < 12) {
      return fail("Password must be at least 12 characters", 400);
    }

    const userId = id();
    const displayName = "Hyper Production (SA)";
    const credential = await passwordHash(input.password);
    const createdAt = new Date().toISOString();
    const inserted = await env.DB.prepare(
      "INSERT INTO users (id,email,display_name,password_salt,password_hash,created_at) SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM users)"
    ).bind(userId, email, displayName, credential.salt, credential.hash, createdAt).run();
    if ((inserted.meta?.changes || 0) !== 1) {
      return fail("The HPSA owner account has already been initialised. Public registration is disabled.", 409);
    }

    const now = createdAt;
    const mailboxIdentities = [
      { email: "contact@hyperproduction.co.za", name: "Hyper Production (SA)", primary: true },
      { email: "demo@hyperproduction.co.za", name: "Demo Dept", primary: false },
      { email: "legal@hyperproduction.co.za", name: "Legal Dept", primary: false },
      { email: "info@hyperproduction.co.za", name: "Mahlogonolo Dinake", primary: false },
      { email: "shop@hyperproduction.co.za", name: "Mahlogonolo Dinake", primary: false },
      { email: "promo@hyperproduction.co.za", name: "Promo Dept", primary: false },
      { email: "services@hyperproduction.co.za", name: "Service Dept", primary: false }
    ];
    try {
      await env.DB.batch([
        ...mailboxIdentities.map(mailbox => env.DB.prepare(
          "INSERT INTO mailboxes (id,user_id,email,name,is_primary,created_at) VALUES (?,?,?,?,?,?)"
        ).bind(id(), userId, mailbox.email, mailbox.name, mailbox.primary ? 1 : 0, now)),
        env.DB.prepare("INSERT INTO folders (id,user_id,name,system_key,created_at) VALUES (?,?,?,?,?)").bind(id(), userId, "Inbox", "inbox", now),
        env.DB.prepare("INSERT INTO folders (id,user_id,name,system_key,created_at) VALUES (?,?,?,?,?)").bind(id(), userId, "Sent", "sent", now),
        env.DB.prepare("INSERT INTO folders (id,user_id,name,system_key,created_at) VALUES (?,?,?,?,?)").bind(id(), userId, "Drafts", "drafts", now),
        env.DB.prepare("INSERT INTO folders (id,user_id,name,system_key,created_at) VALUES (?,?,?,?,?)").bind(id(), userId, "Trash", "trash", now),
        env.DB.prepare("INSERT INTO folders (id,user_id,name,system_key,created_at) VALUES (?,?,?,?,?)").bind(id(), userId, "Spam", "spam", now)
      ]);
      } catch (error) {
      // Do not leave a half-provisioned owner account if mailbox/folder setup fails.
      await env.DB.prepare("DELETE FROM users WHERE id=?").bind(userId).run();
      throw error;
    }
    return json({ token: await issueToken(userId, env.AUTH_SECRET), user: { id: userId, email, displayName } }, 201);
  }

  if (method === "POST" && path === "/api/auth/login") {
    const input = await body<{ email: string; password: string }>(request);
    const email = input.email?.trim().toLowerCase() || "";
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const attemptKey = await sha256Hex(email + "|" + ip);
    const now = new Date().toISOString();
    const activeLock = await env.DB.prepare("SELECT locked_until FROM login_attempts WHERE attempt_key=? AND locked_until>?").bind(attemptKey,now).first<{locked_until:string}>();
    if (activeLock) return fail("Too many login attempts. Try again later.",429);
    // Expired cooldowns start a fresh attempt window instead of immediately re-locking.
    await env.DB.prepare("UPDATE login_attempts SET attempt_count=0,window_started_at=?,locked_until=NULL,updated_at=? WHERE attempt_key=? AND locked_until IS NOT NULL AND locked_until<=?")
      .bind(now,now,attemptKey,now).run();
    const user = await env.DB.prepare("SELECT id,password_salt,password_hash,email,display_name FROM users WHERE email=? AND status='active'")
      .bind(email).first<{ id: string; password_salt: string; password_hash: string; email: string; display_name: string }>();
    const computed = user ? await passwordHash(input.password || "", fromB64url(user.password_salt)) : null;
    if (!user || computed?.hash !== user.password_hash) {
      const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      await env.DB.prepare("INSERT INTO login_attempts (attempt_key,window_started_at,attempt_count,updated_at) VALUES (?,?,1,?) ON CONFLICT(attempt_key) DO UPDATE SET attempt_count=CASE WHEN login_attempts.window_started_at<? THEN 1 ELSE login_attempts.attempt_count+1 END,window_started_at=CASE WHEN login_attempts.window_started_at<? THEN excluded.window_started_at ELSE login_attempts.window_started_at END,updated_at=excluded.updated_at")
        .bind(attemptKey,now,now,windowStart,windowStart).run();
      const attempts = await env.DB.prepare("SELECT attempt_count FROM login_attempts WHERE attempt_key=?").bind(attemptKey).first<{attempt_count:number}>();
      if ((attempts?.attempt_count || 0) >= 5) {
        const lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await env.DB.prepare("UPDATE login_attempts SET locked_until=?,updated_at=? WHERE attempt_key=?").bind(lockedUntil,now,attemptKey).run();
        return fail("Too many login attempts. Try again in 15 minutes.",429);
      }
      return fail("Invalid email or password", 401);
    }
    await env.DB.prepare("DELETE FROM login_attempts WHERE attempt_key=?").bind(attemptKey).run();
    return json({ token: await issueToken(user.id, env.AUTH_SECRET), user: { id: user.id, email: user.email, displayName: user.display_name } });
  }

  const userId = await authenticate(request, env);
  if (!userId) return fail("Authentication required", 401);

  if (method === "GET" && path === "/api/me") {
    const user = await env.DB.prepare("SELECT id,email,display_name,created_at FROM users WHERE id=?").bind(userId).first();
    return user ? json(user) : fail("Account not found", 404);
  }

  if (method === "GET" && path === "/api/mailboxes") {
    const rows = await env.DB.prepare("SELECT id,email,name,is_primary,created_at FROM mailboxes WHERE user_id=? ORDER BY is_primary DESC").bind(userId).all();
    return json(rows.results);
  }

  if (method === "GET" && path === "/api/folders") {
    const rows = await env.DB.prepare("SELECT id,name,system_key FROM folders WHERE user_id=? ORDER BY created_at").bind(userId).all();
    return json(rows.results);
  }

  if (method === "GET" && path === "/api/threads") {
    const folder = url.searchParams.get("folder") || "inbox";
    const requestedMailboxId = url.searchParams.get("mailboxId") || "";
    const primaryMailbox = await env.DB.prepare("SELECT id FROM mailboxes WHERE user_id=? AND is_primary=1 AND is_enabled=1").bind(userId).first<{id:string}>();
    const mailboxId = requestedMailboxId || primaryMailbox?.id || "";
    const mailbox = await env.DB.prepare("SELECT id FROM mailboxes WHERE id=? AND user_id=? AND is_enabled=1").bind(mailboxId,userId).first();
    if (!mailbox) return fail("Mailbox not found",404);
    const folderFilter = folder === "starred" ? "t.is_starred=1 AND t.is_trashed=0"
      : folder === "important" ? "t.is_important=1 AND t.is_trashed=0"
      : folder === "sent" ? "EXISTS (SELECT 1 FROM messages sent_message WHERE sent_message.thread_id=t.id AND sent_message.sent_at IS NOT NULL) AND t.is_trashed=0"
      : folder === "archive" ? "t.is_archived=1 AND t.is_trashed=0"
      : folder === "trash" ? "t.is_trashed=1"
      : folder === "spam" ? "t.folder_key='spam' AND t.is_trashed=0"
      : "t.folder_key='inbox' AND t.is_archived=0 AND t.is_trashed=0";
    const query = url.searchParams.get("q")?.trim() || "";
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 40), 1), 100);
    const before = url.searchParams.get("before") || "";
    const rows = await env.DB.prepare(`SELECT t.id,t.subject,t.snippet,t.last_message_at,t.message_count,t.is_read,t.is_starred,t.is_important,t.is_archived,t.is_trashed,
      (SELECT GROUP_CONCAT(DISTINCT m.from_name) FROM messages m WHERE m.thread_id=t.id) AS participants
      FROM threads t WHERE t.user_id=? AND t.mailbox_id=? AND ${folderFilter} AND (?='' OR t.subject LIKE '%'||?||'%' OR t.snippet LIKE '%'||?||'%' OR t.id IN (SELECT thread_id FROM messages WHERE user_id=? AND mailbox_id=? AND (from_email LIKE '%'||?||'%' OR body_text LIKE '%'||?||'%')))
      AND (?='' OR t.last_message_at<?) ORDER BY t.last_message_at DESC LIMIT ?`)
      .bind(userId, mailboxId, query, query, query, userId, mailboxId, query, query, before, before, limit).all();
    return json({ threads: rows.results, nextBefore: rows.results.length === limit ? (rows.results[rows.results.length - 1] as {last_message_at:string}).last_message_at : null });
  }

  if (method === "GET" && path.startsWith("/api/threads/")) {
    const threadId = routeId(path, "/api/threads/");
    const mailboxId = url.searchParams.get("mailboxId") || "";
    const thread = await env.DB.prepare("SELECT * FROM threads WHERE id=? AND user_id=? AND (?='' OR mailbox_id=?)").bind(threadId, userId, mailboxId, mailboxId).first();
    if (!thread) return fail("Thread not found", 404);
    const messages = await env.DB.prepare("SELECT id,from_name,from_email,to_json,cc_json,bcc_json,subject,body_text,body_html,received_at,sent_at,is_read,headers_json,attachment_json,provider_message_id FROM messages WHERE thread_id=? AND user_id=? ORDER BY COALESCE(sent_at,received_at)")
      .bind(threadId, userId).all();
    return json({ thread, messages: messages.results });
  }

  if (method === "GET" && path === "/api/contacts") {
    const q = url.searchParams.get("q")?.trim() || "";
    const rows = await env.DB.prepare("SELECT id,name,email,company,last_used_at FROM contacts WHERE user_id=? AND (?='' OR name LIKE '%'||?||'%' OR email LIKE '%'||?||'%') ORDER BY last_used_at DESC LIMIT 30")
      .bind(userId, q, q, q).all();
    return json(rows.results);
  }

  if (path === "/api/contacts" && method === "POST") {
    const input = await body<{ name: string; email: string; company?: string }>(request);
    const email = input.email?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Valid email is required");
    const contactId = id();
    await env.DB.prepare("INSERT INTO contacts (id,user_id,name,email,company,created_at,last_used_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id,email) DO UPDATE SET name=excluded.name,company=excluded.company")
      .bind(contactId, userId, input.name?.trim() || email, email, input.company || null, new Date().toISOString(), new Date().toISOString()).run();
    return json(await env.DB.prepare("SELECT id,name,email,company FROM contacts WHERE user_id=? AND email=?").bind(userId,email).first(), 201);
  }

  if (path.startsWith("/api/contacts/") && method === "DELETE") {
    const contactId = routeId(path, "/api/contacts/");
    await env.DB.prepare("DELETE FROM contacts WHERE id=? AND user_id=?").bind(contactId,userId).run();
    return json({ ok: true });
  }

  if (method === "POST" && path === "/api/drafts") {
    const input = await body<{ id?: string; mailboxId: string; threadId?: string; to: string[]; cc?: string[]; bcc?: string[]; subject?: string; bodyText?: string; bodyHtml?: string; attachments?: string[] }>(request);
    const ownedMailbox = await env.DB.prepare("SELECT id FROM mailboxes WHERE id=? AND user_id=? AND is_enabled=1")
      .bind(input.mailboxId, userId).first();
    if (!ownedMailbox) return fail("Mailbox not found", 404);
    if (input.threadId) {
      const ownedThread = await env.DB.prepare("SELECT id FROM threads WHERE id=? AND user_id=? AND mailbox_id=?")
        .bind(input.threadId, userId, input.mailboxId).first();
      if (!ownedThread) return fail("Thread not found", 404);
    }
    const draftId = input.id || id();
    const existingDraft = await env.DB.prepare("SELECT id,mailbox_id FROM drafts WHERE id=? AND user_id=?").bind(draftId,userId).first<{id:string;mailbox_id:string}>();
    if (existingDraft && existingDraft.mailbox_id !== input.mailboxId) return fail("Draft not found",404);
    const attachmentIds = [...new Set(input.attachments || [])];
    if (attachmentIds.length > 20) return fail("A maximum of 20 attachments is allowed",413);
    if (attachmentIds.length) {
      const ownedAttachments = await env.DB.prepare("SELECT id,draft_id,message_id FROM attachments WHERE user_id=? AND id IN (" + attachmentIds.map(() => "?").join(",") + ")")
        .bind(userId,...attachmentIds).all<{id:string;draft_id:string|null;message_id:string|null}>();
      if (ownedAttachments.results.length !== attachmentIds.length) return fail("One or more attachments are unavailable",404);
      if (ownedAttachments.results.some(row => row.message_id || (row.draft_id && row.draft_id !== draftId))) {
        return fail("One or more attachments are already assigned to another message or draft",409);
      }
    }
    const previousDraftAttachments = await env.DB.prepare("SELECT id,object_key FROM attachments WHERE user_id=? AND draft_id=?")
      .bind(userId,draftId).all<{id:string;object_key:string}>();
    for (const attachment of previousDraftAttachments.results) {
      if (!attachmentIds.includes(attachment.id)) {
        await env.ATTACHMENTS.delete(attachment.object_key);
        await env.DB.prepare("DELETE FROM attachments WHERE id=? AND user_id=?").bind(attachment.id,userId).run();
      }
    }
    const now = new Date().toISOString();
    await env.DB.prepare(`INSERT INTO drafts (id,user_id,mailbox_id,thread_id,to_json,cc_json,bcc_json,subject,body_text,body_html,attachment_ids_json,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET to_json=excluded.to_json,cc_json=excluded.cc_json,bcc_json=excluded.bcc_json,subject=excluded.subject,body_text=excluded.body_text,body_html=excluded.body_html,attachment_ids_json=excluded.attachment_ids_json,updated_at=excluded.updated_at WHERE drafts.user_id=excluded.user_id AND drafts.mailbox_id=excluded.mailbox_id`)
      .bind(draftId,userId,input.mailboxId,input.threadId || null,JSON.stringify(input.to || []),JSON.stringify(input.cc || []),JSON.stringify(input.bcc || []),input.subject || "",input.bodyText || "",input.bodyHtml || "",JSON.stringify(attachmentIds),now).run();
    await env.DB.prepare("UPDATE attachments SET draft_id=NULL WHERE user_id=? AND draft_id=?").bind(userId,draftId).run();
    await env.DB.prepare("UPDATE attachments SET draft_id=?,message_id=NULL WHERE user_id=? AND id IN (" + (attachmentIds.length ? attachmentIds.map(() => "?").join(",") : "''") + ")").bind(draftId,userId,...attachmentIds).run();
    return json({ id: draftId, updatedAt: now }, 201);
  }

  if (method === "GET" && path === "/api/drafts") {
    const mailboxId = url.searchParams.get("mailboxId") || "";
    const rows = await env.DB.prepare("SELECT * FROM drafts WHERE user_id=? AND (?='' OR mailbox_id=?) ORDER BY updated_at DESC")
      .bind(userId,mailboxId,mailboxId).all();
    return json(rows.results);
  }

  if (path.startsWith("/api/drafts/") && method === "DELETE") {
    const draftId = routeId(path,"/api/drafts/");
    const attachments = await env.DB.prepare("SELECT id,object_key FROM attachments WHERE user_id=? AND draft_id=?")
      .bind(userId,draftId).all<{id:string;object_key:string}>();
    for (const attachment of attachments.results) {
      await env.ATTACHMENTS.delete(attachment.object_key);
      await env.DB.prepare("DELETE FROM attachments WHERE id=? AND user_id=?").bind(attachment.id,userId).run();
    }
    await env.DB.prepare("DELETE FROM drafts WHERE id=? AND user_id=?").bind(draftId,userId).run();
    return json({ ok: true });
  }

  if (method === "GET" && path === "/api/outbox") {
    const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    // A Worker can be terminated between SMTP acceptance and D1 finalization.
    // Mark old in-flight rows as uncertain; never blindly submit them again.
    await env.DB.prepare("UPDATE outbox SET status='deferred',last_error='Send did not reach a confirmed final state. Check Sent before retrying.',updated_at=? WHERE user_id=? AND status='processing' AND updated_at<?")
      .bind(new Date().toISOString(),userId,cutoff).run();
    const rows = await env.DB.prepare(`SELECT o.id,o.mailbox_id,o.thread_id,o.message_id,o.provider_message_id,
      o.status,o.attempt_count,o.last_error,o.created_at,o.updated_at,o.accepted_at,
      (SELECT e.payload_json FROM delivery_events e WHERE e.outbox_id=o.id ORDER BY e.event_at DESC LIMIT 1) AS latest_event_json
      FROM outbox o WHERE o.user_id=? ORDER BY o.created_at DESC LIMIT 100`)
      .bind(userId).all();
    return json({ sends: rows.results });
  }

  if (method === "POST" && path === "/api/send") {
    const input = await body<{ mailboxId: string; threadId?: string; to: string[]; cc?: string[]; bcc?: string[]; subject: string; bodyText: string; bodyHtml?: string; draftId?: string; attachmentIds?: string[]; idempotencyKey?: string }>(request);
    if (typeof input.mailboxId !== "string" || !input.mailboxId.trim()) return fail("Sender mailbox is required");
    if (input.threadId !== undefined && typeof input.threadId !== "string") return fail("Invalid thread ID");
    if (input.draftId !== undefined && (typeof input.draftId !== "string" || !input.draftId.trim())) return fail("Invalid draft ID");
    if (input.idempotencyKey !== undefined && (typeof input.idempotencyKey !== "string" || !input.idempotencyKey.trim())) return fail("Invalid idempotency key");
    if (input.attachmentIds !== undefined && (!Array.isArray(input.attachmentIds) || input.attachmentIds.some(value => typeof value !== "string" || !value.trim()))) return fail("Invalid attachment list");
    const cleanAddresses = (value: unknown): string[] => Array.isArray(value)
      ? [...new Set(value.map(address => typeof address === "string" ? address.trim().toLowerCase() : "").filter(Boolean))]
      : [];
    const to = cleanAddresses(input.to);
    const cc = cleanAddresses(input.cc);
    const bcc = cleanAddresses(input.bcc);
    const subject = typeof input.subject === "string" ? input.subject.trim() : "";
    const bodyText = typeof input.bodyText === "string" ? input.bodyText : "";
    const bodyHtml = typeof input.bodyHtml === "string" ? input.bodyHtml : "";
    if (![...to,...cc,...bcc].length || (!subject && !bodyText.trim() && !bodyHtml.trim())) return fail("Recipients and message content are required");
    const mailbox = await env.DB.prepare("SELECT email,name FROM mailboxes WHERE id=? AND user_id=? AND is_enabled=1").bind(input.mailboxId,userId).first<{email:string;name:string}>();
    if (!mailbox) return fail("Mailbox not found",404);
    const stableRequestKey = input.draftId || input.idempotencyKey || "";
    if (stableRequestKey) {
      const completed = await env.DB.prepare("SELECT status,thread_id,message_id FROM outbox WHERE idempotency_key=?")
        .bind(userId + ":" + stableRequestKey).first<{status:string;thread_id:string|null;message_id:string|null}>();
      if (completed && (completed.status === "accepted" || completed.status === "delivered")) {
        return json({ok:true,duplicate:true,threadId:completed.thread_id,messageId:completed.message_id},202);
      }
    }
    const allRecipients = [...to,...cc,...bcc];
    if (allRecipients.some(address => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))) return fail("One or more recipient addresses are invalid");
    const attachmentIds = [...new Set(input.attachmentIds || [])];
    if (attachmentIds.length > 20) return fail("A maximum of 20 attachments is allowed",413);
    let staleDraftAttachments: Array<{id:string;object_key:string}> = [];
    if (input.draftId) {
      const ownedDraft = await env.DB.prepare("SELECT id FROM drafts WHERE id=? AND user_id=? AND mailbox_id=?")
        .bind(input.draftId,userId,input.mailboxId).first();
      if (!ownedDraft) {
        const completed = await env.DB.prepare("SELECT status,thread_id,message_id FROM outbox WHERE idempotency_key=?")
          .bind(userId + ":" + input.draftId).first<{status:string;thread_id:string|null;message_id:string|null}>();
        if (completed && (completed.status === "accepted" || completed.status === "delivered")) {
          return json({ok:true,duplicate:true,threadId:completed.thread_id,messageId:completed.message_id},202);
        }
        return fail("Draft not found",404);
      }
      staleDraftAttachments = (await env.DB.prepare("SELECT id,object_key FROM attachments WHERE user_id=? AND draft_id=?")
        .bind(userId,input.draftId).all<{id:string;object_key:string}>()).results
        .filter(row => !attachmentIds.includes(row.id));
    }
    const attachmentRows = attachmentIds.length
      ? await env.DB.prepare("SELECT id,object_key,file_name,content_type,size_bytes,draft_id,message_id,content_id,is_inline FROM attachments WHERE user_id=? AND id IN (" + attachmentIds.map(() => "?").join(",") + ")")
          .bind(userId,...attachmentIds).all<{id:string;object_key:string;file_name:string;content_type:string;size_bytes:number;draft_id:string|null;message_id:string|null;content_id:string|null;is_inline:number}>()
      : { results: [] as Array<{id:string;object_key:string;file_name:string;content_type:string;size_bytes:number;draft_id:string|null;message_id:string|null;content_id:string|null;is_inline:number}> };
    if (attachmentRows.results.length !== attachmentIds.length) return fail("One or more attachments are unavailable",404);
    if (attachmentRows.results.some(row => row.message_id || (row.draft_id && row.draft_id !== input.draftId))) return fail("One or more attachments are already assigned to another message or draft",409);
    const totalAttachmentBytes = attachmentRows.results.reduce((sum,row) => sum + row.size_bytes,0);
    if (totalAttachmentBytes > 20 * 1024 * 1024) return fail("Combined attachments exceed 20 MB",413);
    const outgoingAttachments: Array<{filename:string;content:string;mimeType:string;cid?:string;inline?:boolean}> = [];
    for (const row of attachmentRows.results) {
      const object = await env.ATTACHMENTS.get(row.object_key);
      if (!object) return fail("An attachment file is missing from storage",404);
      outgoingAttachments.push({
        filename: row.file_name,
        content: bytesToBase64(new Uint8Array(await object.arrayBuffer())),
        mimeType: row.content_type,
        ...(row.is_inline && row.content_id ? { cid: row.content_id.replace(/^<|>$/g,""), inline: true } : {})
      });
    }
    const now = new Date().toISOString();
    let threadingHeaders: { inReplyTo?: string; references: string[] } = { references: [] };
    let parentMessageRowId: string | null = null;
    if (input.threadId) {
      const ownedThread = await env.DB.prepare("SELECT id FROM threads WHERE id=? AND user_id=? AND mailbox_id=?")
        .bind(input.threadId, userId, input.mailboxId).first();
      if (!ownedThread) return fail("Thread not found", 404);
      const parent = await env.DB.prepare("SELECT id,headers_json,provider_message_id FROM messages WHERE thread_id=? AND user_id=? ORDER BY COALESCE(sent_at,received_at) DESC LIMIT 1")
        .bind(input.threadId, userId).first<{id:string;headers_json:string;provider_message_id:string|null}>();
      if (parent) {
        parentMessageRowId = parent.id;
        const parentHeaders = (() => { try { return JSON.parse(parent.headers_json || "{}") as {messageId?:string;references?:string[];inReplyTo?:string}; } catch { return {}; } })();
        const parentMessageId = parentHeaders.messageId || parent.provider_message_id || "";
        const previousReferences = Array.isArray(parentHeaders.references) ? parentHeaders.references : [];
        const chain = [...previousReferences, ...(parentMessageId ? [parentMessageId] : [])];
        threadingHeaders = {
          ...(parentMessageId ? { inReplyTo: parentMessageId } : {}),
          references: [...new Set(chain)].slice(-50)
        };
      }
    }
    const threadId = input.threadId || id();
    const messageId = id();
    const rfcMessageId = "<" + messageId + "@hyperproduction.co.za>";

    // Draft IDs provide a naturally stable key across retries. Non-draft
    // clients may supply their own stable key; preserve compatibility for
    // older clients by generating one when they do not.
    const suppliedKey = (input.draftId || input.idempotencyKey || id()).trim();
    const idempotencyKey = userId + ":" + suppliedKey;
    const previousSend = await env.DB.prepare("SELECT id,status,thread_id,message_id,attempt_count FROM outbox WHERE idempotency_key=?")
      .bind(idempotencyKey).first<{id:string;status:string;thread_id:string|null;message_id:string|null;attempt_count:number}>();
    let outboxId = "";
    if (previousSend) {
      if (previousSend.status === "accepted" || previousSend.status === "delivered") {
        return json({ ok: true, duplicate: true, threadId: previousSend.thread_id, messageId: previousSend.message_id },202);
      }
      if (previousSend.status === "failed" && previousSend.attempt_count < 5) {
        const retry = await env.DB.prepare("UPDATE outbox SET status='processing',last_error=NULL,updated_at=? WHERE id=? AND status='failed' AND attempt_count<5")
          .bind(now,previousSend.id).run();
        if ((retry.meta?.changes || 0) !== 1) return fail("This message is already being retried",409);
        outboxId = previousSend.id;
      } else {
        return fail("This message is already being processed or has an uncertain delivery result. Check Sent before retrying.",409);
      }
    } else {
      const candidateId = id();
      const reserved = await env.DB.prepare("INSERT INTO outbox (id,user_id,mailbox_id,thread_id,message_id,provider_message_id,idempotency_key,status,created_at,updated_at) VALUES (?,?,?,NULL,NULL,NULL,?,'processing',?,?) ON CONFLICT(idempotency_key) DO NOTHING")
        .bind(candidateId,userId,input.mailboxId,idempotencyKey,now,now).run();
      if ((reserved.meta?.changes || 0) !== 1) {
        const raced = await env.DB.prepare("SELECT status,thread_id,message_id FROM outbox WHERE idempotency_key=?").bind(idempotencyKey).first<{status:string;thread_id:string|null;message_id:string|null}>();
        if (raced && (raced.status === "accepted" || raced.status === "delivered")) return json({ok:true,duplicate:true,threadId:raced.thread_id,messageId:raced.message_id},202);
        return fail("A send with this idempotency key is already in progress or has an uncertain result",409);
      }
      outboxId = candidateId;
    }

    let smtpResponse = "";
    try {
      smtpResponse = await sendViaBrevoSmtp(env, mailbox.email, mailbox.name, to, cc, bcc,
      subject || "(no subject)",
      bodyHtml || bodyText.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/\n/g,"<br>"),
      bodyText,
      rfcMessageId,
      threadingHeaders,
      outgoingAttachments);
    } catch (error) {
      // These errors occur before SMTP DATA is accepted, so retrying the same
      // idempotency key is safe. Timeouts and generic failures remain deferred
      // because the server may have accepted the message before the socket died.
      const safeToRetry = error instanceof InvalidEmailError ||
        error instanceof InvalidContentError ||
        error instanceof SmtpAuthError ||
        error instanceof SmtpConnectionError ||
        error instanceof SmtpRecipientError;
      const nextStatus = safeToRetry ? "failed" : "deferred";
      await env.DB.prepare("UPDATE outbox SET status=?,attempt_count=attempt_count+1,last_error=?,updated_at=? WHERE id=?")
        .bind(nextStatus,(error instanceof Error ? error.message : "SMTP delivery failed").slice(0,1000),new Date().toISOString(),outboxId).run();
      console.error(JSON.stringify({ event:"outbound_delivery_failed", outboxId, retryable:safeToRetry }));
      return fail(safeToRetry ? "Message validation or SMTP failed before acceptance. Correct the issue and retry this draft." : "Email delivery could not be confirmed. Check Sent before retrying.",502);
    }
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO threads (id,user_id,mailbox_id,subject,snippet,last_message_at,message_count,is_read,folder_key,updated_at) VALUES (?,?,?,?,?,?,1,1,'sent',?) ON CONFLICT(id) DO UPDATE SET snippet=excluded.snippet,last_message_at=excluded.last_message_at,message_count=threads.message_count+1,updated_at=excluded.updated_at")
          .bind(threadId,userId,input.mailboxId,subject || "(no subject)",bodyText.slice(0,180),now,now),
        env.DB.prepare("INSERT INTO messages (id,user_id,thread_id,mailbox_id,provider_message_id,from_name,from_email,to_json,cc_json,bcc_json,subject,body_text,body_html,sent_at,is_read,headers_json,attachment_json,message_id,in_reply_to,references_json,parent_message_id,direction,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,'outbound',?)")
          .bind(messageId,userId,threadId,input.mailboxId,rfcMessageId,mailbox.name,mailbox.email,JSON.stringify(to),JSON.stringify(cc),JSON.stringify(bcc),subject,bodyText,bodyHtml,now,JSON.stringify({messageId:rfcMessageId,inReplyTo:threadingHeaders.inReplyTo || "",references:threadingHeaders.references}),JSON.stringify(attachmentRows.results.map(row => ({id:row.id,name:row.file_name,contentType:row.content_type,size:row.size_bytes,contentId:row.content_id,inline:!!row.is_inline}))),rfcMessageId,threadingHeaders.inReplyTo || null,JSON.stringify(threadingHeaders.references),parentMessageRowId,now),
        ...[
          ...to.map((email,index) => env.DB.prepare("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),messageId,"to",email,"",index,now)),
          ...cc.map((email,index) => env.DB.prepare("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),messageId,"cc",email,"",index,now)),
          ...bcc.map((email,index) => env.DB.prepare("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),messageId,"bcc",email,"",index,now))
        ],
        ...attachmentIds.map(attachmentId => env.DB.prepare("UPDATE attachments SET message_id=?,draft_id=NULL WHERE id=? AND user_id=?").bind(messageId,attachmentId,userId)),
        ...staleDraftAttachments.map(attachment => env.DB.prepare("DELETE FROM attachments WHERE id=? AND user_id=? AND draft_id=?").bind(attachment.id,userId,input.draftId)),
        ...(input.draftId ? [env.DB.prepare("DELETE FROM drafts WHERE id=? AND user_id=?").bind(input.draftId,userId)] : []),
        env.DB.prepare("UPDATE outbox SET status='accepted',thread_id=?,message_id=?,provider_message_id=?,accepted_at=?,updated_at=? WHERE id=?")
          .bind(threadId,messageId,rfcMessageId,now,now,outboxId),
        env.DB.prepare(`INSERT INTO delivery_events
          (id,provider,provider_event_id,outbox_id,message_id,recipient,event_type,event_at,payload_json,created_at)
          VALUES (?,'brevo',?,?,?,NULL,'accepted',?,?,?)`)
          .bind(id(),"smtp-accepted:"+rfcMessageId,outboxId,messageId,now,JSON.stringify({smtpResponse}),now),
        env.DB.prepare("INSERT INTO sync_events (user_id,entity_type,entity_id,operation,payload_json,created_at) VALUES (?,'thread',?,'upsert','{}',?)")
          .bind(userId,threadId,now)
      ]);
      await Promise.allSettled(staleDraftAttachments.map(attachment => env.ATTACHMENTS.delete(attachment.object_key)));
    } catch (archiveError) {
      // SMTP has already returned its final 2xx response. Never automatically
      // submit this message again just because the local archive failed.
      await env.DB.prepare("UPDATE outbox SET status='deferred',provider_message_id=?,last_error=?,updated_at=? WHERE id=?")
        .bind(rfcMessageId,("SMTP accepted the message, but the local Sent archive did not complete. Server response: "+smtpResponse).slice(0,1000),new Date().toISOString(),outboxId).run().catch(() => undefined);
      console.error(JSON.stringify({event:"outbound_archive_failed_after_smtp_accept",outboxId}));
      return fail("The mail server accepted the message, but HPSA Mail could not finish saving it. Do not resend yet.",502);
    }
    return json({ ok: true, threadId, messageId, rfcMessageId, idempotencyKey, smtpAccepted: true, smtpResponse }, 202);
  }

  if (method === "DELETE" && path.startsWith("/api/threads/")) {
    const threadId = routeId(path,"/api/threads/");
    const thread = await env.DB.prepare("SELECT id FROM threads WHERE id=? AND user_id=?")
      .bind(threadId,userId).first<{id:string}>();
    if (!thread) return fail("Thread not found",404);

    const messageRows = await env.DB.prepare("SELECT id,raw_object_key FROM messages WHERE thread_id=? AND user_id=?")
      .bind(threadId,userId).all<{id:string;raw_object_key:string|null}>();
    const attachmentRows = await env.DB.prepare(`SELECT object_key FROM attachments
      WHERE user_id=? AND message_id IN (
        SELECT id FROM messages WHERE thread_id=? AND user_id=?
      )`).bind(userId,threadId,userId).all<{object_key:string}>();

    await env.DB.batch([
      env.DB.prepare("DELETE FROM message_recipients WHERE message_id IN (SELECT id FROM messages WHERE thread_id=? AND user_id=?)")
        .bind(threadId,userId),
      env.DB.prepare("DELETE FROM attachments WHERE user_id=? AND message_id IN (SELECT id FROM messages WHERE thread_id=? AND user_id=?)")
        .bind(userId,threadId,userId),
      env.DB.prepare("UPDATE messages SET parent_message_id=NULL WHERE thread_id=? AND user_id=?")
        .bind(threadId,userId),
      env.DB.prepare("DELETE FROM messages WHERE thread_id=? AND user_id=?").bind(threadId,userId),
      env.DB.prepare("UPDATE drafts SET thread_id=NULL,updated_at=? WHERE thread_id=? AND user_id=?")
        .bind(new Date().toISOString(),threadId,userId),
      env.DB.prepare("DELETE FROM sync_events WHERE user_id=? AND entity_type='thread' AND entity_id=?")
        .bind(userId,threadId),
      env.DB.prepare("DELETE FROM threads WHERE id=? AND user_id=?").bind(threadId,userId)
    ]);

    const objectKeys = [
      ...messageRows.results.map(row => row.raw_object_key).filter((key): key is string => !!key),
      ...attachmentRows.results.map(row => row.object_key)
    ];
    const cleanup = await Promise.allSettled(objectKeys.map(key => env.ATTACHMENTS.delete(key)));
    const failedCleanup = cleanup.filter(result => result.status === "rejected").length;
    if (failedCleanup) console.error(JSON.stringify({ event:"thread_object_cleanup_incomplete", threadId, failedCleanup }));
    return json({ ok:true, permanentlyDeleted:true });
  }

  if (method === "PATCH" && path.startsWith("/api/threads/")) {
    const threadId = routeId(path,"/api/threads/");
    const input = await body<{ isRead?: boolean; isStarred?: boolean; isImportant?: boolean; isArchived?: boolean; isTrashed?: boolean; folderKey?: string }>(request);
    if (input.folderKey !== undefined && !["inbox","sent","spam","trash"].includes(input.folderKey)) return fail("Unsupported folder");
    const current = await env.DB.prepare("SELECT id FROM threads WHERE id=? AND user_id=?").bind(threadId,userId).first();
    if (!current) return fail("Thread not found",404);
    const fields: string[] = []; const values: unknown[] = [];
    for (const [key,column] of Object.entries({isRead:"is_read",isStarred:"is_starred",isImportant:"is_important",isArchived:"is_archived",isTrashed:"is_trashed",folderKey:"folder_key"})) {
      if (input[key as keyof typeof input] !== undefined) { fields.push(column+"=?"); values.push(input[key as keyof typeof input]); }
    }
    if (!fields.length) return fail("No supported changes supplied");
    const now = new Date().toISOString();
    fields.push("updated_at=?"); values.push(now);
    await env.DB.batch([
      env.DB.prepare("UPDATE threads SET "+fields.join(",")+" WHERE id=? AND user_id=?").bind(...values,threadId,userId),
      env.DB.prepare("INSERT INTO sync_events (user_id,entity_type,entity_id,operation,payload_json,created_at) VALUES (?,'thread',?,'upsert','{}',?)")
        .bind(userId,threadId,now)
    ]);
    return json({ ok: true });
  }

  if (method === "POST" && path === "/api/device-tokens") {
    const input = await body<{ token: string; platform: string }>(request);
    if (!input.token) return fail("Device token required");
    await env.DB.prepare("INSERT INTO device_tokens (id,user_id,token,platform,created_at,last_seen_at) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id,token) DO UPDATE SET last_seen_at=excluded.last_seen_at")
      .bind(id(),userId,input.token,input.platform || "android",new Date().toISOString(),new Date().toISOString()).run();
    return json({ ok: true },201);
  }

  if (method === "POST" && path === "/api/attachments") {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail("File field is required");
    if (file.size > 20 * 1024 * 1024) return fail("Attachment exceeds 20 MB",413);
    const attachmentId = id();
    const fileName = file.name.replace(/[\r\n"\\]/g,"_").slice(0,255) || "attachment";
    const contentType = /^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/.test(file.type) ? file.type : "application/octet-stream";
    const key = userId + "/" + attachmentId;
    await env.ATTACHMENTS.put(key,file.stream(),{ httpMetadata: { contentType }, customMetadata: { userId, fileName } });
    try {
      await env.DB.prepare("INSERT INTO attachments (id,user_id,object_key,file_name,content_type,size_bytes,created_at) VALUES (?,?,?,?,?,?,?)")
        .bind(attachmentId,userId,key,fileName,contentType,file.size,new Date().toISOString()).run();
    } catch (error) {
      await env.ATTACHMENTS.delete(key);
      throw error;
    }
    return json({ id: attachmentId, name: fileName, contentType, size: file.size },201);
  }

  if (method === "GET" && path.startsWith("/api/attachments/")) {
    const attachmentId = routeId(path,"/api/attachments/");
    const row = await env.DB.prepare("SELECT object_key,file_name,content_type,content_id,content_disposition,is_inline FROM attachments WHERE id=? AND user_id=?").bind(attachmentId,userId).first<{object_key:string;file_name:string;content_type:string;content_id:string|null;content_disposition:string|null;is_inline:number}>();
    if (!row) return fail("Attachment not found",404);
    const object = await env.ATTACHMENTS.get(row.object_key);
    if (!object) return fail("Attachment content not found",404);
    const headers = new Headers({
      "content-type":row.content_type,
      "content-disposition":(row.is_inline ? "inline" : "attachment")+'; filename="'+row.file_name.replace(/["\r\n]/g,"")+'"',
      "cache-control":"private, no-store"
    });
    if (row.content_id) headers.set("x-hpsa-content-id",row.content_id);
    if (row.content_disposition) headers.set("x-hpsa-content-disposition",row.content_disposition);
    if (row.is_inline) headers.set("x-hpsa-inline","true");
    return new Response(object.body,{headers});
  }

  if (method === "GET" && path === "/api/sync") {
    const cursor = url.searchParams.get("cursor") || "";
    const afterSequence = /^\d+$/.test(cursor) ? Number(cursor) : 0;
    const mailboxId = url.searchParams.get("mailboxId") || "";
    if (mailboxId && !await env.DB.prepare("SELECT id FROM mailboxes WHERE id=? AND user_id=? AND is_enabled=1").bind(mailboxId,userId).first()) return fail("Mailbox not found",404);

    // Backfill one sync event for legacy threads created before event-based
    // sync was introduced. New mutations write their own sequence event.
    if (!cursor) {
      const now = new Date().toISOString();
      await env.DB.prepare(`INSERT INTO sync_events
        (user_id,entity_type,entity_id,operation,payload_json,created_at)
        SELECT t.user_id,'thread',t.id,'upsert','{}',? FROM threads t
        WHERE t.user_id=? AND NOT EXISTS (
          SELECT 1 FROM sync_events s
          WHERE s.user_id=t.user_id AND s.entity_type='thread' AND s.entity_id=t.id
        )`).bind(now,userId).run();
    }

    const rows = await env.DB.prepare(`SELECT t.id,t.mailbox_id,t.subject,t.snippet,t.last_message_at,
      t.message_count,t.is_read,t.is_starred,t.is_important,t.is_archived,t.is_trashed,t.folder_key,t.updated_at,
      MAX(s.sequence) AS sync_sequence
      FROM sync_events s JOIN threads t ON t.id=s.entity_id AND t.user_id=s.user_id
      WHERE s.user_id=? AND s.entity_type='thread' AND s.sequence>?
        AND (?='' OR t.mailbox_id=?)
      GROUP BY t.id
      ORDER BY sync_sequence,t.id LIMIT 201`)
      .bind(userId,afterSequence,mailboxId,mailboxId).all();
    const page = rows.results.slice(0,200) as Array<{id:string;sync_sequence:number}>;
    const last = page[page.length-1];
    const nextCursor = last ? String(last.sync_sequence) : cursor || "0";
    return json({ changes: page, nextCursor, hasMore: rows.results.length > 200, serverTime: new Date().toISOString() });
  }

  return fail("Route not found",404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return cors(request,new Response(null,{status:204}),env);
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith("/api/") || url.pathname === "/health";
    if (!isApi) return env.ASSETS.fetch(request);
    try { return cors(request,await api(request,env),env); }
    catch (error) {
      console.error(JSON.stringify({ event:"request_failed", message:error instanceof Error ? error.message : "unknown" }));
      return cors(request,fail("Internal server error",500),env);
    }
  },
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    const recipient = message.to.toLowerCase();
    const mailbox = await env.DB.prepare("SELECT id,user_id FROM mailboxes WHERE lower(email)=?")
      .bind(recipient).first<{id:string;user_id:string}>();

    if (!mailbox) {
      await message.forward("hyperproductionsa@gmail.com");
      return;
    }

    // Read the one-shot stream once; the same bytes are parsed and archived.
    const raw = await new Response(message.raw).arrayBuffer();
    const email = await PostalMime.parse(raw, {
      maxNestingDepth: 50,
      maxPartCount: 1000,
      maxRfc822NestingDepth: 3
    });

    const inboundMessageId = email.messageId || message.headers.get("message-id") || "";
    // Message-ID deduplication is scoped to the envelope recipient. Do not
    // hash raw MIME as a fallback: transit headers can change on redelivery,
    // and messages without Message-ID must not be treated as duplicates.
    const duplicate = inboundMessageId
      ? await env.DB.prepare(`SELECT id,ingestion_status FROM messages
          WHERE mailbox_id=? AND (
            json_extract(headers_json,'$.messageId')=? OR message_id=?
          ) LIMIT 1`)
          .bind(mailbox.id,inboundMessageId,inboundMessageId).first<{id:string;ingestion_status:string}>()
      : null;
    if (duplicate) {
      // If the prior invocation completed the Gmail forward, a sender retry
      // must not forward a second copy. Otherwise retry the unfinished step.
      if (duplicate.ingestion_status === "complete") return;
      await message.forward("hyperproductionsa@gmail.com");
      await env.DB.prepare("UPDATE messages SET ingestion_status='complete' WHERE id=? AND user_id=?")
        .bind(duplicate.id,mailbox.user_id).run();
      return;
    }

    // Archive locally before forwarding. If forwarding fails, Email Routing can
    // retry this message; the duplicate path below will retry the Gmail copy.
    const now = new Date().toISOString();
    const receivedAt = email.date && !Number.isNaN(Date.parse(email.date))
      ? new Date(email.date).toISOString()
      : now;
    const messageId = id();
    const rawKey = mailbox.user_id + "/inbound/" + messageId + ".eml";
    // Track every R2 object created during this archive so a failed D1 batch
    // cannot leave inaccessible raw-message or attachment objects behind.
    const storedObjectKeys = [rawKey];

    const subject = email.subject || message.headers.get("subject") || "(no subject)";
    const fromEmail = email.from?.address || message.from;
    const fromName = email.from?.name || fromEmail;
    const addresses = (value: unknown): string[] => {
      if (!value) return [];
      const list = Array.isArray(value) ? value : [value];
      return list.map((item: any) => typeof item === "string" ? item : item?.address)
        .filter((address: unknown): address is string => typeof address === "string" && address.length > 0);
    };
    const to = addresses(email.to);
    const cc = addresses(email.cc);
    const bcc = addresses(email.bcc);
    const replyTo = addresses(email.replyTo);
    if (!to.some(address => address.toLowerCase() === recipient)) to.push(recipient);

    const references = Array.isArray(email.references)
      ? email.references
      : typeof email.references === "string" ? email.references.split(/\s+/).filter(Boolean) : [];
    const parentMessageId = email.inReplyTo || references[references.length - 1] || "";
    let parent: { id:string; thread_id: string } | null = null;
    if (parentMessageId) {
      // Prefer the exact In-Reply-To target. Only fall back to a References
      // match when that direct parent has not arrived or is not in this mailbox.
      parent = await env.DB.prepare(`SELECT id,thread_id FROM messages
        WHERE user_id=? AND mailbox_id=?
          AND json_extract(headers_json,'$.messageId')=?
        LIMIT 1`)
        .bind(mailbox.user_id, mailbox.id, parentMessageId)
        .first<{id:string;thread_id:string}>();
      if (!parent && references.length) {
        // References is an ordered ancestor chain. Match the nearest ancestor
        // that already exists in this mailbox, rather than searching for the
        // new message's own References array to contain the missing parent ID.
        parent = await env.DB.prepare(`SELECT m.id,m.thread_id FROM messages m
          JOIN json_each(?) r
            ON json_extract(m.headers_json,'$.messageId')=r.value
          WHERE m.user_id=? AND m.mailbox_id=?
          ORDER BY CAST(r.key AS INTEGER) DESC,
            COALESCE(m.sent_at,m.received_at) DESC
          LIMIT 1`)
          .bind(JSON.stringify(references), mailbox.user_id, mailbox.id)
          .first<{id:string;thread_id:string}>();
      }
    }
    const threadId = parent?.thread_id || id();

    const attachmentMetadata: Array<{id:string;name:string;contentType:string;size:number;contentId?:string|null;disposition?:string|null;related?:boolean}> = [];
    const statements: D1PreparedStatement[] = [];
    const attachmentStatements: D1PreparedStatement[] = [];
    await env.ATTACHMENTS.put(rawKey, raw, {
      httpMetadata: { contentType: "message/rfc822" }
    });
    try {
      for (const [index, attachment] of (email.attachments || []).entries()) {
        const attachmentId = id();
        const fileName = attachment.filename || `attachment-${index + 1}`;
        const contentType = attachment.mimeType || "application/octet-stream";
        const objectKey = mailbox.user_id + "/inbound/" + messageId + "/" + attachmentId;
        const content = typeof attachment.content === "string"
          ? attachment.encoding === "base64"
            ? Uint8Array.from(atob(attachment.content), character => character.charCodeAt(0))
            : encoder.encode(attachment.content)
          : attachment.content;
        const size = content.byteLength;
        await env.ATTACHMENTS.put(objectKey, content, {
          httpMetadata: { contentType },
          customMetadata: { userId: mailbox.user_id, fileName }
        });
        storedObjectKeys.push(objectKey);
        attachmentMetadata.push({
          id: attachmentId, name: fileName, contentType, size,
          contentId: attachment.contentId || null,
          disposition: attachment.disposition || null,
          related: !!attachment.related
        });
        attachmentStatements.push(env.DB.prepare(`INSERT INTO attachments
          (id,user_id,object_key,file_name,content_type,size_bytes,created_at,message_id,
           content_disposition,content_id,is_inline,metadata_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
            attachmentId, mailbox.user_id, objectKey, fileName, contentType, size, now, messageId,
            attachment.disposition || null, attachment.contentId || null,
            attachment.related ? 1 : 0,
            JSON.stringify({
              related: !!attachment.related,
              description: attachment.description || null,
              method: attachment.method || null,
              rfc822DepthExceeded: !!attachment.rfc822DepthExceeded
            })
          ));
      }
    } catch (error) {
      // A failed R2 attachment write must also clean the raw EML and any
      // earlier attachments from this same, not-yet-committed message.
      await Promise.allSettled(storedObjectKeys.map(key => env.ATTACHMENTS.delete(key)));
      throw error;
    }

    const headers = {
      messageId: inboundMessageId,
      inReplyTo: email.inReplyTo || "",
      references,
      date: email.date || "",
      replyTo: replyTo[0] || ""
    };
    const bodyText = email.text || "";
    const bodyHtml = email.html || "";
    const snippet = (bodyText || bodyHtml.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 180);

    if (parent) {
      statements.unshift(env.DB.prepare(`UPDATE threads SET
        subject=CASE WHEN ? >= last_message_at THEN ? ELSE subject END,
        snippet=CASE WHEN ? >= last_message_at THEN ? ELSE snippet END,
        last_message_at=MAX(last_message_at,?),message_count=message_count+1,is_read=0,
        folder_key='inbox',is_archived=0,is_trashed=0,updated_at=?
        WHERE id=? AND user_id=? AND mailbox_id=?`).bind(
          receivedAt,subject,receivedAt,snippet,receivedAt,now,threadId,mailbox.user_id,mailbox.id
        ));
    } else {
      statements.unshift(env.DB.prepare(`INSERT INTO threads
        (id,user_id,mailbox_id,subject,snippet,last_message_at,message_count,is_read,folder_key,updated_at)
        VALUES (?,?,?,?,?,?,1,0,'inbox',?)`).bind(
          threadId, mailbox.user_id, mailbox.id, subject, snippet, receivedAt, now
        ));
    }

    statements.push(env.DB.prepare(`INSERT INTO messages
      (id,user_id,thread_id,mailbox_id,from_name,from_email,to_json,cc_json,bcc_json,
       subject,body_text,body_html,received_at,is_read,headers_json,attachment_json,raw_object_key,
       message_id,in_reply_to,references_json,parent_message_id,direction,fingerprint,ingestion_status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,'inbound',?,'stored',?)`).bind(
        messageId, mailbox.user_id, threadId, mailbox.id, fromName, fromEmail,
        JSON.stringify(to), JSON.stringify(cc), JSON.stringify(bcc), subject,
        bodyText, bodyHtml, receivedAt, JSON.stringify(headers),
        JSON.stringify(attachmentMetadata), rawKey, inboundMessageId || null,
        email.inReplyTo || null, JSON.stringify(references), parent?.id || null,
        null, now
      ));
    statements.push(...attachmentStatements);
    statements.push(
      ...[
        ...to.map((address,index) => env.DB.prepare("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),messageId,"to",address,"",index,now)),
        ...cc.map((address,index) => env.DB.prepare("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),messageId,"cc",address,"",index,now)),
        ...bcc.map((address,index) => env.DB.prepare("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),messageId,"bcc",address,"",index,now)),
        ...replyTo.map((address,index) => env.DB.prepare("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)").bind(id(),messageId,"reply_to",address,"",index,now))
      ]
    );
    statements.push(env.DB.prepare("INSERT INTO sync_events (user_id,entity_type,entity_id,operation,payload_json,created_at) VALUES (?,'thread',?,'upsert','{}',?)")
      .bind(mailbox.user_id,threadId,now));

    statements.push(env.DB.prepare(`INSERT INTO contacts
      (id,user_id,name,email,created_at,last_used_at)
      VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id,email) DO UPDATE SET
        name=excluded.name,last_used_at=excluded.last_used_at`).bind(
          id(), mailbox.user_id, fromName, fromEmail, now, now
        ));

    try {
      await env.DB.batch(statements);
    } catch (error) {
      // D1 batch writes are atomic, but R2 is a separate service. Remove the
      // objects written for this message if the relational archive fails.
      await Promise.allSettled(storedObjectKeys.map(key => env.ATTACHMENTS.delete(key)));
      throw error;
    }

    // Forward only after the local archive is complete. If forwarding throws,
    // the platform can retry; the Message-ID deduplication path above will
    // retry forwarding without duplicating the archived message.
    // Repair replies that arrived before this message. They were initially
    // placed in provisional threads; once this parent appears, fold those
    // descendant messages into the parent's thread without losing flags.
    if (inboundMessageId) {
      const orphanReplies = await env.DB.prepare(`SELECT DISTINCT thread_id FROM messages
        WHERE user_id=? AND mailbox_id=? AND thread_id<>? AND (
          json_extract(headers_json,'$.inReplyTo')=? OR EXISTS (
            SELECT 1 FROM json_each(json_extract(headers_json,'$.references')) r
            WHERE r.value=?
          )
        )`).bind(mailbox.user_id,mailbox.id,threadId,inboundMessageId,inboundMessageId).all<{thread_id:string}>();
      for (const orphan of orphanReplies.results) {
        await env.DB.batch([
          env.DB.prepare("UPDATE messages SET thread_id=? WHERE user_id=? AND mailbox_id=? AND thread_id=?")
            .bind(threadId,mailbox.user_id,mailbox.id,orphan.thread_id),
          env.DB.prepare(`UPDATE threads SET
            subject=(SELECT subject FROM messages WHERE thread_id=? ORDER BY COALESCE(sent_at,received_at) DESC LIMIT 1),
            snippet=(SELECT COALESCE(NULLIF(substr(trim(body_text),1,180),''),substr(trim(body_html),1,180)) FROM messages WHERE thread_id=? ORDER BY COALESCE(sent_at,received_at) DESC LIMIT 1),
            message_count=(SELECT COUNT(*) FROM messages WHERE thread_id=?),
            last_message_at=(SELECT MAX(COALESCE(sent_at,received_at)) FROM messages WHERE thread_id=?),
            is_starred=MAX(is_starred,COALESCE((SELECT is_starred FROM threads WHERE id=?),0)),
            is_important=MAX(is_important,COALESCE((SELECT is_important FROM threads WHERE id=?),0)),
            is_read=0,folder_key='inbox',is_archived=0,is_trashed=0,updated_at=?
            WHERE id=? AND user_id=? AND mailbox_id=?`)
            .bind(threadId,threadId,threadId,threadId,orphan.thread_id,orphan.thread_id,now,threadId,mailbox.user_id,mailbox.id),
          env.DB.prepare("UPDATE threads SET is_archived=1,is_starred=0,is_important=0,is_trashed=0,folder_key='merged',message_count=0,updated_at=? WHERE id=? AND user_id=? AND mailbox_id=?")
            .bind(now,orphan.thread_id,mailbox.user_id,mailbox.id),
          env.DB.prepare("INSERT INTO sync_events (user_id,entity_type,entity_id,operation,payload_json,created_at) VALUES (?,'thread',?,'upsert','{}',?)")
            .bind(mailbox.user_id,threadId,now),
          env.DB.prepare("INSERT INTO sync_events (user_id,entity_type,entity_id,operation,payload_json,created_at) VALUES (?,'thread',?,'upsert','{}',?)")
            .bind(mailbox.user_id,orphan.thread_id,now)
        ]);
      }
      await env.DB.prepare(`UPDATE messages SET parent_message_id=?
        WHERE user_id=? AND mailbox_id=? AND parent_message_id IS NULL AND (
          in_reply_to=? OR EXISTS (
            SELECT 1 FROM json_each(references_json) r WHERE r.value=?
          )
        )`).bind(messageId,mailbox.user_id,mailbox.id,inboundMessageId,inboundMessageId).run();
    }

    await message.forward("hyperproductionsa@gmail.com");
    await env.DB.prepare("UPDATE messages SET ingestion_status='complete' WHERE id=? AND user_id=?")
      .bind(messageId,mailbox.user_id).run();
  }
};
