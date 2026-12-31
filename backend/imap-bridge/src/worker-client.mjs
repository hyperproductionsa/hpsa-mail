/**
 * HTTP client for the HPSA Mail Cloudflare Worker API.
 */
export class WorkerClient {
  constructor(baseUrl, fetchImpl = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetch = fetchImpl;
  }

  async #request(path, { method = "GET", token = "", body, isFormData = false } = {}) {
    const headers = {};
    if (token) headers["authorization"] = `Bearer ${token}`;
    if (body !== undefined && !isFormData) {
      headers["content-type"] = "application/json";
    }
    const response = await this.fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body)
    });
    if (!response.ok) {
      let detail = `${response.status} ${response.statusText}`;
      try {
        const err = await response.json();
        if (err && typeof err.error === "string") detail = err.error;
      } catch {
        // ignore non-JSON error bodies
      }
      const error = new Error(detail);
      error.status = response.status;
      throw error;
    }
    return response;
  }

  async login(email, password) {
    const res = await this.#request("/api/auth/login", {
      method: "POST",
      body: { email, password }
    });
    return res.json();
  }

  /**
   * Authenticate as the primary account or any enabled alias when primaryLoginEmail
   * is configured. Alias logins scope IMAP/SMTP to that specific mailbox.
   */
  async loginWithAliasSupport(email, password, primaryLoginEmail = "") {
    const normalized = String(email || "").trim().toLowerCase();
    const primary = String(primaryLoginEmail || "").trim().toLowerCase();

    try {
      const res = await this.login(normalized, password);
      const mailboxes = await this.getMailboxes(res.token);
      return {
        token: res.token,
        user: res.user,
        mailboxes: Array.isArray(mailboxes) ? mailboxes : [],
        activeMailbox: null,
        isAliasLogin: false
      };
    } catch (directErr) {
      if (!primary || normalized === primary) {
        throw directErr;
      }
      const res = await this.login(primary, password);
      const mailboxes = await this.getMailboxes(res.token);
      const list = Array.isArray(mailboxes) ? mailboxes : [];
      const matched = list.find((m) => String(m.email || "").trim().toLowerCase() === normalized);
      if (!matched) {
        throw new Error(`Alias mailbox ${normalized} not found`);
      }
      return {
        token: res.token,
        user: res.user,
        mailboxes: list,
        activeMailbox: matched,
        isAliasLogin: true
      };
    }
  }

  async getMailboxes(token) {
    const res = await this.#request("/api/mailboxes", { token });
    return res.json();
  }

  async getSignature(token, mailboxId) {
    const res = await this.#request(`/api/signature?mailboxId=${encodeURIComponent(mailboxId)}`, { token });
    return res.json();
  }

  async listThreads(token, folder, { limit = 100, before = "", mailboxId = "" } = {}) {
    const params = new URLSearchParams({ folder, limit: String(limit) });
    if (before) params.set("before", before);
    if (mailboxId) params.set("mailboxId", mailboxId);
    const res = await this.#request(`/api/threads?${params.toString()}`, { token });
    return res.json();
  }

  async listAllThreads(token, folder, maxThreads = 500, mailboxId = "") {
    const all = [];
    let before = "";
    while (all.length < maxThreads) {
      const page = await this.listThreads(token, folder, { limit: 100, before, mailboxId });
      const batch = Array.isArray(page.threads) ? page.threads : [];
      all.push(...batch);
      if (!page.nextBefore || batch.length === 0) break;
      before = page.nextBefore;
    }
    return all.slice(0, maxThreads);
  }

  async getThread(token, threadId) {
    const res = await this.#request(`/api/threads/${encodeURIComponent(threadId)}`, { token });
    return res.json();
  }

  async patchThread(token, threadId, patch) {
    const res = await this.#request(`/api/threads/${encodeURIComponent(threadId)}`, {
      method: "PATCH",
      token,
      body: patch
    });
    return res.json();
  }

  async uploadAttachment(token, { filename, contentType, content }) {
    const form = new FormData();
    const blob = new Blob([content], { type: contentType || "application/octet-stream" });
    form.append("file", blob, filename || "attachment");
    const res = await this.#request("/api/attachments", {
      method: "POST",
      token,
      body: form,
      isFormData: true
    });
    return res.json();
  }

  async downloadAttachment(token, attachmentId) {
    const res = await this.#request(`/api/attachments/${encodeURIComponent(attachmentId)}`, { token });
    return Buffer.from(await res.arrayBuffer());
  }

  async sendEmail(token, payload) {
    const res = await this.#request("/api/send", {
      method: "POST",
      token,
      body: payload
    });
    return res.json();
  }
}
