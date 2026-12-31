import tls from "node:tls";
import { buildRfc822, encodeHeaderWord, parseAddressList } from "./mime.mjs";

const CRLF = "\r\n";

const FOLDER_DEFS = [
  { imapName: "INBOX", workerFolder: "inbox", attrs: ["\\HasNoChildren"] },
  { imapName: "Sent", workerFolder: "sent", attrs: ["\\HasNoChildren", "\\Sent"] },
  { imapName: "Drafts", workerFolder: "drafts", attrs: ["\\HasNoChildren", "\\Drafts"] },
  { imapName: "Archive", workerFolder: "archive", attrs: ["\\HasNoChildren", "\\Archive"] },
  { imapName: "Trash", workerFolder: "trash", attrs: ["\\HasNoChildren", "\\Trash"] },
  { imapName: "Spam", workerFolder: "spam", attrs: ["\\HasNoChildren", "\\Junk"] },
  { imapName: "Starred", workerFolder: "starred", attrs: ["\\HasNoChildren", "\\Flagged"] },
  { imapName: "Important", workerFolder: "important", attrs: ["\\HasNoChildren"] }
];

function resolveFolder(name) {
  const clean = String(name || "").replace(/^"|"$/g, "").trim();
  const lower = clean.toLowerCase();
  return FOLDER_DEFS.find((f) => f.imapName.toLowerCase() === lower || f.workerFolder === lower) || null;
}

function formatInternalDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  const dt = Number.isNaN(d.getTime()) ? new Date() : d;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(dt.getUTCDate()).padStart(2, " ");
  const mon = months[dt.getUTCMonth()];
  const year = dt.getUTCFullYear();
  const hh = String(dt.getUTCHours()).padStart(2, "0");
  const mm = String(dt.getUTCMinutes()).padStart(2, "0");
  const ss = String(dt.getUTCSeconds()).padStart(2, "0");
  return `"${day}-${mon}-${year} ${hh}:${mm}:${ss} +0000"`;
}

function imapString(val) {
  if (val === null || val === undefined) return "NIL";
  const s = String(val).replace(/[\r\n]+/g, " ");
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function imapAddrTuple(name, email) {
  const addr = String(email || "").trim();
  if (!addr) return null;
  const at = addr.indexOf("@");
  const local = at >= 0 ? addr.slice(0, at) : addr;
  const host = at >= 0 ? addr.slice(at + 1) : "localhost";
  return `(${imapString(name || null)} NIL ${imapString(local)} ${imapString(host)})`;
}

function imapAddrList(list) {
  if (!list || !list.length) return "NIL";
  const tuples = list.map((a) => imapAddrTuple(a.name, a.address)).filter(Boolean);
  return tuples.length ? `(${tuples.join("")})` : "NIL";
}

function buildEnvelope(msg) {
  const date = msg.sent_at || msg.received_at ? new Date(msg.sent_at || msg.received_at).toUTCString() : new Date().toUTCString();
  const subject = encodeHeaderWord(msg.subject || "(no subject)");
  const from = imapAddrList([{ name: msg.from_name || "", address: msg.from_email || "" }]);
  const replyToList = parseAddressList(msg.reply_to_json);
  const replyTo = replyToList.length ? imapAddrList(replyToList) : from;
  const to = imapAddrList(parseAddressList(msg.to_json));
  const cc = imapAddrList(parseAddressList(msg.cc_json));
  const bcc = imapAddrList(parseAddressList(msg.bcc_json));
  const inReplyTo = msg.in_reply_to ? imapString(msg.in_reply_to) : "NIL";
  const messageId = imapString(msg.message_id || msg.provider_message_id || `<${msg.id}@hyperproduction.co.za>`);
  return `(${imapString(date)} ${imapString(subject)} ${from} ${from} ${replyTo} ${to} ${cc} ${bcc} ${inReplyTo} ${messageId})`;
}

function parseSequenceSet(setStr, maxNum, isUid, items) {
  const parts = String(setStr || "").split(",");
  const matched = new Set();
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes(":")) {
      const [aRaw, bRaw] = trimmed.split(":");
      const a = aRaw === "*" ? maxNum : Number(aRaw);
      const b = bRaw === "*" ? maxNum : Number(bRaw);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (const item of items) {
        const val = isUid ? item.uid : item.seq;
        if (val >= lo && val <= hi) matched.add(item);
      }
    } else {
      const target = trimmed === "*" ? maxNum : Number(trimmed);
      if (!Number.isFinite(target)) continue;
      for (const item of items) {
        if ((isUid ? item.uid : item.seq) === target) matched.add(item);
      }
    }
  }
  return [...matched].sort((x, y) => x.seq - y.seq);
}

