import { randomBytes } from "node:crypto";

const CRLF = "\r\n";

export function encodeHeaderWord(value) {
  const str = String(value || "").replace(/[\r\n]+/g, " ").trim();
  if (!str) return "";
  if (/^[\x20-\x7e]*$/.test(str)) return str;
  return `=?UTF-8?B?${Buffer.from(str, "utf8").toString("base64")}?=`;
}

export function formatAddress(name, email) {
  const addr = String(email || "").trim();
  if (!addr) return "";
  const cleanName = String(name || "").replace(/[\r\n"<>]+/g, " ").trim();
  if (!cleanName || cleanName === addr) return `<${addr}>`;
  const encoded = /^[\x20-\x7e]*$/.test(cleanName)
    ? `"${cleanName.replace(/"/g, "")}"`
    : encodeHeaderWord(cleanName);
  return `${encoded} <${addr}>`;
}

export function parseAddressList(raw) {
  if (!raw) return [];
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return raw.split(",").map((s) => s.trim()).filter(Boolean).map((address) => ({ address, name: "" }));
    }
  }
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (typeof item === "string" && item.trim()) {
      out.push({ address: item.trim(), name: "" });
    } else if (item && typeof item === "object" && typeof item.address === "string" && item.address.trim()) {
      out.push({ address: item.address.trim(), name: typeof item.name === "string" ? item.name.trim() : "" });
    }
  }
  return out;
}

function wrapBase64(buf) {
  const b64 = Buffer.from(buf).toString("base64");
  const lines = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join(CRLF);
}

function toImapOrRfcDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  return Number.isNaN(d.getTime()) ? new Date().toUTCString() : d.toUTCString();
}

function safeJsonArray(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string" && v.trim()) : [];
  } catch {
    return [];
  }
}

/**
 * Reconstruct a standards-compliant RFC 5322 / MIME message from Worker message
 * metadata and optional attachment buffers.
 */
export function buildRfc822(message, attachments = []) {
  const toList = parseAddressList(message.to_json);
  const ccList = parseAddressList(message.cc_json);
  const replyToList = parseAddressList(message.reply_to_json);
  const references = safeJsonArray(message.references_json);
  const rfcMessageId = message.message_id || message.provider_message_id || `<${message.id}@hyperproduction.co.za>`;

  const headers = [
    `Date: ${toImapOrRfcDate(message.sent_at || message.received_at)}`,
    `From: ${formatAddress(message.from_name, message.from_email)}`,
    ...(toList.length ? [`To: ${toList.map((a) => formatAddress(a.name, a.address)).join(", ")}`] : []),
    ...(ccList.length ? [`Cc: ${ccList.map((a) => formatAddress(a.name, a.address)).join(", ")}`] : []),
    ...(replyToList.length ? [`Reply-To: ${replyToList.map((a) => formatAddress(a.name, a.address)).join(", ")}`] : []),
    `Subject: ${encodeHeaderWord(message.subject || "(no subject)")}`,
    `Message-ID: ${rfcMessageId}`,
    ...(message.in_reply_to ? [`In-Reply-To: ${message.in_reply_to}`] : []),
    ...(references.length ? [`References: ${references.join(" ")}`] : []),
    "MIME-Version: 1.0"
  ];

  const textBody = typeof message.body_text === "string" ? message.body_text : "";
  const htmlBody = typeof message.body_html === "string" ? message.body_html : "";

  const altBoundary = `----=_Alt_${randomBytes(10).toString("hex")}`;
  const mixBoundary = `----=_Mix_${randomBytes(10).toString("hex")}`;

  let bodySection = "";
  if (htmlBody && textBody) {
    bodySection = [
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      "",
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="utf-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(Buffer.from(textBody, "utf8")),
      `--${altBoundary}`,
      'Content-Type: text/html; charset="utf-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(Buffer.from(htmlBody, "utf8")),
      `--${altBoundary}--`,
      ""
    ].join(CRLF);
  } else if (htmlBody) {
    bodySection = [
      'Content-Type: text/html; charset="utf-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(Buffer.from(htmlBody, "utf8")),
      ""
    ].join(CRLF);
  } else {
    bodySection = [
      'Content-Type: text/plain; charset="utf-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(Buffer.from(textBody, "utf8")),
      ""
    ].join(CRLF);
  }

  if (!attachments.length) {
    return `${headers.join(CRLF)}${CRLF}${bodySection}`;
  }

  const parts = [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${mixBoundary}"`,
    "",
    `--${mixBoundary}`,
    bodySection.trimEnd()
  ];

  for (const att of attachments) {
    const safeName = String(att.name || "attachment").replace(/["\r\n\\]/g, "_");
    const mime = att.contentType || "application/octet-stream";
    parts.push(
      `--${mixBoundary}`,
      `Content-Type: ${mime}; name="${safeName}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${safeName}"`,
      "",
      wrapBase64(att.content)
    );
  }
  parts.push(`--${mixBoundary}--`, "");
  return parts.join(CRLF);
}

/**
 * Insert HTML signature before quoted reply blocks when not already present.
 */
export function insertSignatureHtml(bodyHtml, signatureHtml) {
  const sig = String(signatureHtml || "").trim();
  if (!sig) return bodyHtml || "";
  const html = String(bodyHtml || "");
  if (html.includes('data-hpsa-signature="true"')) return html;

  const wrappedSig = `<div data-hpsa-signature="true">${sig}</div>`;
  const quoteMatch = html.search(/<div[^>]+class="[^"]*(?:gmail_quote|gmail_attr|hpsa-quote)[^"]*"|<blockquote\b/i);
  if (quoteMatch >= 0) {
    const before = html.slice(0, quoteMatch).replace(/(<br\s*\/?>|\s)+$/i, "");
    const after = html.slice(quoteMatch);
    return `${before}<br><br>${wrappedSig}<br><br>${after}`;
  }

  const trimmed = html.replace(/(<br\s*\/?>|\s)+$/i, "");
  return trimmed ? `${trimmed}<br><br>${wrappedSig}` : wrappedSig;
}

export function stripHtmlToText(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
