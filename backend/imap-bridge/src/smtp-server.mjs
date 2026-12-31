import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { insertSignatureHtml, stripHtmlToText } from "./mime.mjs";

function extractAddresses(addressObject) {
  if (!addressObject || !Array.isArray(addressObject.value)) return [];
  return addressObject.value
    .map((entry) => (entry.address || "").trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Create an SMTP submission server (supports both implicit TLS on 465 and STARTTLS on 587)
 * that authenticates against HPSA Mail, injects the KV signature for the From alias,
 * uploads attachments, and sends via POST /api/send.
 */
export function createSmtpSubmissionServer({ config, tlsCredentials, workerClient, secure }) {
  return new SMTPServer({
    secure,
    key: tlsCredentials.key,
    cert: tlsCredentials.cert,
    allowInsecureAuth: false,
    authMethods: ["PLAIN", "LOGIN"],
    size: 25 * 1024 * 1024,
    onAuth(auth, session, callback) {
      const email = (auth.username || "").trim();
      const password = auth.password || "";
      if (!email || !password) {
        return callback(new Error("Missing credentials"));
      }
      workerClient
        .login(email, password)
        .then(async (loginRes) => {
          const mailboxes = await workerClient.getMailboxes(loginRes.token);
          session.hpsaAuth = {
            token: loginRes.token,
            user: loginRes.user,
            mailboxes: Array.isArray(mailboxes) ? mailboxes : []
          };
          callback(null, { user: email });
        })
        .catch((err) => {
          callback(new Error(err?.message || "Authentication failed"));
        });
    },
    onData(stream, session, callback) {
      const chunks = [];
      stream.on("data", (chunk) => chunks.push(chunk));
      stream.on("end", async () => {
        try {
          const authState = session.hpsaAuth;
          if (!authState?.token) {
            return callback(new Error("Authentication required"));
          }

          const rawBuffer = Buffer.concat(chunks);
          const parsed = await simpleParser(rawBuffer);

          const fromAddresses = extractAddresses(parsed.from);
          const requestedFrom = fromAddresses[0] || (session.envelope?.mailFrom?.address || "").toLowerCase();
          const mailbox =
            authState.mailboxes.find((m) => String(m.email || "").toLowerCase() === requestedFrom) ||
            authState.mailboxes.find((m) => m.is_primary) ||
            authState.mailboxes[0];

          if (!mailbox) {
            return callback(new Error("No enabled sender mailbox found"));
          }

          const to = extractAddresses(parsed.to);
          const cc = extractAddresses(parsed.cc);
          const bcc = extractAddresses(parsed.bcc);
          const envelopeRcpts = (session.envelope?.rcptTo || []).map((r) => String(r.address || "").trim().toLowerCase()).filter(Boolean);

          // If mail client put BCC recipients only in SMTP RCPT TO (standard behavior),
          // include them in bcc so Worker /api/send delivers to them too.
          const visibleSet = new Set([...to, ...cc, ...bcc]);
          for (const rcpt of envelopeRcpts) {
            if (!visibleSet.has(rcpt)) {
              bcc.push(rcpt);
              visibleSet.add(rcpt);
            }
          }

          if (!to.length && !cc.length && !bcc.length) {
            return callback(new Error("At least one recipient is required"));
          }
          // Worker /api/send requires at least one `to` recipient.
          const finalTo = to.length ? to : cc.length ? [cc.shift()] : [bcc.shift()];

          let bodyHtml = typeof parsed.html === "string" ? parsed.html : "";
          let bodyText = typeof parsed.text === "string" ? parsed.text : "";

          if (!bodyHtml && bodyText) {
            bodyHtml = bodyText
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/\n/g, "<br>");
          }

          if (config.injectKvSignature) {
            try {
              const sigRes = await workerClient.getSignature(authState.token, mailbox.id);
              const sigHtml = sigRes?.html || "";
              if (sigHtml) {
                bodyHtml = insertSignatureHtml(bodyHtml, sigHtml);
                if (!bodyText) {
                  bodyText = stripHtmlToText(bodyHtml);
                } else {
                  const sigText = stripHtmlToText(sigHtml);
                  if (sigText && !bodyText.includes(sigText)) {
                    bodyText = `${bodyText.trimEnd()}\n\n${sigText}`;
                  }
                }
              }
            } catch (sigErr) {
              console.warn("[SMTP] Signature lookup failed, sending without KV signature:", sigErr?.message);
            }
          }

          const attachmentIds = [];
          if (Array.isArray(parsed.attachments) && parsed.attachments.length > 0) {
            for (const att of parsed.attachments) {
              const uploaded = await workerClient.uploadAttachment(authState.token, {
                filename: att.filename || "attachment",
                contentType: att.contentType || "application/octet-stream",
                content: att.content
              });
              if (uploaded?.id) attachmentIds.push(uploaded.id);
            }
          }

          const result = await workerClient.sendEmail(authState.token, {
            mailboxId: mailbox.id,
            to: finalTo,
            cc,
            bcc,
            subject: parsed.subject || "(no subject)",
            bodyText: bodyText || stripHtmlToText(bodyHtml) || "(empty)",
            bodyHtml,
            attachmentIds
          });

          console.log(`[SMTP] Sent message ${result?.messageId || ""} via ${mailbox.email} -> ${finalTo.join(", ")}`);
          callback();
        } catch (err) {
          console.error("[SMTP] Send failed:", err?.message || err);
          callback(new Error(err?.message || "Failed to send message"));
        }
      });
    }
  });
}
