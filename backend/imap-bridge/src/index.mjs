import { loadConfig } from "./config.mjs";
import { loadTlsCredentials } from "./tls.mjs";
import { UidStore } from "./uid-store.mjs";
import { WorkerClient } from "./worker-client.mjs";
import { createImapServer } from "./imap-server.mjs";
import { createSmtpSubmissionServer } from "./smtp-server.mjs";

const config = loadConfig();
const tlsCredentials = loadTlsCredentials(config);
const uidStore = new UidStore(config.dataDir);
const workerClient = new WorkerClient(config.workerUrl);

const imapServer = createImapServer({ config, tlsCredentials, workerClient, uidStore });
const smtpsServer = createSmtpSubmissionServer({ config, tlsCredentials, workerClient, secure: true });
const smtpStartTlsServer = createSmtpSubmissionServer({ config, tlsCredentials, workerClient, secure: false });

imapServer.on("error", (err) => console.error("[IMAPS] Error:", err?.message || err));
smtpsServer.on("error", (err) => console.error("[SMTPS] Error:", err?.message || err));
smtpStartTlsServer.on("error", (err) => console.error("[SMTP ] Error:", err?.message || err));

imapServer.listen(config.imapsPort, config.bindHost, () => {
  console.log(`[IMAPS] Listening on ${config.bindHost}:${config.imapsPort}`);
});

smtpsServer.listen(config.smtpsPort, config.bindHost, () => {
  console.log(`[SMTPS] Listening on ${config.bindHost}:${config.smtpsPort}`);
});

smtpStartTlsServer.listen(config.smtpPort, config.bindHost, () => {
  console.log(`[SMTP ] Listening on ${config.bindHost}:${config.smtpPort} (STARTTLS)`);
});

console.log(`[INFO ] Worker API: ${config.workerUrl}`);
console.log(`[INFO ] KV signature injection: ${config.injectKvSignature ? "enabled" : "disabled"}`);
if (tlsCredentials.selfSigned) {
  console.log(`[INFO ] Using self-signed TLS cert in ${config.certsDir}`);
}

function shutdown() {
  imapServer.close();
  smtpsServer.close();
  smtpStartTlsServer.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
