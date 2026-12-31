import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import tls from "node:tls";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadTlsCredentials } from "../src/tls.mjs";
import { UidStore } from "../src/uid-store.mjs";
import { WorkerClient } from "../src/worker-client.mjs";
import { createImapServer } from "../src/imap-server.mjs";
import { createSmtpSubmissionServer } from "../src/smtp-server.mjs";

function startMockWorker() {
  const state = {
    patched: [],
    sent: [],
    threads: {
      t1: {
        id: "t1",
        mailbox_id: "mb1",
        subject: "Hello from HPSA",
        snippet: "Test snippet",
        last_message_at: "2026-12-31T10:00:00.000Z",
        message_count: 1,
        is_read: 0,
        is_starred: 0,
        is_important: 0,
        is_archived: 0,
        is_trashed: 0
      }
    },
    messages: {
      t1: [
        {
          id: "m1",
          from_name: "Alice",
          from_email: "alice@example.com",
          to_json: JSON.stringify(["contact@hyperproduction.co.za"]),
          cc_json: "[]",
          bcc_json: "[]",
          subject: "Hello from HPSA",
          body_text: "Plain body text",
          body_html: "<p>HTML body text</p>",
          received_at: "2026-12-31T10:00:00.000Z",
          sent_at: null,
          is_read: 0,
          headers_json: "{}",
          attachment_json: "[]",
          message_id: "<m1@example.com>",
          in_reply_to: null,
          references_json: "[]"
        }
      ]
    }
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const jsonBody = raw && req.headers["content-type"]?.includes("application/json") ? JSON.parse(raw) : {};
      const sendJson = (obj, code = 200) => {
        res.writeHead(code, { "content-type": "application/json" });
        res.end(JSON.stringify(obj));
      };

      if (req.method === "POST" && url.pathname === "/api/auth/login") {
        if (jsonBody.email === "contact@hyperproduction.co.za" && jsonBody.password === "secret123") {
          return sendJson({ token: "tok-123", user: { id: "u1", email: jsonBody.email } });
        }
        return sendJson({ error: "Invalid credentials" }, 401);
      }

      if (req.headers.authorization !== "Bearer tok-123") {
        return sendJson({ error: "Unauthorized" }, 401);
      }

      if (req.method === "GET" && url.pathname === "/api/mailboxes") {
        return sendJson([
          { id: "mb1", email: "contact@hyperproduction.co.za", name: "Hyper Production (SA)", is_primary: 1 },
          { id: "mb2", email: "demo@hyperproduction.co.za", name: "Demo Dept", is_primary: 0 }
        ]);
      }

      if (req.method === "GET" && url.pathname === "/api/signature") {
        const mbId = url.searchParams.get("mailboxId");
        return sendJson({
          html: mbId === "mb2" ? "<b>Demo Dept Signature</b>" : "<b>HPSA Signature</b>"
        });
      }

      if (req.method === "GET" && url.pathname === "/api/threads") {
        const folder = url.searchParams.get("folder") || "inbox";
        return sendJson({ threads: folder === "inbox" ? [state.threads.t1] : [], nextBefore: null });
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/threads/")) {
        const id = url.pathname.split("/").pop();
        return sendJson({ thread: state.threads[id], messages: state.messages[id] || [] });
      }

      if (req.method === "PATCH" && url.pathname.startsWith("/api/threads/")) {
        const id = url.pathname.split("/").pop();
        state.patched.push({ id, body: jsonBody });
        return sendJson({ ok: true });
      }

      if (req.method === "POST" && url.pathname === "/api/send") {
        state.sent.push(jsonBody);
        return sendJson({ ok: true, threadId: "t2", messageId: "m2" }, 202);
      }

      return sendJson({ error: "Not found" }, 404);
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port, state });
    });
  });
}

function imapSession(port) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false }, () => {
      let buf = "";
      let waiter = null;
      const lines = [];

      socket.on("data", (d) => {
        buf += d.toString("utf8");
        let idx;
        while ((idx = buf.indexOf("\r\n")) >= 0) {
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          lines.push(line);
          if (waiter) waiter();
        }
      });

      const readUntilTag = (tag) =>
        new Promise((res) => {
          const check = () => {
            const found = lines.findIndex((l) => l.startsWith(`${tag} `));
            if (found >= 0) {
              const out = lines.splice(0, found + 1);
              waiter = null;
              res(out);
            } else {
              waiter = check;
            }
          };
          check();
        });

      const cmd = (tag, text) => {
        socket.write(`${tag} ${text}\r\n`);
        return readUntilTag(tag);
      };

      readUntilTag("*").then(() => resolve({ socket, cmd }));
    });
    socket.on("error", reject);
  });
}