function tokenizeArgs(input) {
  const tokens = [];
  let i = 0;
  while (i < input.length) {
    while (i < input.length && input[i] === " ") i++;
    if (i >= input.length) break;
    if (input[i] === '"') {
      i++;
      let val = "";
      while (i < input.length && input[i] !== '"') {
        if (input[i] === "\\" && i + 1 < input.length) i++;
        val += input[i++];
      }
      if (input[i] === '"') i++;
      tokens.push(val);
    } else if (input[i] === "(") {
      let depth = 0;
      const start = i;
      while (i < input.length) {
        if (input[i] === "(") depth++;
        else if (input[i] === ")") {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        i++;
      }
      tokens.push(input.slice(start, i));
    } else {
      const start = i;
      let bracketDepth = 0;
      while (i < input.length) {
        if (input[i] === "[") bracketDepth++;
        else if (input[i] === "]") bracketDepth = Math.max(0, bracketDepth - 1);
        else if (input[i] === " " && bracketDepth === 0) break;
        i++;
      }
      tokens.push(input.slice(start, i));
    }
  }
  return tokens;
}

function parseFetchItems(raw) {
  let inner = raw.trim();
  if (inner.startsWith("(") && inner.endsWith(")")) {
    inner = inner.slice(1, -1).trim();
  }
  const upper = inner.toUpperCase();
  if (upper === "ALL") return ["FLAGS", "INTERNALDATE", "RFC822.SIZE", "ENVELOPE"];
  if (upper === "FAST") return ["FLAGS", "INTERNALDATE", "RFC822.SIZE"];
  if (upper === "FULL") return ["FLAGS", "INTERNALDATE", "RFC822.SIZE", "ENVELOPE", "BODY"];
  return tokenizeArgs(inner);
}

function splitHeaderAndBody(rfc822) {
  const idx = rfc822.indexOf("\r\n\r\n");
  if (idx < 0) return { header: rfc822, body: "" };
  return {
    header: rfc822.slice(0, idx + 4),
    body: rfc822.slice(idx + 4)
  };
}

function filterHeaderFields(headerStr, wantedFields) {
  const wanted = new Set(wantedFields.map((f) => f.toLowerCase()));
  const lines = headerStr.split("\r\n");
  const out = [];
  let keep = false;
  for (const line of lines) {
    if (line === "") break;
    if (/^[ \t]/.test(line)) {
      if (keep) out.push(line);
      continue;
    }
    const colon = line.indexOf(":");
    if (colon > 0) {
      const name = line.slice(0, colon).trim().toLowerCase();
      keep = wanted.has(name);
      if (keep) out.push(line);
    } else {
      keep = false;
    }
  }
  return out.join(CRLF) + CRLF + CRLF;
}

/**
 * Create an IMAPS (TLS) server backed by the HPSA Mail Worker API.
 */
export function createImapServer({ config = {}, tlsCredentials, workerClient, uidStore }) {
  return tls.createServer(
    {
      key: tlsCredentials.key,
      cert: tlsCredentials.cert
    },
    (socket) => {
      const session = {
        authenticated: false,
        token: "",
        email: "",
        activeMailboxId: "",
        selectedFolder: null,
        readOnly: false,
        items: [],
        rawCache: new Map(),
        pendingAuth: null,
        idlingTag: null
      };

      const send = (line) => {
        if (!socket.destroyed) socket.write(line + CRLF);
      };

      const sendRaw = (buf) => {
        if (!socket.destroyed) socket.write(buf);
      };

      send("* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN IDLE NAMESPACE UIDPLUS MOVE] HPSA Mail IMAP Bridge ready");

      let buffer = "";

      function folderUidKey(folderDef) {
        return `${session.activeMailboxId || "unified"}:${folderDef.imapName}`;
      }

      async function loadFolderItems(folderDef) {
        const threads = await workerClient.listAllThreads(session.token, folderDef.workerFolder, 300, session.activeMailboxId);
        const rawMessages = [];

        // Fetch thread details in bounded batches to avoid overwhelming Worker
        const batchSize = 8;
        for (let i = 0; i < threads.length; i += batchSize) {
          const slice = threads.slice(i, i + batchSize);
          const details = await Promise.all(
            slice.map((t) => workerClient.getThread(session.token, t.id).catch(() => null))
          );
          for (let j = 0; j < slice.length; j++) {
            const t = slice[j];
            const d = details[j];
            const msgs = Array.isArray(d?.messages) ? d.messages : [];
            for (const m of msgs) {
              rawMessages.push({ thread: t, message: m });
            }
          }
        }

        // Order oldest -> newest so sequence numbers and UIDs grow naturally
        rawMessages.sort((a, b) => {
          const ta = new Date(a.message.sent_at || a.message.received_at || 0).getTime();
          const tb = new Date(b.message.sent_at || b.message.received_at || 0).getTime();
          return ta - tb;
        });

        const uidMap = uidStore.assignBatch(
          folderUidKey(folderDef),
          rawMessages.map((r) => r.message.id)
        );

        const items = rawMessages.map((r, idx) => ({
          seq: idx + 1,
          uid: uidMap.get(r.message.id),
          thread: r.thread,
          message: r.message,
          deleted: false
        }));
        return items;
      }

      async function getRfc822(item) {
        const msgId = item.message.id;
        if (session.rawCache.has(msgId)) return session.rawCache.get(msgId);

        let attMeta = [];
        try {
          const parsed = JSON.parse(item.message.attachment_json || "[]");
          if (Array.isArray(parsed)) attMeta = parsed;
        } catch {
          attMeta = [];
        }

        const attachments = [];
        for (const att of attMeta) {
          if (!att?.id) continue;
          try {
            const content = await workerClient.downloadAttachment(session.token, att.id);
            attachments.push({
              name: att.name || "attachment",
              contentType: att.contentType || "application/octet-stream",
              content
            });
          } catch {
            // Skip missing attachment so message body still loads
          }
        }

        const rfc822 = buildRfc822(item.message, attachments);
        session.rawCache.set(msgId, rfc822);
        return rfc822;
      }

      function formatFlags(item) {
        const flags = [];
        if (item.thread.is_read || item.message.is_read) flags.push("\\Seen");
        if (item.thread.is_starred) flags.push("\\Flagged");
        if (item.deleted) flags.push("\\Deleted");
        return `(${flags.join(" ")})`;
      }

      async function handleCommand(line) {
        if (session.idlingTag) {
          if (line.trim().toUpperCase() === "DONE") {
            const tag = session.idlingTag;
            session.idlingTag = null;
            send(`${tag} OK IDLE terminated`);
          }
          return;
        }

        if (session.pendingAuth) {
          const tag = session.pendingAuth;
          session.pendingAuth = null;
          await completePlainAuth(tag, line.trim());
          return;
        }

        const spaceIdx = line.indexOf(" ");
        if (spaceIdx <= 0) {
          send("* BAD Invalid command");
          return;
        }
        const tag = line.slice(0, spaceIdx);
        const rest = line.slice(spaceIdx + 1).trim();
        const tokens = tokenizeArgs(rest);
        if (!tokens.length) {
          send(`${tag} BAD Missing command`);
          return;
        }

        let cmd = tokens[0].toUpperCase();
        let args = tokens.slice(1);
        let isUid = false;

        if (cmd === "UID" && args.length > 0) {
          isUid = true;
          cmd = args[0].toUpperCase();
          args = args.slice(1);
        }

        try {
          if (cmd === "CAPABILITY") {
            send("* CAPABILITY IMAP4rev1 AUTH=PLAIN IDLE NAMESPACE UIDPLUS MOVE");
            send(`${tag} OK CAPABILITY completed`);
            return;
          }

          if (cmd === "NOOP") {
            send(`${tag} OK NOOP completed`);
            return;
          }

          if (cmd === "LOGOUT") {
            send("* BYE HPSA Mail IMAP Bridge logging out");
            send(`${tag} OK LOGOUT completed`);
            socket.end();
            return;
          }

          if (cmd === "ID") {
            send('* ID ("name" "HPSA Mail IMAP Bridge" "version" "0.1.0")');
            send(`${tag} OK ID completed`);
            return;
          }

          if (cmd === "AUTHENTICATE") {
            const mech = (args[0] || "").toUpperCase();
            if (mech !== "PLAIN") {
              send(`${tag} NO Unsupported authentication mechanism`);
              return;
            }
            if (args[1]) {
              await completePlainAuth(tag, args[1]);
            } else {
              session.pendingAuth = tag;
              send("+ ");
            }
            return;
          }

          if (cmd === "LOGIN") {
            const email = args[0] || "";
            const password = args[1] || "";
            await loginUser(tag, email, password);
            return;
          }

          if (!session.authenticated) {
            send(`${tag} NO Please authenticate first`);
            return;
          }

          if (cmd === "NAMESPACE") {
            send('* NAMESPACE (("" "/")) NIL NIL');
            send(`${tag} OK NAMESPACE completed`);
            return;
          }

          if (cmd === "LIST" || cmd === "LSUB") {
            const pattern = (args[1] || "*").replace(/\*/g, ".*").replace(/%/g, "[^/]*");
            const regex = new RegExp(`^${pattern}$`, "i");
            for (const f of FOLDER_DEFS) {
              if (!args[1] || regex.test(f.imapName)) {
                send(`* ${cmd} (${f.attrs.join(" ")}) "/" ${imapString(f.imapName)}`);
              }
            }
            send(`${tag} OK ${cmd} completed`);
            return;
          }

          if (cmd === "STATUS") {
            const folderDef = resolveFolder(args[0]);
            if (!folderDef) {
              send(`${tag} NO [NONEXISTENT] Mailbox does not exist`);
              return;
            }
            const items = await loadFolderItems(folderDef);
            const unseen = items.filter((it) => !it.thread.is_read && !it.message.is_read).length;
            const uidValidity = uidStore.getUidValidity(folderUidKey(folderDef));
            const uidNext = uidStore.getNextUid(folderUidKey(folderDef));
            const requested = (args[1] || "(MESSAGES UNSEEN UIDNEXT UIDVALIDITY)").toUpperCase();
            const parts = [];
            if (requested.includes("MESSAGES")) parts.push(`MESSAGES ${items.length}`);
            if (requested.includes("RECENT")) parts.push("RECENT 0");
            if (requested.includes("UIDNEXT")) parts.push(`UIDNEXT ${uidNext}`);
            if (requested.includes("UIDVALIDITY")) parts.push(`UIDVALIDITY ${uidValidity}`);
            if (requested.includes("UNSEEN")) parts.push(`UNSEEN ${unseen}`);
            send(`* STATUS ${imapString(folderDef.imapName)} (${parts.join(" ")})`);
            send(`${tag} OK STATUS completed`);
            return;
          }

          if (cmd === "SELECT" || cmd === "EXAMINE") {
            const folderDef = resolveFolder(args[0]);
            if (!folderDef) {
              send(`${tag} NO [NONEXISTENT] Mailbox does not exist`);
              return;
            }
            session.selectedFolder = folderDef;
            session.readOnly = cmd === "EXAMINE";
            session.items = await loadFolderItems(folderDef);
            const uidValidity = uidStore.getUidValidity(folderUidKey(folderDef));
            const uidNext = uidStore.getNextUid(folderUidKey(folderDef));
            const firstUnseen = session.items.find((it) => !it.thread.is_read && !it.message.is_read);

            send(`* ${session.items.length} EXISTS`);
            send("* 0 RECENT");
            send("* FLAGS (\\Seen \\Flagged \\Deleted)");
            send("* OK [PERMANENTFLAGS (\\Seen \\Flagged \\Deleted \\*)]");
            send(`* OK [UIDVALIDITY ${uidValidity}]`);
            send(`* OK [UIDNEXT ${uidNext}]`);
            if (firstUnseen) send(`* OK [UNSEEN ${firstUnseen.seq}]`);
            send(`${tag} OK [${session.readOnly ? "READ-ONLY" : "READ-WRITE"}] ${cmd} completed`);
            return;
          }

          if (cmd === "IDLE") {
            session.idlingTag = tag;
            send("+ idling");
            return;
          }

          if (!session.selectedFolder) {
            send(`${tag} NO No mailbox selected`);
            return;
          }

          if (cmd === "SEARCH") {
            const criteria = args.map((a) => a.toUpperCase());
            let matches = [...session.items];
            for (let i = 0; i < args.length; i++) {
              const tok = criteria[i];
              if (tok === "ALL") continue;
              if (tok === "UNSEEN") matches = matches.filter((m) => !m.thread.is_read && !m.message.is_read);
              else if (tok === "SEEN") matches = matches.filter((m) => m.thread.is_read || m.message.is_read);
              else if (tok === "FLAGGED") matches = matches.filter((m) => m.thread.is_starred);
              else if (tok === "UNFLAGGED") matches = matches.filter((m) => !m.thread.is_starred);
              else if (tok === "DELETED") matches = matches.filter((m) => m.deleted);
              else if (tok === "UID" && args[i + 1]) {
                const maxUid = matches.length ? matches[matches.length - 1].uid : 1;
                matches = parseSequenceSet(args[++i], maxUid, true, matches);
              } else if (tok === "SUBJECT" && args[i + 1]) {
                const q = args[++i].toLowerCase();
                matches = matches.filter((m) => String(m.message.subject || "").toLowerCase().includes(q));
              } else if (tok === "FROM" && args[i + 1]) {
                const q = args[++i].toLowerCase();
                matches = matches.filter((m) => String(m.message.from_email || "").toLowerCase().includes(q));
              }
            }
            const ids = matches.map((m) => (isUid ? m.uid : m.seq));
            send(`* SEARCH${ids.length ? " " + ids.join(" ") : ""}`);
            send(`${tag} OK SEARCH completed`);
            return;
          }

          if (cmd === "FETCH") {
            const maxVal = session.items.length
              ? isUid
                ? session.items[session.items.length - 1].uid
                : session.items.length
              : 0;
            const targets = parseSequenceSet(args[0], maxVal, isUid, session.items);
            const itemsRequested = parseFetchItems(args[1] || "FLAGS");
            if (isUid && !itemsRequested.some((x) => x.toUpperCase() === "UID")) {
              itemsRequested.unshift("UID");
            }

            for (const item of targets) {
              const parts = [];
              const literals = [];
              let markSeen = false;

              for (const reqRaw of itemsRequested) {
                const req = reqRaw.toUpperCase();
                if (req === "UID") {
                  parts.push(`UID ${item.uid}`);
                } else if (req === "FLAGS") {
                  parts.push(`FLAGS ${formatFlags(item)}`);
                } else if (req === "INTERNALDATE") {
                  parts.push(`INTERNALDATE ${formatInternalDate(item.message.sent_at || item.message.received_at)}`);
                } else if (req === "ENVELOPE") {
                  parts.push(`ENVELOPE ${buildEnvelope(item.message)}`);
                } else if (req === "RFC822.SIZE") {
                  const rfc822 = await getRfc822(item);
                  parts.push(`RFC822.SIZE ${Buffer.byteLength(rfc822, "utf8")}`);
                } else if (req === "BODY" || req === "BODYSTRUCTURE") {
                  parts.push(`${req} ("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 0 0)`);
                } else if (
                  req.startsWith("BODY[") ||
                  req.startsWith("BODY.PEEK[") ||
                  req === "RFC822" ||
                  req === "RFC822.HEADER" ||
                  req === "RFC822.TEXT"
                ) {
                  const isPeek = req.startsWith("BODY.PEEK[");
                  if (!isPeek && !session.readOnly) markSeen = true;

                  const rfc822 = await getRfc822(item);
                  let payload = rfc822;
                  let label = req.replace(/^BODY\.PEEK/, "BODY");

                  const { header, body } = splitHeaderAndBody(rfc822);
                  if (req === "RFC822.HEADER" || req.includes("[HEADER]")) {
                    payload = header;
                  } else if (req === "RFC822.TEXT" || req.includes("[TEXT]")) {
                    payload = body;
                  } else if (req.includes("HEADER.FIELDS")) {
                    const m = reqRaw.match(/HEADER\.FIELDS\s*\(([^)]+)\)/i);
                    const fields = m ? m[1].trim().split(/\s+/) : ["FROM", "TO", "SUBJECT", "DATE"];
                    payload = filterHeaderFields(header, fields);
                    label = reqRaw.replace(/^BODY\.PEEK/i, "BODY");
                  }

                  const buf = Buffer.from(payload, "utf8");
                  literals.push({ prefix: `${parts.join(" ")}${parts.length ? " " : ""}${label} {${buf.length}}`, buf });
                  parts.length = 0;
                }
              }

              if (markSeen && !item.thread.is_read) {
                item.thread.is_read = 1;
                item.message.is_read = 1;
                workerClient.patchThread(session.token, item.thread.id, { isRead: true }).catch(() => {});
              }

              if (literals.length === 0) {
                send(`* ${item.seq} FETCH (${parts.join(" ")})`);
              } else {
                sendRaw(Buffer.from(`* ${item.seq} FETCH (`));
                for (let idx = 0; idx < literals.length; idx++) {
                  const lit = literals[idx];
                  sendRaw(Buffer.from(`${lit.prefix}${CRLF}`));
                  sendRaw(lit.buf);
                  if (idx < literals.length - 1) sendRaw(Buffer.from(" "));
                }
                const tail = parts.length ? ` ${parts.join(" ")}` : "";
                sendRaw(Buffer.from(`${tail})${CRLF}`));
              }
            }
            send(`${tag} OK FETCH completed`);
            return;
          }

          if (cmd === "STORE") {
            const maxVal = session.items.length
              ? isUid
                ? session.items[session.items.length - 1].uid
                : session.items.length
              : 0;
            const targets = parseSequenceSet(args[0], maxVal, isUid, session.items);
            const action = (args[1] || "").toUpperCase();
            const silent = action.includes(".SILENT");
            const flagStr = (args[2] || "").toUpperCase();

            for (const item of targets) {
              const patch = {};
              const adding = action.startsWith("+");
              const removing = action.startsWith("-");
              if (flagStr.includes("\\SEEN")) {
                const nextRead = !removing;
                item.thread.is_read = nextRead ? 1 : 0;
                item.message.is_read = nextRead ? 1 : 0;
                patch.isRead = nextRead;
              }
              if (flagStr.includes("\\FLAGGED")) {
                const nextStar = !removing;
                item.thread.is_starred = nextStar ? 1 : 0;
                patch.isStarred = nextStar;
              }
              if (flagStr.includes("\\DELETED")) {
                item.deleted = adding || !removing;
              }
              if (Object.keys(patch).length > 0 && !session.readOnly) {
                await workerClient.patchThread(session.token, item.thread.id, patch).catch(() => {});
              }
              if (!silent) {
                send(`* ${item.seq} FETCH (FLAGS ${formatFlags(item)}${isUid ? ` UID ${item.uid}` : ""})`);
              }
            }
            send(`${tag} OK STORE completed`);
            return;
          }

          if (cmd === "EXPUNGE" || cmd === "CLOSE") {
            const toDelete = session.items.filter((it) => it.deleted);
            for (const item of toDelete) {
              await workerClient.patchThread(session.token, item.thread.id, { isTrashed: true }).catch(() => {});
              if (cmd === "EXPUNGE") send(`* ${item.seq} EXPUNGE`);
            }
            session.items = session.items.filter((it) => !it.deleted);
            session.items.forEach((it, idx) => {
              it.seq = idx + 1;
            });
            if (cmd === "CLOSE") session.selectedFolder = null;
            send(`${tag} OK ${cmd} completed`);
            return;
          }

          if (cmd === "MOVE" || cmd === "COPY") {
            const targetFolder = resolveFolder(args[1]);
            if (!targetFolder) {
              send(`${tag} NO [TRYCREATE] Destination mailbox does not exist`);
              return;
            }
            const maxVal = session.items.length
              ? isUid
                ? session.items[session.items.length - 1].uid
                : session.items.length
              : 0;
            const targets = parseSequenceSet(args[0], maxVal, isUid, session.items);
            const patch =
              targetFolder.workerFolder === "trash"
                ? { isTrashed: true }
                : targetFolder.workerFolder === "archive"
                ? { isArchived: true, isTrashed: false }
                : targetFolder.workerFolder === "spam"
                ? { folderKey: "spam", isTrashed: false }
                : targetFolder.workerFolder === "inbox"
                ? { folderKey: "inbox", isArchived: false, isTrashed: false }
                : null;

            if (patch) {
              for (const item of targets) {
                await workerClient.patchThread(session.token, item.thread.id, patch).catch(() => {});
              }
            }
            send(`${tag} OK ${cmd} completed`);
            return;
          }

          send(`${tag} BAD Unknown or unsupported command ${cmd}`);
        } catch (err) {
          send(`${tag} NO ${err?.message || "Command failed"}`);
        }
      }

      async function completePlainAuth(tag, b64) {
        const decoded = Buffer.from(b64, "base64").toString("utf8");
        const parts = decoded.split("\0");
        const email = parts[1] || parts[0] || "";
        const password = parts[2] || parts[1] || "";
        await loginUser(tag, email, password);
      }

      async function loginUser(tag, email, password) {
        try {
          const res = await workerClient.loginWithAliasSupport(email, password, config.primaryLoginEmail);
          session.authenticated = true;
          session.token = res.token;
          session.email = email;
          session.activeMailboxId = res.activeMailbox?.id || "";
          send(`${tag} OK [CAPABILITY IMAP4rev1 AUTH=PLAIN IDLE NAMESPACE UIDPLUS MOVE] Logged in`);
        } catch (err) {
          send(`${tag} NO [AUTHENTICATIONFAILED] ${err?.message || "Invalid credentials"}`);
        }
      }

      let queue = Promise.resolve();
      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let idx;
        while ((idx = buffer.indexOf("\n")) >= 0) {
          const rawLine = buffer.slice(0, idx).replace(/\r$/, "");
          buffer = buffer.slice(idx + 1);
          if (!rawLine && !session.pendingAuth) continue;
          queue = queue.then(() => handleCommand(rawLine)).catch((err) => {
            console.error("[IMAP] Unhandled error:", err);
          });
        }
      });

      socket.on("error", () => {});
    }
  );
}
