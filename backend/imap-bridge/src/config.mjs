import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const BRIDGE_ROOT = resolve(__dirname, "..");

/**
 * Load simple KEY=VALUE pairs from .env in BRIDGE_ROOT without overriding
 * variables already set in process.env.
 */
function loadDotEnv() {
  const envPath = join(BRIDGE_ROOT, ".env");
  if (!existsSync(envPath)) return;
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

export function loadConfig() {
  const workerUrl = (process.env.WORKER_URL || "").trim().replace(/\/+$/, "");
  if (!workerUrl) {
    throw new Error("WORKER_URL is required (set it in .env or environment)");
  }
  return {
    workerUrl,
    bindHost: (process.env.BIND_HOST || "127.0.0.1").trim(),
    imapsPort: Number(process.env.IMAPS_PORT || 993),
    smtpsPort: Number(process.env.SMTPS_PORT || 465),
    smtpPort: Number(process.env.SMTP_PORT || 587),
    tlsCertPath: (process.env.TLS_CERT_PATH || "").trim(),
    tlsKeyPath: (process.env.TLS_KEY_PATH || "").trim(),
    injectKvSignature: (process.env.INJECT_KV_SIGNATURE || "true").toLowerCase() !== "false",
    primaryLoginEmail: (process.env.PRIMARY_LOGIN_EMAIL || "").trim().toLowerCase(),
    dataDir: resolve(process.env.DATA_DIR || join(BRIDGE_ROOT, "data")),
    certsDir: resolve(process.env.CERTS_DIR || join(BRIDGE_ROOT, "certs"))
  };
}
