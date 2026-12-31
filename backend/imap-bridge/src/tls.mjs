import { createSign, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Minimal pure-Node DER encoder for generating a self-signed X.509 v3 certificate
// when no external TLS_CERT_PATH / TLS_KEY_PATH is configured.

function derLen(len) {
  if (len < 128) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}

const seq = (...items) => derTag(0x30, items);
const set = (...items) => derTag(0x31, items);

function oid(dotted) {
  const parts = dotted.split(".").map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i];
    const enc = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      enc.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}

function utf8Str(s) {
  return derTag(0x0c, Buffer.from(s, "utf8"));
}

function utcTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  const yy = String(date.getUTCFullYear()).slice(-2);
  const str = `${yy}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(str, "ascii"));
}

function intBuf(buf) {
  let start = 0;
  while (start < buf.length - 1 && buf[start] === 0x00 && (buf[start + 1] & 0x80) === 0) {
    start++;
  }
  const trimmed = buf.subarray(start);
  const out = trimmed[0] & 0x80 ? Buffer.concat([Buffer.from([0x00]), trimmed]) : trimmed;
  return derTag(0x02, out);
}

function bitStr(buf) {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function generateSelfSignedCert(commonName = "localhost") {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" }
  });

  const serial = Buffer.from(Date.now().toString(16).padStart(16, "0"), "hex");
  const sha256WithRSA = seq(oid("1.2.840.113549.1.1.11"), Buffer.from([0x05, 0x00]));
  const name = seq(set(seq(oid("2.5.4.3"), utf8Str(commonName))));
  const now = new Date();
  const later = new Date(now.getTime() + 365 * 10 * 24 * 60 * 60 * 1000);
  const validity = seq(utcTime(now), utcTime(later));

  // SubjectAltName extension for localhost + 127.0.0.1
  const sanSeq = seq(
    derTag(0x82, Buffer.from("localhost", "ascii")),
    derTag(0x87, Buffer.from([127, 0, 0, 1]))
  );
  const extensions = derTag(0xa3, [
    seq(seq(oid("2.5.29.17"), derTag(0x04, sanSeq)))
  ]);

  const tbs = seq(
    derTag(0xa0, intBuf(Buffer.from([0x02]))), // v3
    intBuf(serial),
    sha256WithRSA,
    name,
    validity,
    name,
    publicKey,
    extensions
  );

  const signer = createSign("RSA-SHA256");
  signer.update(tbs);
  const sig = signer.sign(privateKey);
  const certDer = seq(tbs, sha256WithRSA, bitStr(sig));

  const b64 = certDer.toString("base64").match(/.{1,64}/g).join("\n");
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
  return { cert: certPem, key: privateKey };
}

/**
 * Load TLS certificate and key from configured paths, or generate/reuse a
 * self-signed certificate in certsDir for local testing.
 */
export function loadTlsCredentials(config) {
  if (config.tlsCertPath && config.tlsKeyPath) {
    return {
      cert: readFileSync(config.tlsCertPath, "utf8"),
      key: readFileSync(config.tlsKeyPath, "utf8"),
      selfSigned: false
    };
  }

  mkdirSync(config.certsDir, { recursive: true });
  const certFile = join(config.certsDir, "localhost-cert.pem");
  const keyFile = join(config.certsDir, "localhost-key.pem");
  if (existsSync(certFile) && existsSync(keyFile)) {
    return {
      cert: readFileSync(certFile, "utf8"),
      key: readFileSync(keyFile, "utf8"),
      selfSigned: true
    };
  }

  const generated = generateSelfSignedCert("localhost");
  writeFileSync(certFile, generated.cert, "utf8");
  writeFileSync(keyFile, generated.key, { encoding: "utf8", mode: 0o600 });
  return { ...generated, selfSigned: true };
}