function smtpSendRaw(port, { user, pass, from, to, rawMsg }) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false }, async () => {
      let buf = "";
      const waiters = [];
      socket.on("data", (d) => {
        buf += d.toString("utf8");
        while (waiters.length) {
          const match = buf.match(/^[^\r\n]*\r\n/);
          if (!match) break;
          const line = match[0];
          buf = buf.slice(line.length);
          if (/^\d{3} /.test(line)) {
            waiters.shift()(line);
          }
        }
      });
      const nextResp = () => new Promise((r) => waiters.push(r));
      const sendLine = async (line) => {
        socket.write(line + "\r\n");
        return nextResp();
      };

      try {
        await nextResp(); // 220 greeting
        await sendLine("EHLO localhost");
        const authToken = Buffer.from(`\0${user}\0${pass}`, "utf8").toString("base64");
        const authRes = await sendLine(`AUTH PLAIN ${authToken}`);
        assert.match(authRes, /^235 /);
        assert.match(await sendLine(`MAIL FROM:<${from}>`), /^250 /);
        assert.match(await sendLine(`RCPT TO:<${to}>`), /^250 /);
        assert.match(await sendLine("DATA"), /^354 /);
        const dataRes = await sendLine(`${rawMsg}\r\n.`);
        assert.match(dataRes, /^250 /);
        await sendLine("QUIT");
        socket.end();
        resolve();
      } catch (err) {
        reject(err);
      }
    });
    socket.on("error", reject);
  });
}

test("IMAPS and SMTPS bridge end-to-end with KV signature injection", async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), "hpsa-bridge-test-"));
  const mock = await startMockWorker();

  const tlsCredentials = loadTlsCredentials({
    tlsCertPath: "",
    tlsKeyPath: "",
    certsDir: join(tmpDir, "certs")
  });
  const uidStore = new UidStore(join(tmpDir, "data"));
  const workerClient = new WorkerClient(`http://127.0.0.1:${mock.port}`);
  const config = { injectKvSignature: true, primaryLoginEmail: "contact@hyperproduction.co.za" };

  const imapServer = createImapServer({ config, tlsCredentials, workerClient, uidStore });
  const smtpsServer = createSmtpSubmissionServer({ config, tlsCredentials, workerClient, secure: true });

  await new Promise((r) => imapServer.listen(0, "127.0.0.1", r));
  await new Promise((r) => smtpsServer.listen(0, "127.0.0.1", r));

  const imapPort = imapServer.address().port;
  const smtpsPort = smtpsServer.server.address().port;

  let client;
  try {
    // 1. Test IMAPS flow
    client = await imapSession(imapPort);
    const loginRes = await client.cmd("A1", 'LOGIN "contact@hyperproduction.co.za" "secret123"');
    assert.match(loginRes[loginRes.length - 1], /^A1 OK/);

    const listRes = await client.cmd("A2", 'LIST "" "*"');
    assert.ok(listRes.some((l) => l.includes('"INBOX"')));
    assert.ok(listRes.some((l) => l.includes('"Sent"')));

    const selRes = await client.cmd("A3", "SELECT INBOX");
    assert.ok(selRes.some((l) => l.includes("1 EXISTS")));

    const fetchRes = await client.cmd("A4", "UID FETCH 1:* (FLAGS BODY.PEEK[])");
    const joined = fetchRes.join("\n");
    assert.ok(joined.includes("Hello from HPSA"));
    assert.ok(joined.includes(Buffer.from("Plain body text", "utf8").toString("base64")));

    const storeRes = await client.cmd("A5", "UID STORE 1 +FLAGS (\\Seen \\Flagged)");
    assert.match(storeRes[storeRes.length - 1], /^A5 OK/);
    assert.equal(mock.state.patched.length, 1);
    assert.deepEqual(mock.state.patched[0].body, { isRead: true, isStarred: true });

    await client.cmd("A6", "LOGOUT");
    client.socket.destroy();

    // 2. Test SMTPS flow with Demo alias + KV signature injection
    const rawMsg = [
      "From: Demo Dept <demo@hyperproduction.co.za>",
      "To: client@example.org",
      "Subject: Proposal",
      "Content-Type: text/html; charset=utf-8",
      "",
      "<p>Hi there, please see details.</p>"
    ].join("\r\n");

    await smtpSendRaw(smtpsPort, {
      user: "contact@hyperproduction.co.za",
      pass: "secret123",
      from: "demo@hyperproduction.co.za",
      to: "client@example.org",
      rawMsg
    });

    assert.equal(mock.state.sent.length, 1);
    assert.equal(mock.state.sent[0].mailboxId, "mb2");
    assert.ok(mock.state.sent[0].bodyHtml.includes("Demo Dept Signature"));
    assert.ok(mock.state.sent[0].bodyHtml.includes('data-hpsa-signature="true"'));

    // 3. Test alias login over IMAPS + SMTPS using primary account password
    const aliasClient = await imapSession(imapPort);
    const aliasLoginRes = await aliasClient.cmd("B1", 'LOGIN "demo@hyperproduction.co.za" "secret123"');
    assert.match(aliasLoginRes[aliasLoginRes.length - 1], /^B1 OK/);
    await aliasClient.cmd("B2", "LOGOUT");
    aliasClient.socket.destroy();

    await smtpSendRaw(smtpsPort, {
      user: "demo@hyperproduction.co.za",
      pass: "secret123",
      from: "demo@hyperproduction.co.za",
      to: "client2@example.org",
      rawMsg
    });
    assert.equal(mock.state.sent.length, 2);
    assert.equal(mock.state.sent[1].mailboxId, "mb2");
  } finally {
    client?.socket?.destroy();
    imapServer.close();
    smtpsServer.close();
    mock.server.closeAllConnections?.();
    mock.server.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
