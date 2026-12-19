(() => {
  "use strict";

  const API = "/api";
  const TOKEN_KEY = "hpsa_mail_token";
  const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;
  const MAX_TOTAL_ATTACHMENTS = 20 * 1024 * 1024;

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || "",
    user: null,
    mailboxes: [],
    mailboxId: "",
    preferredSendMailboxId: "",
    folder: "inbox",
    searchTerm: "",
    threads: [],
    nextBefore: null,
    selectedIds: new Set(),
    selectMode: false,
    activeThreadId: "",
    currentThread: null,
    expandedMessageIndexes: new Set(),
    listLoadingCount: 0,
    compose: {
      draftId: "",
      threadId: "",
      attachments: [],
      mode: "new"
    },
    lastSyncAt: new Date().toISOString(),
    syncTimer: null,
    workerOnline: true
  };

  let folderUnreadCount = 0;
  let activeMsgMenuCleanup = null;

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  function clearApiCaches() {
    if (!("caches" in window)) return;
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf("hpsa-api") === 0).map((k) => caches.delete(k))))
      .catch(() => {});
  }

  function invalidateApiPathsFor(path) {
    if (!("caches" in window)) return;
    const pathname = path.split("?")[0];
    let prefixes;
    if (pathname.startsWith("/threads")) {
      prefixes = ["/api/threads", "/api/folder-count"];
    } else if (pathname.startsWith("/drafts")) {
      prefixes = ["/api/drafts"];
    } else {
      prefixes = ["/api/"];
    }
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf("hpsa-api") === 0).map(async (name) => {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        await Promise.all(
          requests
            .filter((r) => prefixes.some((p) => r.url.indexOf(p) !== -1))
            .map((r) => cache.delete(r))
        );
      })))
      .catch(() => {});
  }

  function closeMsgContextMenu() {
    if (activeMsgMenuCleanup) {
      activeMsgMenuCleanup();
      activeMsgMenuCleanup = null;
    }
  }

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let effectiveTheme = systemTheme.matches ? "dark" : "light";

  function applyTheme() {
    const selected = systemTheme.matches ? "dark" : "light";
    effectiveTheme = selected;
    document.documentElement.dataset.theme = selected;
    document.documentElement.style.colorScheme = selected;
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.content = selected === "dark" ? "#000000" : "#ffffff";
    });
    document.querySelectorAll(".email-html-content, #composeEditor [data-hpsa-signature='true']").forEach((root) => {
      setEmailDarkMode(root, selected === "dark");
    });
  }

  applyTheme();
  systemTheme.addEventListener?.("change", applyTheme);

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (ch) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]
    ));

  const parseJson = (value, fallback = []) => {
    try {
      return typeof value === "string" ? JSON.parse(value) : (value ?? fallback);
    } catch {
      return fallback;
    }
  };

  const extractReplyTo = (headers, normalized = []) => {
    const all = [...(Array.isArray(normalized) ? normalized : [])];
    for (const [key, value] of Object.entries(headers || {})) {
      if (!/^(?:replyto|reply-to)$/i.test(key)) continue;
      const entries = Array.isArray(value) ? value : [value];
      entries.forEach((entry) => {
        if (typeof entry === "string") all.push(...(entry.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+/gi) || []));
        else if (entry && typeof entry.address === "string") all.push(entry.address);
      });
    }
    return [...new Map(all.filter((address) => typeof address === "string" && address.includes("@"))
      .map((address) => [address.toLowerCase(), address])).values()];
  };

  const initials = (nameOrEmail) => {
    const clean = String(nameOrEmail || "HP").trim();
    const parts = clean.split(/[\s@._-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase() || "HP";
  };

  // Compact MD5 (public-domain style) for Gravatar email hashes.
  function hpsaMd5(input) {
    const bytes = [];
    const encoded = unescape(encodeURIComponent(String(input)));
    for (let i = 0; i < encoded.length; i++) bytes.push(encoded.charCodeAt(i) & 0xff);
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const lenLow = bitLen >>> 0;
    const lenHigh = Math.floor(bitLen / 0x100000000) >>> 0;
    for (let i = 0; i < 4; i++) bytes.push((lenLow >>> (i * 8)) & 0xff);
    for (let i = 0; i < 4; i++) bytes.push((lenHigh >>> (i * 8)) & 0xff);
    const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
    const K = [];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const add = (x, y) => (x + y) & 0xffffffff;
    const rol = (x, n) => (x << n) | (x >>> (32 - n));
    for (let off = 0; off < bytes.length; off += 64) {
      const M = new Array(16);
      for (let i = 0; i < 16; i++) M[i] = (bytes[off + i * 4] | (bytes[off + i * 4 + 1] << 8) | (bytes[off + i * 4 + 2] << 16) | (bytes[off + i * 4 + 3] << 24)) >>> 0;
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        const tmp = D;
        D = C; C = B;
        B = add(B, rol(add(add(A, F), add(K[i], M[g])), S[i]));
        A = tmp;
      }
      a0 = add(a0, A); b0 = add(b0, B); c0 = add(c0, C); d0 = add(d0, D);
    }
    const hex = (v) => [0, 8, 16, 24].map(s => ((v >>> s) & 0xff).toString(16).padStart(2, "0")).join("");
    return hex(a0) + hex(b0) + hex(c0) + hex(d0);
  }

  function emailGravatarUrl(email, size) {
    const clean = String(email || "").trim().toLowerCase();
    if (!clean || clean.indexOf("@") < 0) return "";
    return "https://www.gravatar.com/avatar/" + hpsaMd5(clean) + "?s=" + size + "&d=404";
  }

  // Appends a Gravatar <img> over the initials fallback; removes itself on error.
  function attachGravatarAvatar(el, email, size) {
    const url = emailGravatarUrl(email, size || 96);
    if (!url || !el) return;
    const img = el.ownerDocument.createElement("img");
    img.src = url;
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("error", () => img.remove());
    el.appendChild(img);
  }

  const formatDate = (raw) => {
    if (!raw) return "";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    if (d.getFullYear() === now.getFullYear()) {
      return d.toLocaleDateString([], { month: "short", day: "numeric" });
    }
    return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  };

  const formatFullDate = (raw) => {
    if (!raw) return "";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    const parts = new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      month: "short",
      day: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(d).reduce((values, part) => {
      values[part.type] = part.value;
      return values;
    }, {});
    return `${parts.weekday}, ${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}`;
  };

  const formatBytes = (bytes) => {
    const n = Number(bytes || 0);
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
    return Math.max(1, Math.round(n / 1024)) + " KB";
  };

  const splitAddresses = (value) =>
    String(value || "")
      .split(/[;,]/)
      .map((item) => item.trim())
      .filter(Boolean);

  const isValidEmail = (email) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  const validateEmailAddresses = (addresses) => {
    const invalid = addresses.filter(addr => !isValidEmail(addr));
    return { valid: invalid.length === 0, invalid };
  };

  const svgIcon = (name) => {
    const icons = {
      star: '<svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
      important: '<svg viewBox="0 0 24 24"><path d="M4 5h11l5 7-5 7H4l4-7-4-7Z"/></svg>',
      archive: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>',
      inbox: '<svg viewBox="0 0 24 24"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"/></svg>',
      unread: '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
      read: '<svg viewBox="0 0 24 24"><path d="M21.2 8.4c.5.38.8.97.8 1.6v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 .8-1.6l8-6a2 2 0 0 1 2.4 0l8 6Z"/><path d="m22 10-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 10"/></svg>',
      spam: '<svg viewBox="0 0 24 24"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
      trash: '<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
      more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>',
      reply: '<svg viewBox="0 0 24 24"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>',
      replyAll: '<svg viewBox="0 0 24 24"><polyline points="7 17 2 12 7 7"/><polyline points="12 17 7 12 12 7"/><path d="M22 18v-2a4 4 0 0 0-4-4H7"/></svg>',
      forward: '<svg viewBox="0 0 24 24"><polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/></svg>',
      paperclip: '<svg viewBox="0 0 24 24"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
      download: '<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
      check: '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>',
      close: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
      expand: '<svg viewBox="0 0 24 24"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
      delete: '<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
      markunread: '<svg viewBox="0 0 24 24"><path d="M21.2 8.4c.5.38.8.97.8 1.6v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V10a2 2 0 0 1 .8-1.6l8-6a2 2 0 0 1 2.4 0l8 6Z"/><path d="m22 10-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 10"/></svg>',
      snooze: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
      send: '<svg viewBox="0 0 24 24"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
      save: '<svg viewBox="0 0 24 24"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>'
    };
    return icons[name] || "";
  };

  function setWorkerStatus(online) {
    state.workerOnline = online;
    const dot = $("#workerStatusDot");
    const text = $("#workerStatusText");
    if (dot) dot.classList.toggle("offline", !online);
    if (text) text.textContent = online ? "Worker connected" : "Connection issue";
  }

  async function request(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (state.token) headers.set("Authorization", "Bearer " + state.token);
    if (options.body && !(options.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    let response;
    try {
      response = await fetch(API + path, { ...options, headers });
      setWorkerStatus(true);
    } catch (error) {
      setWorkerStatus(false);
      throw error;
    }
    const type = response.headers.get("content-type") || "";
    const data = type.includes("application/json") ? await response.json() : await response.text();
    if (!response.ok) {
      throw new Error(data?.error || "Request failed (" + response.status + ")");
    }
    if ((options.method || "GET").toUpperCase() !== "GET") {
      invalidateApiPathsFor(path);
    }
    return data;
  }

  function notify(message, isError = false) {
    let node = $("#hpsaNotice");
    if (!node) {
      node = document.createElement("div");
      node.id = "hpsaNotice";
      document.body.append(node);
    }
    node.textContent = message;
    node.classList.toggle("error", isError);
    clearTimeout(node._timer);
    node._timer = setTimeout(() => node.remove(), 4000);
  }

  function buildDialogs() {
    if ($("#hpsaAuth")) return;

    const auth = document.createElement("div");
    auth.id = "hpsaAuth";
    auth.className = "modal-backdrop";
    auth.innerHTML = `
      <div class="modal-card">
        <div class="auth-brand">
          <img src="/logo.svg" alt="HPSA Mail" />
          <div>
            <h1>HPSA Mail</h1>
          </div>
        </div>
        <p class="auth-sub">Sign in to access your @hyperproduction.co.za mailboxes</p>
        <form id="hpsaLogin">
          <label class="field-label">Email address
            <input id="hpsaEmail" class="field-input" type="email" autocomplete="username" required />
          </label>
          <label class="field-label">Password
            <input id="hpsaPassword" class="field-input" type="password" autocomplete="current-password" required />
          </label>
          <p id="hpsaLoginError" class="error-text" role="alert"></p>
          <button class="btn-primary" style="width:100%" type="submit">Sign in</button>
        </form>
        <button id="hpsaPasswordResetOpen" type="button" class="link-btn">Change password with setup API key</button>
      </div>
    `;
    document.body.append(auth);

    const passwordDialog = document.createElement("div");
    passwordDialog.id = "hpsaPasswordDialog";
    passwordDialog.className = "modal-backdrop";
    passwordDialog.innerHTML = `
      <div class="modal-card">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">
          <h2 style="margin:0;font-size:18px">Change password</h2>
          <button id="hpsaPasswordClose" type="button" class="icon-btn" aria-label="Close">${svgIcon("close")}</button>
        </div>
        <form id="hpsaPasswordForm">
          <label class="field-label">Account email
            <input id="hpsaResetEmail" class="field-input" type="email" value="contact@hyperproduction.co.za" readonly />
          </label>
          <label class="field-label">Setup API key
            <input id="hpsaResetKey" class="field-input" type="password" autocomplete="off" required />
          </label>
          <label class="field-label">New password
            <input id="hpsaResetPassword" class="field-input" type="password" minlength="12" autocomplete="new-password" required />
          </label>
          <label class="field-label">Confirm new password
            <input id="hpsaResetConfirm" class="field-input" type="password" minlength="12" autocomplete="new-password" required />
          </label>
          <p id="hpsaResetError" class="error-text" role="alert"></p>
          <button id="hpsaResetSubmit" class="btn-primary" style="width:100%" type="submit">Update password</button>
        </form>
        <p style="margin:12px 0 0;font-size:12px;color:var(--text-secondary)">
          Updates the primary account password only. Existing mail and aliases are preserved.
        </p>
      </div>
    `;
    document.body.append(passwordDialog);

    const accountPopover = document.createElement("div");
    accountPopover.id = "hpsaAccountPopover";
    accountPopover.className = "account-popover hidden";
    document.body.append(accountPopover);

    const composeDock = document.createElement("div");
    composeDock.id = "hpsaCompose";
    composeDock.className = "compose-dock";
    composeDock.innerHTML = `
      <div class="compose-header">
        <button id="composeBackBtn" type="button" class="icon-btn compose-mobile-back" aria-label="Back to mail" title="Back">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
        </button>
        <strong id="composeTitle">New message</strong>
        <div class="compose-header-actions">
          <button id="composeMobileAttachBtn" type="button" class="icon-btn compose-mobile-action" aria-label="Attach files" title="Attach files">${svgIcon("paperclip")}</button>
          <button id="composeMobileSendBtn" type="button" class="icon-btn compose-mobile-action" aria-label="Send" title="Send">${svgIcon("send")}</button>
          <button id="composeMobileMenuBtn" type="button" class="icon-btn compose-mobile-action" aria-label="More options" title="More options">${svgIcon("more")}</button>
          <button id="composeExpandBtn" type="button" class="icon-btn" aria-label="Expand compose" title="Expand">${svgIcon("expand")}</button>
          <button id="composeCloseBtn" type="button" class="icon-btn" aria-label="Close compose" title="Close">${svgIcon("close")}</button>
        </div>
      </div>
      <form id="composeForm" class="compose-form">
        <div class="compose-field">
          <label for="composeFrom">From</label>
          <select id="composeFrom"></select>
        </div>
        <div class="compose-field">
          <label for="composeTo">To</label>
          <input id="composeTo" type="text" placeholder="Recipients (comma separated)" autocomplete="off" />
          <button id="composeToggleCcBcc" type="button" class="btn-ghost" style="font-size:12px">Cc/Bcc</button>
          <div id="composeToSuggestions" class="contact-suggestions hidden"></div>
        </div>
        <div id="composeCcRow" class="compose-field hidden">
          <label for="composeCc">Cc</label>
          <input id="composeCc" type="text" placeholder="Cc recipients" autocomplete="off" />
          <div id="composeCcSuggestions" class="contact-suggestions hidden"></div>
        </div>
        <div id="composeBccRow" class="compose-field hidden">
          <label for="composeBcc">Bcc</label>
          <input id="composeBcc" type="text" placeholder="Bcc recipients" autocomplete="off" />
          <div id="composeBccSuggestions" class="contact-suggestions hidden"></div>
        </div>
        <div class="compose-field">
          <label for="composeSubject">Subject</label>
          <input id="composeSubject" type="text" placeholder="Subject" />
        </div>
        <div class="compose-format-bar" role="toolbar" aria-label="Formatting">
          <button type="button" class="format-btn" data-cmd="bold" title="Bold"><b>B</b></button>
          <button type="button" class="format-btn" data-cmd="italic" title="Italic"><i>I</i></button>
          <button type="button" class="format-btn" data-cmd="underline" title="Underline"><u>U</u></button>
          <button type="button" class="format-btn" data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
          <button type="button" class="format-btn" data-cmd="insertUnorderedList" title="Bulleted list">• List</button>
          <button type="button" class="format-btn" data-cmd="createLink" title="Insert link">Link</button>
        </div>
        <div id="composeEditor" class="compose-editor" contenteditable="true" data-placeholder="Write your message…"></div>
        <div id="composeAttachments" class="compose-attachments hidden"></div>
        <div id="composeError" class="error-text" style="padding:0 16px;margin:4px 0"></div>
        <div class="compose-footer">
          <div class="compose-footer-left">
            <button id="composeSendBtn" type="submit" class="btn-primary">Send</button>
            <input id="composeFileInput" type="file" multiple class="hidden" />
            <button id="composeAttachBtn" type="button" class="icon-btn" title="Attach files" aria-label="Attach files">${svgIcon("paperclip")}</button>
            <button id="composeSaveDraftBtn" type="button" class="btn-outline">Save draft</button>
          </div>
          <div class="compose-footer-right">
            <button id="composeDiscardBtn" type="button" class="icon-btn btn-danger-ghost" title="Discard draft" aria-label="Discard draft">${svgIcon("trash")}</button>
          </div>
        </div>
      </form>
    `;
    document.body.append(composeDock);

    // Wire auth & password modal events
    $("#hpsaLogin").addEventListener("submit", handleLogin);
    const openPasswordDialog = () => {
      $("#hpsaAccountPopover")?.classList.add("hidden");
      passwordDialog.classList.add("open");
      $("#hpsaResetEmail").value = state.user?.email || "contact@hyperproduction.co.za";
      $("#hpsaResetKey").focus();
    };
    const closePasswordDialog = () => {
      passwordDialog.classList.remove("open");
      $("#hpsaPasswordForm").reset();
      $("#hpsaResetError").textContent = "";
    };
    document.addEventListener("hpsa:password-dialog-open", openPasswordDialog);
    $("#hpsaPasswordResetOpen").addEventListener("click", openPasswordDialog);
    $("#hpsaPasswordClose").addEventListener("click", closePasswordDialog);
    passwordDialog.addEventListener("click", (e) => {
      if (e.target === passwordDialog) closePasswordDialog();
    });
    $("#hpsaPasswordForm").addEventListener("submit", handlePasswordChange(closePasswordDialog));

    // Wire compose events
    $("#composeCloseBtn").addEventListener("click", closeCompose);
    $("#composeBackBtn").addEventListener("click", closeCompose);
    $("#composeMobileAttachBtn").addEventListener("click", () => $("#composeFileInput").click());
    $("#composeMobileSendBtn").addEventListener("click", () => $("#composeForm").requestSubmit());
    $("#composeMobileMenuBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      closeMsgContextMenu();
      const menu = document.createElement("div");
      menu.className = "msg-context-menu";
      [
        { label: "Save draft", icon: "save", action: () => saveDraft(false) },
        { label: "Discard draft", icon: "trash", action: () => discardCompose() }
      ].forEach((opt) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "msg-context-item";
        item.innerHTML = `${svgIcon(opt.icon)}<span>${opt.label}</span>`;
        item.addEventListener("click", () => {
          closeMsgContextMenu();
          opt.action();
        });
        menu.append(item);
      });
      document.body.append(menu);
      const rect = e.currentTarget.getBoundingClientRect();
      menu.style.top = rect.bottom + 4 + "px";
      menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + "px";
      const onOutside = (ev) => {
        if (!menu.contains(ev.target)) closeMsgContextMenu();
      };
      const onScroll = () => closeMsgContextMenu();
      const onKey = (ev) => {
        if (ev.key === "Escape") closeMsgContextMenu();
      };
      document.addEventListener("pointerdown", onOutside, true);
      window.addEventListener("scroll", onScroll, true);
      document.addEventListener("keydown", onKey, true);
      activeMsgMenuCleanup = () => {
        menu.remove();
        document.removeEventListener("pointerdown", onOutside, true);
        window.removeEventListener("scroll", onScroll, true);
        document.removeEventListener("keydown", onKey, true);
      };
    });
    $("#composeFrom").addEventListener("change", () => {
      applyComposeSignature($("#composeFrom").value, { forceInsert: true });
    });
    $("#composeExpandBtn").addEventListener("click", () => {
      composeDock.classList.toggle("expanded");
    });
    $("#composeToggleCcBcc").addEventListener("click", () => {
      $("#composeCcRow").classList.toggle("hidden");
      $("#composeBccRow").classList.toggle("hidden");
    });
    $("#composeAttachBtn").addEventListener("click", () => $("#composeFileInput").click());
    $("#composeFileInput").addEventListener("change", handleAttachmentSelect);
    $("#composeSaveDraftBtn").addEventListener("click", () => saveDraft(false));
    $("#composeDiscardBtn").addEventListener("click", discardCompose);
    $("#composeForm").addEventListener("submit", handleSend);

    const composeEditor = $("#composeEditor");
    const syncFormatButtons = () => {
      $$(".format-btn", composeDock).forEach((btn) => {
        const cmd = btn.dataset.cmd;
        let active = false;
        if (cmd !== "createLink") {
          try { active = !!document.queryCommandState(cmd); } catch (_) { /* unsupported */ }
        }
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
    };
    $$(".format-btn", composeDock).forEach((btn) => {
      // Keep focus/selection in the editor so execCommand applies to the
      // highlighted range instead of collapsing to the start.
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        const cmd = btn.dataset.cmd;
        composeEditor.focus();
        if (cmd === "createLink") {
          const url = window.prompt("Enter URL (https://...)");
          if (url) document.execCommand("createLink", false, url);
        } else {
          document.execCommand(cmd, false, null);
        }
        syncFormatButtons();
      });
    });
    ["keyup", "mouseup", "focus", "input"].forEach((evt) =>
      composeEditor.addEventListener(evt, syncFormatButtons)
    );
    document.addEventListener("selectionchange", () => {
      if (!composeDock.classList.contains("open")) return;
      const sel = window.getSelection();
      if (sel && sel.rangeCount && composeEditor.contains(sel.anchorNode)) {
        syncFormatButtons();
      }
    });

    wireContactAutocomplete($("#composeTo"), $("#composeToSuggestions"));
    wireContactAutocomplete($("#composeCc"), $("#composeCcSuggestions"));
    wireContactAutocomplete($("#composeBcc"), $("#composeBccSuggestions"));
  }

  function wireContactAutocomplete(inputEl, listEl) {
    let timer = null;
    inputEl.addEventListener("input", () => {
      clearTimeout(timer);
      const segments = inputEl.value.split(/[,;]/);
      const fragment = (segments[segments.length - 1] || "").trim();
      if (fragment.length < 2) {
        listEl.classList.add("hidden");
        return;
      }
      timer = setTimeout(async () => {
        try {
          const rows = await request("/contacts?q=" + encodeURIComponent(fragment));
          if (!Array.isArray(rows) || !rows.length) {
            listEl.classList.add("hidden");
            return;
          }
          listEl.replaceChildren();
          rows.slice(0, 6).forEach((contact) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "contact-suggestion";
            btn.innerHTML = `<span>${esc(contact.name || contact.email)}</span><small>${esc(contact.email)}</small>`;
            btn.addEventListener("click", () => {
              const parts = inputEl.value.split(/[,;]/);
              parts[parts.length - 1] = " " + contact.email;
              inputEl.value = parts.map((p) => p.trim()).filter(Boolean).join(", ") + ", ";
              listEl.classList.add("hidden");
              inputEl.focus();
            });
            listEl.append(btn);
          });
          listEl.classList.remove("hidden");
        } catch {
          listEl.classList.add("hidden");
        }
      }, 200);
    });
    document.addEventListener("click", (e) => {
      if (!listEl.contains(e.target) && e.target !== inputEl) {
        listEl.classList.add("hidden");
      }
    });
  }

  async function handleLogin(e) {
    e.preventDefault();
    const btn = $("#hpsaLogin button[type='submit']");
    btn.disabled = true;
    btn.textContent = "Signing in…";
    $("#hpsaLoginError").textContent = "";
    try {
      const result = await request("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: $("#hpsaEmail").value.trim(),
          password: $("#hpsaPassword").value
        })
      });
      state.token = result.token;
      localStorage.setItem(TOKEN_KEY, state.token);
      $("#hpsaAuth").classList.remove("open");
      await initialise();
    } catch (error) {
      $("#hpsaLoginError").textContent = error.message;
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign in";
    }
  }

  function handlePasswordChange(closeDialog) {
    return async (e) => {
      e.preventDefault();
      const btn = $("#hpsaResetSubmit");
      const password = $("#hpsaResetPassword").value;
      if (password !== $("#hpsaResetConfirm").value) {
        $("#hpsaResetError").textContent = "Passwords do not match.";
        return;
      }
      btn.disabled = true;
      btn.textContent = "Updating…";
      $("#hpsaResetError").textContent = "";
      try {
        const wasSignedIn = !!state.token;
        const result = await fetch(API + "/auth/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: $("#hpsaResetEmail").value,
            setupKey: $("#hpsaResetKey").value,
            password
          })
        });
        const data = await result.json();
        if (!result.ok) throw new Error(data.error || "Password change failed");
        state.token = data.token;
        localStorage.setItem(TOKEN_KEY, state.token);
        closeDialog();
        notify("Password updated.");
        if (!wasSignedIn) {
          $("#hpsaAuth").classList.remove("open");
          await initialise();
        }
      } catch (error) {
        $("#hpsaResetError").textContent = error.message;
      } finally {
        btn.disabled = false;
        btn.textContent = "Update password";
      }
    };
  }

  function signOut() {
    clearInterval(state.syncTimer);
    document.body.classList.remove("thread-open", "compose-open");
    $("#hpsaCompose")?.classList.remove("open", "expanded");
    localStorage.removeItem(TOKEN_KEY);
    clearApiCaches();
    state.token = "";
    state.user = null;
    state.mailboxes = [];
    state.threads = [];
    state.currentThread = null;
    $("#hpsaAccountPopover")?.classList.add("hidden");
    $("#hpsaAuth").classList.add("open");
  }

  function renderAccountUI() {
    const sendBox =
      state.mailboxes.find((b) => b.id === state.preferredSendMailboxId) ||
      state.mailboxes.find((b) => Number(b.is_primary)) ||
      state.mailboxes[0];
    const activeMailbox = state.mailboxes.find((b) => b.id === state.mailboxId);

    const avatarEl = $("#accountAvatar");
    if (avatarEl) {
      avatarEl.textContent = initials(activeMailbox?.name || (state.mailboxId ? state.user?.display_name : "All mailboxes"));
      attachGravatarAvatar(avatarEl, activeMailbox?.email || state.user?.email, 80);
    }

    const composeFrom = $("#composeFrom");
    if (composeFrom) {
      composeFrom.innerHTML = state.mailboxes
        .map((b) => `<option value="${esc(b.id)}">${esc(b.name ? `${b.name} <${b.email}>` : b.email)}</option>`)
        .join("");
      if (sendBox) composeFrom.value = sendBox.id;
    }

    renderAccountPopover();
  }

  function renderAccountPopover() {
    const pop = $("#hpsaAccountPopover");
    if (!pop) return;
    const activeBox = state.mailboxes.find((b) => b.id === state.mailboxId);

    pop.innerHTML = `
      <div class="account-head">
        <div class="row-avatar" style="width:44px;height:44px;background:var(--accent);color:#000">${esc(initials(activeBox?.name || state.user?.display_name))}</div>
        <div style="min-width:0;flex:1">
          <div style="font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            ${esc(activeBox?.name || (state.mailboxId ? state.user?.display_name : "All mailboxes"))}
          </div>
          <div style="font-size:12px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            ${esc(activeBox?.email || state.user?.email || "")}
          </div>
        </div>
      </div>
      <div style="margin-top:12px;font-size:12px;font-weight:600;color:var(--text-secondary)">Mailbox</div>
      <div class="account-alias-list" id="aliasList"></div>
      <div class="account-actions">
        ${state.user?.email?.toLowerCase() === "contact@hyperproduction.co.za" ? '<button id="popArchiveRebuild" type="button" class="btn-outline" style="width:100%">Rebuild email archive</button><div id="popArchiveStatus" style="font-size:12px;color:var(--text-secondary);padding:0 4px"></div>' : ""}
        <button id="popChangePassword" type="button" class="btn-outline" style="width:100%">Change password</button>
        <button id="popSignOut" type="button" class="btn-ghost btn-danger-ghost" style="width:100%;justify-content:center">Sign out</button>
      </div>
    `;
    const popAvatarEl = pop.querySelector(".account-head .row-avatar");
    if (popAvatarEl) attachGravatarAvatar(popAvatarEl, activeBox?.email || state.user?.email, 88);

    const aliasList = $("#aliasList", pop);
    const allMailboxes = document.createElement("button");
    allMailboxes.type = "button";
    allMailboxes.className = "alias-item" + (!state.mailboxId ? " active" : "");
    allMailboxes.innerHTML = `<div><div>All mailboxes</div><small>Combined inbox</small></div>${!state.mailboxId ? svgIcon("check") : ""}`;
    allMailboxes.addEventListener("click", () => {
      state.mailboxId = "";
      state.selectedIds.clear();
      closeThreadView(false);
      renderAccountUI();
      pop.classList.add("hidden");
      loadMessages();
      startBackgroundSync();
      notify("Showing all mailboxes");
    });
    aliasList.append(allMailboxes);
    state.mailboxes.forEach((box) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "alias-item" + (box.id === state.mailboxId ? " active" : "");
      btn.innerHTML = `
        <div>
          <div>${esc(box.name || box.email)}</div>
          <small>${esc(box.email)}</small>
        </div>
        ${box.id === state.mailboxId ? svgIcon("check") : ""}
      `;
      btn.addEventListener("click", () => {
        state.mailboxId = box.id;
        state.preferredSendMailboxId = box.id;
        state.selectedIds.clear();
        closeThreadView(false);
        renderAccountUI();
        pop.classList.add("hidden");
        loadMessages();
        startBackgroundSync();
        notify("Mailbox switched to " + box.email);
      });
      aliasList.append(btn);
    });

    $("#popChangePassword", pop).addEventListener("click", () => {
      document.dispatchEvent(new Event("hpsa:password-dialog-open"));
    });
    const archiveButton = $("#popArchiveRebuild", pop);
    if (archiveButton) {
      const archiveStatus = $("#popArchiveStatus", pop);
      request("/admin/archive-rebuild").then(stats => {
        archiveStatus.textContent = stats.total
          ? `${stats.completed}/${stats.total} archived messages rebuilt · ${stats.failed} failed · ${stats.withoutRaw} without raw archive`
          : "No archived messages found";
      }).catch(() => {});
      let archivePoll = null;
      const renderArchiveStatus = async () => {
        if (!pop.isConnected || pop.classList.contains("hidden")) {
          if (archivePoll) { clearInterval(archivePoll); archivePoll = null; }
          return null;
        }
        const stats = await request("/admin/archive-rebuild");
        const run = stats.workflow;
        if (run && ["queued","running"].includes(run.status)) {
          archiveButton.disabled = true;
          archiveButton.textContent = "Rebuilding…";
          archiveStatus.textContent = `${stats.completed}/${stats.total} messages rebuilt · ${stats.remaining} remaining · running in background`;
          if (!archivePoll) archivePoll = setInterval(() => renderArchiveStatus().catch(() => {}), 2500);
        } else {
          if (archivePoll) { clearInterval(archivePoll); archivePoll = null; }
          archiveButton.disabled = false;
          archiveButton.textContent = "Rebuild email archive";
          archiveStatus.textContent = `${stats.completed}/${stats.total} messages rebuilt · ${stats.failed} failed · ${stats.withoutRaw} without raw archive · ${stats.recipientRows} recipients · ${stats.mailboxMembershipRows} mailbox records`;
          if (run?.status === "completed") notify("Email archive rebuild completed.");
          else if (run?.status === "completed_with_errors" || run?.status === "failed") {
            archiveStatus.textContent += " · " + (run.last_error || "Some messages need retry");
          }
        }
        return stats;
      };
      renderArchiveStatus().catch(() => {});
      archiveButton.addEventListener("click", async () => {
        archiveButton.disabled = true;
        archiveButton.textContent = "Starting…";
        archiveStatus.textContent = "Starting background archive rebuild…";
        try {
          await request("/admin/archive-rebuild", {
            method: "POST",
            body: JSON.stringify({ action: "start" })
          });
          await renderArchiveStatus();
        } catch (error) {
          archiveStatus.textContent = error.message;
          notify(error.message, true);
          archiveButton.disabled = false;
          archiveButton.textContent = "Rebuild email archive";
        }
      });
    }
    $("#popSignOut", pop).addEventListener("click", signOut);
  }

  let eventsWired = false;
  function wireGlobalEvents() {
    if (eventsWired) return;
    eventsWired = true;

    const searchInput = $("#mailSearch");
    const clearSearchBtn = $("#searchClearBtn");
    let searchTimer = null;
    searchInput.addEventListener("input", () => {
      clearSearchBtn.classList.toggle("hidden", !searchInput.value);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.searchTerm = searchInput.value.trim();
        closeThreadView(false);
        loadMessages();
      }, 280);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        clearTimeout(searchTimer);
        state.searchTerm = searchInput.value.trim();
        closeThreadView(false);
        loadMessages();
      }
    });
    clearSearchBtn.addEventListener("click", () => {
      searchInput.value = "";
      clearSearchBtn.classList.add("hidden");
      state.searchTerm = "";
      loadMessages();
    });

    $("#brandHome").addEventListener("click", (e) => {
      e.preventDefault();
      setFolder("inbox");
    });

    $("#composeBtn").addEventListener("click", () => openCompose({ mode: "new" }));
    $("#mobileComposeBtn").addEventListener("click", () => openCompose({ mode: "new" }));

    $("#refreshBtn").addEventListener("click", () => loadMessages());
    $("#loadMoreBtn").addEventListener("click", () => loadMessages(true));
    $("#threadBackBtn").addEventListener("click", () => closeThreadView(true));

    const listViewEl = $("#listView");
    const listScrollEl = $("#listScroll");
    const ptrInd = $("#ptrIndicator");
    const ptrSvg = ptrInd ? ptrInd.querySelector("svg") : null;
    let ptrStartY = 0;
    let ptrPulling = false;
    let ptrDist = 0;
    const applyPtr = () => {
      const pull = Math.min(ptrDist * 0.5, 100);
      const list = $("#hpsaThreadList");
      if (list) list.style.transform = pull ? "translateY(" + pull + "px)" : "";
      if (ptrInd) ptrInd.style.opacity = String(Math.min(ptrDist / 70, 1));
      if (ptrSvg) ptrSvg.style.transform = "rotate(" + Math.min(ptrDist * 3, 360) + "deg)";
    };
    const resetPtr = () => {
      ptrPulling = false;
      ptrDist = 0;
      applyPtr();
      if (ptrInd) ptrInd.classList.remove("spinning");
    };
    listViewEl.addEventListener("touchstart", (e) => {
      if (listScrollEl.scrollTop <= 0 && !state.selectMode && !listViewEl.classList.contains("hidden")
        && window.matchMedia("(max-width: 767px)").matches) {
        ptrStartY = e.touches[0].clientY;
        ptrPulling = true;
        ptrDist = 0;
      }
    }, { passive: true });
    listViewEl.addEventListener("touchmove", (e) => {
      if (!ptrPulling) return;
      ptrDist = Math.max(0, e.touches[0].clientY - ptrStartY);
      applyPtr();
    }, { passive: true });
    listViewEl.addEventListener("touchend", () => {
      if (!ptrPulling) return;
      ptrPulling = false;
      if (ptrDist > 70) {
        if (ptrInd) ptrInd.classList.add("spinning");
        Promise.resolve(loadMessages(false)).finally(resetPtr);
      } else {
        resetPtr();
      }
    }, { passive: true });
    listViewEl.addEventListener("touchcancel", resetPtr, { passive: true });

    $("#selectAllCheckbox").addEventListener("change", (e) => {
      if (e.target.checked) {
        state.threads.forEach((t) => state.selectedIds.add(t.id));
      } else {
        state.selectedIds.clear();
      }
      renderList();
    });

    $$("[data-folder]").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        setFolder(link.dataset.folder);
        if (window.innerWidth < 768) closeMobileDrawer();
      });
    });

    const menuBtn = $("#menuBtn");
    const sidebar = $("#sidebar");
    const overlay = $("#overlay");
    const closeMobileDrawer = () => {
      sidebar.classList.remove("mobile-open");
      overlay.classList.add("hidden");
    };
    menuBtn.addEventListener("click", () => {
      if (window.innerWidth >= 768) {
        sidebar.classList.toggle("collapsed");
      } else {
        const opening = !sidebar.classList.contains("mobile-open");
        sidebar.classList.toggle("mobile-open", opening);
        overlay.classList.toggle("hidden", !opening);
      }
    });
    overlay.addEventListener("click", closeMobileDrawer);

    $("#accountBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      renderAccountPopover();
      $("#hpsaAccountPopover").classList.toggle("hidden");
    });
    document.addEventListener("click", (e) => {
      const pop = $("#hpsaAccountPopover");
      if (pop && !pop.classList.contains("hidden") && !pop.contains(e.target) && !$("#accountBtn").contains(e.target)) {
        pop.classList.add("hidden");
      }
      if (!e.target.closest?.(".thread-mobile-more")) {
        $$(".thread-mobile-more[open]").forEach((menu) => { menu.open = false; });
      }
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        $("#hpsaAccountPopover")?.classList.add("hidden");
        const threadMenus = $$(".thread-mobile-more[open]");
        if (threadMenus.length) {
          threadMenus.forEach((menu) => { menu.open = false; });
        } else if ($("#hpsaCompose")?.classList.contains("open")) {
          closeCompose();
        } else if (!$("#threadView")?.classList.contains("hidden")) {
          closeThreadView(true);
        }
      } else if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") && !document.activeElement?.isContentEditable) {
        e.preventDefault();
        searchInput.focus();
      }
    });
  }

  async function initialise() {
    const [user, boxes] = await Promise.all([request("/me"), request("/mailboxes")]);
    state.user = user;
    state.mailboxes = Array.isArray(boxes) ? boxes : [];
    if (!state.mailboxes.length) throw new Error("No mailboxes are configured for this account.");
    state.mailboxId = "";
    state.preferredSendMailboxId =
      state.mailboxes.find((b) => Number(b.is_primary))?.id || state.mailboxes[0].id;
    document.body.dataset.mailUser = user.email || "";

    renderAccountUI();
    wireGlobalEvents();
    window.addEventListener("popstate", routeFromHash);
    await loadMessages();
    routeFromHash();
    startBackgroundSync();
  }

  function startBackgroundSync() {
    clearInterval(state.syncTimer);
    state.lastSyncAt = new Date().toISOString();
    state.syncTimer = setInterval(async () => {
      if (!state.token || document.hidden) return;
      try {
        const res = await request("/sync?since=" + encodeURIComponent(state.lastSyncAt) + "&mailboxId=" + encodeURIComponent(state.mailboxId));
        if (res.serverTime) state.lastSyncAt = res.serverTime;
        if (Array.isArray(res.changes) && res.changes.length > 0) {
          if (!$("#threadView").classList.contains("hidden") && state.activeThreadId) {
            if (res.changes.some((c) => c.id === state.activeThreadId)) {
              await openThread(state.activeThreadId, { silent: true });
            }
          }
          await loadMessages(false, { preserveSelection: true });
        }
      } catch {
        // Sync failures already update the Worker status indicator inside request().
      }
    }, 30000);
  }

  const ROUTE_FOLDERS = ["inbox", "sent", "drafts", "starred", "important", "archive", "trash", "spam"];

  function routeHash() {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    const folder = ROUTE_FOLDERS.includes(parts[0]) ? parts[0] : "inbox";
    const threadId = parts[1] === "t" && parts[2] ? decodeURIComponent(parts[2]) : "";
    return { folder, threadId };
  }

  function syncHash(replace = false) {
    const hash = "#/" + state.folder + (state.activeThreadId ? "/t/" + encodeURIComponent(state.activeThreadId) : "");
    if (location.hash === hash) return;
    if (replace) history.replaceState(null, "", hash);
    else history.pushState(null, "", hash);
  }

  function routeFromHash() {
    if (!state.token) return;
    const { folder, threadId } = routeHash();
    if (threadId) {
      if (state.folder !== folder) applyFolder(folder);
      if (state.activeThreadId !== threadId) openThread(threadId);
      else syncHash(true);
    } else if (state.activeThreadId || state.folder !== folder) {
      if (state.folder !== folder) applyFolder(folder);
      else closeThreadView(false);
      syncHash(true);
    } else {
      syncHash(true);
    }
  }

  function applyFolder(next) {
    state.folder = next;
    state.selectedIds.clear();
    state.selectMode = false;
    document.body.classList.remove("select-mode");
    $$("[data-folder]").forEach((link) => {
      link.classList.toggle("active", link.dataset.folder === state.folder);
    });
    folderUnreadCount = 0;
    updateFolderHeading();
    closeThreadView(false);
    loadMessages();
  }

  function setFolder(next) {
    applyFolder(next);
    syncHash();
  }

  function updateFolderHeading() {
    const el = $("#folderHeading");
    if (!el) return;
    el.textContent = state.folder.toUpperCase() + (folderUnreadCount > 0 ? " (" + folderUnreadCount + ")" : "");
  }

  async function refreshFolderCount() {
    if (state.folder === "drafts" || state.searchTerm) {
      folderUnreadCount = 0;
      updateFolderHeading();
      return;
    }
    const folder = state.folder;
    const mailboxId = state.mailboxId;
    try {
      const data = await request("/folder-count?folder=" + encodeURIComponent(folder) + "&mailboxId=" + encodeURIComponent(mailboxId));
      if (state.folder !== folder || state.mailboxId !== mailboxId) return;
      folderUnreadCount = Number(data.count) || 0;
    } catch {
      folderUnreadCount = 0;
    }
    updateFolderHeading();
  }

  async function loadMessages(append = false, options = {}) {
    state.listLoadingCount++;
    const refreshButton = $("#refreshBtn");
    refreshButton?.classList.add("is-loading");
    refreshButton?.setAttribute("aria-busy", "true");
    if (refreshButton) refreshButton.title = "Refreshing mail";
    try {
      if (!options.preserveSelection) state.selectedIds.clear();
      if (state.folder === "drafts") {
        const drafts = await request("/drafts?mailboxId=" + encodeURIComponent(state.mailboxId));
        state.threads = (Array.isArray(drafts) ? drafts : []).map((d) => ({
          id: d.id,
          isDraft: true,
          rawDraft: d,
          subject: d.subject || "(no subject)",
          snippet: d.body_text || "Draft",
          last_message_at: d.updated_at,
          is_read: 1,
          is_starred: 0,
          is_important: 0,
          message_count: 1,
          participants: parseJson(d.to_json, []).join(", ") || "Draft"
        }));
        state.nextBefore = null;
        renderList();
        refreshFolderCount();
        return;
      }

      const params = new URLSearchParams({
        folder: state.folder,
        mailboxId: state.mailboxId,
        limit: "50"
      });
      if (state.searchTerm) params.set("q", state.searchTerm);
      if (append && state.nextBefore) params.set("before", state.nextBefore);

      const result = await request("/threads?" + params.toString());
      const rows = result.threads || [];
      state.threads = append ? [...state.threads, ...rows] : rows;
      state.nextBefore = result.nextBefore || null;
      renderList();
      refreshFolderCount();
    } catch (error) {
      notify(error.message, true);
      if (/Authentication required|token/i.test(error.message)) {
        signOut();
      }
    } finally {
      state.listLoadingCount = Math.max(0, state.listLoadingCount - 1);
      const stillLoading = state.listLoadingCount > 0;
      refreshButton?.classList.toggle("is-loading", stillLoading);
      if (stillLoading) refreshButton?.setAttribute("aria-busy", "true");
      else {
        refreshButton?.removeAttribute("aria-busy");
        if (refreshButton) refreshButton.title = "Refresh";
      }
    }
  }

  function renderBulkActions() {
    const host = $("#bulkActions");
    const count = state.selectedIds.size;
    state.selectMode = count > 0;
    document.body.classList.toggle("select-mode", count > 0);
    $("#folderHeading").classList.toggle("hidden", count > 0);
    host.classList.toggle("hidden", count === 0);
    if (!count) {
      host.replaceChildren();
      return;
    }

    const actions = [];
    if (state.folder === "drafts") {
      actions.push({ label: "Delete drafts", icon: "trash", fn: () => bulkDeleteDrafts() });
    } else {
      if (state.folder === "archive") {
        actions.push({ label: "Move to inbox", icon: "inbox", fn: () => bulkPatch({ isArchived: false, folderKey: "inbox" }) });
      } else {
        actions.push({ label: "Archive", icon: "archive", fn: () => bulkPatch({ isArchived: true }) });
      }
      actions.push({ label: "Mark read", icon: "read", fn: () => bulkPatch({ isRead: true }) });
      actions.push({ label: "Mark unread", icon: "unread", fn: () => bulkPatch({ isRead: false }) });
      if (state.folder === "spam") {
        actions.push({ label: "Not spam", icon: "inbox", fn: () => bulkPatch({ folderKey: "inbox" }) });
      } else {
        actions.push({ label: "Report spam", icon: "spam", fn: () => bulkPatch({ folderKey: "spam" }) });
      }
      if (state.folder === "trash") {
        actions.push({ label: "Restore", icon: "inbox", fn: () => bulkPatch({ isTrashed: false }) });
      } else {
        actions.push({ label: "Delete", icon: "trash", fn: () => bulkPatch({ isTrashed: true }) });
      }
    }

    host.replaceChildren();
    if (state.selectMode) {
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "icon-btn";
      cancelBtn.title = "Cancel selection";
      cancelBtn.setAttribute("aria-label", "Cancel selection");
      cancelBtn.innerHTML = svgIcon("close");
      cancelBtn.addEventListener("click", exitSelectMode);
      host.append(cancelBtn);
    }
    actions.forEach((act) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "icon-btn";
      btn.title = act.label;
      btn.setAttribute("aria-label", act.label);
      btn.innerHTML = svgIcon(act.icon);
      btn.addEventListener("click", act.fn);
      host.append(btn);
    });
    const countLabel = document.createElement("span");
    countLabel.style.cssText = "font-size:12px;color:var(--accent);font-weight:600;margin-left:4px";
    countLabel.textContent = count + " selected";
    host.append(countLabel);
  }

  function enterSelectMode(threadId) {
    state.selectMode = true;
    state.selectedIds.add(threadId);
    document.body.classList.add("select-mode");
    renderList();
  }

  function exitSelectMode() {
    state.selectMode = false;
    state.selectedIds.clear();
    document.body.classList.remove("select-mode");
    renderList();
  }

  function toggleThreadSelection(id) {
    if (state.selectedIds.has(id)) state.selectedIds.delete(id);
    else state.selectedIds.add(id);
    renderList();
  }

  function closeSwipeWrap(wrap) {
    const row = wrap.querySelector(".hpsa-row");
    if (row) row.style.transform = "";
    delete wrap.dataset.swipe;
    wrap.classList.remove("swipe-active");
  }

  async function bulkPatch(change) {
    const ids = [...state.selectedIds];
    if (!ids.length) return;
    try {
      await Promise.all(
        ids.map((id) => request("/threads/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify(change) }))
      );
      state.selectedIds.clear();
      state.selectMode = false;
      document.body.classList.remove("select-mode");
      await loadMessages();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function bulkDeleteDrafts() {
    const ids = [...state.selectedIds];
    if (!ids.length) return;
    try {
      await Promise.all(ids.map((id) => request("/drafts/" + encodeURIComponent(id), { method: "DELETE" })));
      state.selectedIds.clear();
      state.selectMode = false;
      document.body.classList.remove("select-mode");
      await loadMessages();
    } catch (error) {
      notify(error.message, true);
    }
  }

  function renderList() {
    const host = $("#hpsaThreadList");
    host.replaceChildren();
    renderBulkActions();

    const selectAll = $("#selectAllCheckbox");
    selectAll.checked = state.threads.length > 0 && state.selectedIds.size === state.threads.length;
    selectAll.indeterminate = state.selectedIds.size > 0 && state.selectedIds.size < state.threads.length;

    $("#loadMoreWrap").classList.toggle("hidden", !state.nextBefore);

    if (!state.threads.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.innerHTML = `
        ${svgIcon(state.folder === "spam" ? "spam" : "inbox")}
        <h3>${state.searchTerm ? "No matching emails" : "Nothing in " + esc(state.folder)}</h3>
        <p>${state.searchTerm ? "Try a different keyword or clear your search." : "Messages in this folder will appear here."}</p>
      `;
      host.append(empty);
      $("#messageRange").textContent = "";
      return;
    }

    state.threads.forEach((t) => {
      const isSelected = state.selectedIds.has(t.id);
      const isUnread = !Number(t.is_read);
      const wrap = document.createElement("div");
      wrap.className = "hpsa-row-wrap";
      const row = document.createElement("div");
      row.className = "hpsa-row" + (isUnread ? " unread" : "") + (isSelected ? " selected" : "");
      row.dataset.threadId = t.id;
      row.setAttribute("role", "listitem");

      const checkLabel = document.createElement("label");
      checkLabel.className = "checkbox-wrap";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = isSelected;
      checkbox.setAttribute("aria-label", "Select thread");
      checkbox.addEventListener("click", (e) => e.stopPropagation());
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) state.selectedIds.add(t.id);
        else state.selectedIds.delete(t.id);
        row.classList.toggle("selected", checkbox.checked);
        renderBulkActions();
        selectAll.checked = state.selectedIds.size === state.threads.length;
        selectAll.indeterminate = state.selectedIds.size > 0 && state.selectedIds.size < state.threads.length;
      });
      checkLabel.append(checkbox);
      checkLabel.addEventListener("click", (e) => e.stopPropagation());

      const starBtn = document.createElement("button");
      starBtn.type = "button";
      starBtn.className = "star-btn" + (Number(t.is_starred) ? " active" : "");
      starBtn.title = Number(t.is_starred) ? "Unstar" : "Star";
      starBtn.innerHTML = svgIcon("star");
      if (t.isDraft) starBtn.disabled = true;
      starBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const next = !Number(t.is_starred);
        try {
          await request("/threads/" + encodeURIComponent(t.id), {
            method: "PATCH",
            body: JSON.stringify({ isStarred: next })
          });
          t.is_starred = next ? 1 : 0;
          starBtn.classList.toggle("active", next);
        } catch (error) {
          notify(error.message, true);
        }
      });

      const impBtn = document.createElement("button");
      impBtn.type = "button";
      impBtn.className = "imp-btn" + (Number(t.is_important) ? " active" : "");
      impBtn.title = Number(t.is_important) ? "Remove important" : "Mark important";
      impBtn.innerHTML = svgIcon("important");
      if (t.isDraft) impBtn.disabled = true;
      impBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const next = !Number(t.is_important);
        try {
          await request("/threads/" + encodeURIComponent(t.id), {
            method: "PATCH",
            body: JSON.stringify({ isImportant: next })
          });
          t.is_important = next ? 1 : 0;
          impBtn.classList.toggle("active", next);
        } catch (error) {
          notify(error.message, true);
        }
      });

      const avatar = document.createElement("div");
      avatar.className = "row-avatar";
      const displaySender = t.isDraft ? "Draft" : (t.participants || "Unknown");
      avatar.textContent = initials(displaySender);
      if (!t.isDraft) attachGravatarAvatar(avatar, t.sender_email, 64);

      const main = document.createElement("div");
      main.className = "row-main";

      const sender = document.createElement("div");
      sender.className = "row-sender";
      sender.textContent = displaySender;
      if (Number(t.message_count) > 1) {
        const badge = document.createElement("span");
        badge.className = "row-count";
        badge.textContent = String(t.message_count);
        sender.append(badge);
      }

      const summary = document.createElement("div");
      summary.className = "row-summary";
      const subj = document.createElement("span");
      subj.className = "row-subject";
      subj.textContent = t.subject || "(no subject)";
      
      // Add paperclip icon if thread has attachments
      if (t.attachment_count && t.attachment_count > 0) {
        const paperclip = document.createElement("span");
        paperclip.className = "subject-attachment-icon";
        paperclip.innerHTML = svgIcon("paperclip");
        paperclip.title = `${t.attachment_count} attachment${t.attachment_count > 1 ? 's' : ''}`;
        subj.append(paperclip);
      }
      
      const snip = document.createElement("span");
      snip.className = "row-snippet";
      snip.textContent = t.snippet ? " — " + t.snippet : "";
      summary.append(subj, snip);

      // Attachment chips
      if (t.attachment_count && t.attachment_count > 0) {
        const attachmentChips = document.createElement("div");
        attachmentChips.className = "row-attachments";
        const attachmentNames = t.attachment_names ? t.attachment_names.split(",") : [];
        attachmentNames.forEach(name => {
          const chip = document.createElement("span");
          chip.className = "attachment-chip";
          chip.innerHTML = svgIcon("paperclip") + " " + name.trim();
          attachmentChips.append(chip);
        });
        if (t.attachment_count > 3) {
          const moreChip = document.createElement("span");
          moreChip.className = "attachment-chip more";
          moreChip.textContent = `+${t.attachment_count - 3} more`;
          attachmentChips.append(moreChip);
        }
        summary.append(attachmentChips);
      }

      main.append(sender, summary);

      const when = document.createElement("span");
      when.className = "row-when";
      when.textContent = formatDate(t.last_message_at);

      // Hover actions (Gmail-style)
      const hoverActions = document.createElement("div");
      hoverActions.className = "row-hover-actions";

      const archiveBtn = document.createElement("button");
      archiveBtn.type = "button";
      archiveBtn.className = "hover-action-btn";
      archiveBtn.title = "Archive";
      archiveBtn.innerHTML = svgIcon("archive");
      archiveBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          await request("/threads/" + encodeURIComponent(t.id), {
            method: "PATCH",
            body: JSON.stringify({ isArchived: state.folder !== "archive" })
          });
          t.is_archived = state.folder === "archive" ? 0 : 1;
          loadMessages(false);
        } catch (error) {
          notify(error.message, true);
        }
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "hover-action-btn";
      deleteBtn.title = "Delete";
      deleteBtn.innerHTML = svgIcon("delete");
      deleteBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          await request("/threads/" + encodeURIComponent(t.id), {
            method: "PATCH",
            body: JSON.stringify({ isDeleted: true })
          });
          loadMessages(false);
        } catch (error) {
          notify(error.message, true);
        }
      });

      const unreadBtn = document.createElement("button");
      unreadBtn.type = "button";
      unreadBtn.className = "hover-action-btn";
      unreadBtn.title = "Mark as unread";
      unreadBtn.innerHTML = svgIcon("markunread");
      unreadBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          await request("/threads/" + encodeURIComponent(t.id), {
            method: "PATCH",
            body: JSON.stringify({ isRead: false })
          });
          t.is_read = 0;
          loadMessages(false);
        } catch (error) {
          notify(error.message, true);
        }
      });

      const snoozeBtn = document.createElement("button");
      snoozeBtn.type = "button";
      snoozeBtn.className = "hover-action-btn";
      snoozeBtn.title = "Snooze";
      snoozeBtn.innerHTML = svgIcon("snooze");
      snoozeBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        // Snooze functionality - move to archive for now
        try {
          await request("/threads/" + encodeURIComponent(t.id), {
            method: "PATCH",
            body: JSON.stringify({ isArchived: true })
          });
          t.is_archived = 1;
          loadMessages(false);
        } catch (error) {
          notify(error.message, true);
        }
      });

      hoverActions.append(archiveBtn, deleteBtn, unreadBtn, snoozeBtn);

      row.append(checkLabel, starBtn, impBtn, avatar, main, when, hoverActions);
      row.addEventListener("click", () => {
        if (state.selectMode && window.matchMedia("(max-width: 767px)").matches) {
          toggleThreadSelection(t.id);
          return;
        }
        if (wrap.dataset.swipe) {
          closeSwipeWrap(wrap);
          return;
        }
        if (t.isDraft) {
          openCompose({ mode: "draft", draft: t.rawDraft });
        } else {
          openThread(t.id);
        }
      });

      let pressTimer = null;
      const cancelPress = () => clearTimeout(pressTimer);
      row.addEventListener("touchstart", () => {
        if (state.selectMode || !window.matchMedia("(max-width: 767px)").matches) return;
        cancelPress();
        pressTimer = setTimeout(() => enterSelectMode(t.id), 500);
      }, { passive: true });
      row.addEventListener("touchend", cancelPress, { passive: true });
      row.addEventListener("touchmove", cancelPress, { passive: true });
      row.addEventListener("touchcancel", cancelPress, { passive: true });

      if (!t.isDraft && window.matchMedia("(max-width: 767px)").matches) {
        const SWIPE_MAX = 76;
        const swipeBg = document.createElement("div");
        swipeBg.className = "row-swipe-bg";

        const archiveAction = document.createElement("button");
        archiveAction.type = "button";
        archiveAction.className = "swipe-action swipe-left";
        archiveAction.innerHTML = svgIcon("archive") + "<span>Archive</span>";
        archiveAction.addEventListener("click", async (e) => {
          e.stopPropagation();
          try {
            await request("/threads/" + encodeURIComponent(t.id), {
              method: "PATCH",
              body: JSON.stringify({ isArchived: state.folder !== "archive" })
            });
            loadMessages(false);
          } catch (error) {
            notify(error.message, true);
          }
        });

        const deleteAction = document.createElement("button");
        deleteAction.type = "button";
        deleteAction.className = "swipe-action swipe-right";
        deleteAction.innerHTML = svgIcon("trash") + "<span>Delete</span>";
        deleteAction.addEventListener("click", async (e) => {
          e.stopPropagation();
          try {
            await request("/threads/" + encodeURIComponent(t.id), {
              method: "PATCH",
              body: JSON.stringify({ isDeleted: true })
            });
            loadMessages(false);
          } catch (error) {
            notify(error.message, true);
          }
        });

        swipeBg.append(archiveAction, deleteAction);
        wrap.append(swipeBg);

        let swipeStartX = 0;
        let swipeStartY = 0;
        let swipeBase = 0;
        let swipeDragging = false;
        let swipeMoved = false;

        wrap.addEventListener("touchstart", (e) => {
          if (state.selectMode) return;
          const touch = e.touches[0];
          swipeStartX = touch.clientX;
          swipeStartY = touch.clientY;
          swipeBase = wrap.dataset.swipe === "right" ? SWIPE_MAX : wrap.dataset.swipe === "left" ? -SWIPE_MAX : 0;
          swipeDragging = true;
          swipeMoved = false;
        }, { passive: true });

        wrap.addEventListener("touchmove", (e) => {
          if (!swipeDragging) return;
          const touch = e.touches[0];
          const dx = touch.clientX - swipeStartX;
          const dy = touch.clientY - swipeStartY;
          if (!swipeMoved) {
            if (Math.abs(dx) < 10) {
              if (Math.abs(dy) > 12) swipeDragging = false;
              return;
            }
            if (Math.abs(dx) < Math.abs(dy)) {
              swipeDragging = false;
              return;
            }
            swipeMoved = true;
            row.classList.add("swipe-drag");
            wrap.classList.add("swipe-active");
          }
          let off = swipeBase + dx;
          if (off > SWIPE_MAX) off = SWIPE_MAX + (off - SWIPE_MAX) * 0.35;
          else if (off < -SWIPE_MAX) off = -SWIPE_MAX + (off + SWIPE_MAX) * 0.35;
          off = Math.max(-SWIPE_MAX, Math.min(SWIPE_MAX, off));
          row.style.transform = off ? "translateX(" + off + "px)" : "";
          if (off > 24) wrap.dataset.swipe = "right";
          else if (off < -24) wrap.dataset.swipe = "left";
          else delete wrap.dataset.swipe;
        }, { passive: true });

        const endSwipe = () => {
          if (!swipeDragging) return;
          swipeDragging = false;
          row.classList.remove("swipe-drag");
          wrap.classList.remove("swipe-active");
          const match = /translateX\((-?[\d.]+)px\)/.exec(row.style.transform || "");
          const off = match ? parseFloat(match[1]) : 0;
          let target = 0;
          if (off > SWIPE_MAX / 2) target = SWIPE_MAX;
          else if (off < -SWIPE_MAX / 2) target = -SWIPE_MAX;
          row.style.transform = target ? "translateX(" + target + "px)" : "";
          if (target === SWIPE_MAX) wrap.dataset.swipe = "right";
          else if (target === -SWIPE_MAX) wrap.dataset.swipe = "left";
          else delete wrap.dataset.swipe;
          if (target !== 0) {
            $$(".hpsa-row-wrap", host).forEach((other) => {
              if (other !== wrap) closeSwipeWrap(other);
            });
          }
        };
        wrap.addEventListener("touchend", endSwipe, { passive: true });
        wrap.addEventListener("touchcancel", endSwipe, { passive: true });
      }

      wrap.append(row);
      host.append(wrap);
    });

    $("#messageRange").textContent = "1–" + state.threads.length;
  }

  function closeThreadView(reload = false) {
    closeMsgContextMenu();
    $("#threadView").classList.add("hidden");
    $("#listView").classList.remove("hidden");
    document.body.classList.remove("thread-open");
    state.activeThreadId = "";
    state.currentThread = null;
    syncHash();
    if (reload) loadMessages(false, { preserveSelection: true });
  }

  async function openThread(id, options = {}) {
    state.activeThreadId = id;
    syncHash();
    try {
      const data = await request("/threads/" + encodeURIComponent(id) + "?mailboxId=" + encodeURIComponent(state.mailboxId));
      state.currentThread = data;

      const messages = data.messages || [];
      // Message details are returned oldest-to-newest; expand the newest message.
      state.expandedMessageIndexes = new Set(messages.length ? [messages.length - 1] : []);

      renderThread(data);
      $("#listView").classList.add("hidden");
      $("#threadView").classList.remove("hidden");
      document.body.classList.add("thread-open");

      if (!options.silent && !Number(data.thread.is_read)) {
        await request("/threads/" + encodeURIComponent(id), {
          method: "PATCH",
          body: JSON.stringify({ isRead: true })
        });
        data.thread.is_read = 1;
        const row = state.threads.find((t) => t.id === id);
        if (row) row.is_read = 1;
      }
    } catch (error) {
      if (!options.silent) {
        state.activeThreadId = "";
        state.currentThread = null;
        syncHash(true);
      }
      notify(error.message, true);
    }
  }

  async function patchActiveThread(change, closeAfter = true) {
    if (!state.activeThreadId) return;
    try {
      await request("/threads/" + encodeURIComponent(state.activeThreadId), {
        method: "PATCH",
        body: JSON.stringify(change)
      });
      if (closeAfter) {
        closeThreadView(true);
      } else {
        await openThread(state.activeThreadId, { silent: true });
      }
    } catch (error) {
      notify(error.message, true);
    }
  }

  function splitQuotedPlainText(text) {
    const source = String(text || "");
    const match = source.match(/(^|\n)(?:On .+ wrote:\r?\n|---+\s*Original Message\s*---+|>)/);
    if (!match || match.index === undefined) return { main: source, quoted: "" };
    return {
      main: source.slice(0, match.index).trimEnd(),
      quoted: source.slice(match.index).trimStart()
    };
  }

  function appendLinkedPlainText(container, value) {
    const source = String(value || "");
    const pattern = /https?:\/\/[^\s<>()]+|www\.[^\s<>()]+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/gi;
    let cursor = 0;
    for (const match of source.matchAll(pattern)) {
      const start = match.index;
      let matched = match[0];
      const trailing = matched.match(/[),.!?;:]+$/)?.[0] || "";
      matched = matched.slice(0, matched.length - trailing.length);
      if (!matched) continue;
      container.append(document.createTextNode(source.slice(cursor, start)));
      const anchor = document.createElement("a");
      anchor.textContent = matched;
      anchor.href = matched.includes("@") && !/^https?:/i.test(matched)
        ? `mailto:${matched}`
        : (/^www\./i.test(matched) ? `https://${matched}` : matched);
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      container.append(anchor, document.createTextNode(trailing));
      cursor = start + match[0].length;
    }
    container.append(document.createTextNode(source.slice(cursor)));
  }

  function scopedEmailStyleMarkup(parsed) {
    const rules = [];
    const safeDeclarations = declarations => declarations
      .split(";")
      .map(declaration => declaration.trim())
      .filter(declaration => {
        if (!declaration) return false;
        const colon = declaration.indexOf(":");
        if (colon < 1) return false;
        const property = declaration.slice(0, colon).trim();
        const value = declaration.slice(colon + 1).trim();
        if (!/^[-a-z]+$/i.test(property) || !value) return false;
        if (/expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|behavior\s*:|position\s*:\s*fixed|z-index\s*:/i.test(declaration)) return false;
        return true;
      }).join(";");

    const scopeSelector = selectorText => selectorText
      .split(",")
      .map(selector => selector.trim())
      .filter(selector => {
        if (!selector || /(^|[\s>+~])(html|body|:root)(\b|$)/i.test(selector)) return false;
        if (/:visited|:host|::part|::slotted/i.test(selector)) return false;
        return true;
      })
      .map(selector => `.email-html-content ${selector}`)
      .join(",");

    const parseRules = (css, conditions = []) => {
      let index = 0;
      while (index < css.length) {
        while (index < css.length && /[\s;]/.test(css[index])) index++;
        if (index >= css.length) break;

        const open = css.indexOf("{", index);
        if (open < 0) break;
        const prelude = css.slice(index, open).trim();
        let depth = 1;
        let cursor = open + 1;
        let quote = "";
        while (cursor < css.length && depth > 0) {
          const char = css[cursor];
          if (quote) {
            if (char === "\\\\") cursor++;
            else if (char === quote) quote = "";
          } else if (char === "'" || char === '"') quote = char;
          else if (char === "{") depth++;
          else if (char === "}") depth--;
          cursor++;
        }
        if (depth !== 0) break;

        const body = css.slice(open + 1, cursor - 1);
        index = cursor;

        if (/^@(media|supports|container|layer|document)\b/i.test(prelude)) {
          parseRules(body, [...conditions, prelude]);
          continue;
        }
        if (prelude.startsWith("@")) continue;

        const selector = scopeSelector(prelude);
        const declarations = safeDeclarations(body);
        if (!selector || !declarations) continue;
        const rule = `${selector}{${declarations}}`;
        rules.push(conditions.length
          ? conditions.slice().reverse().reduce((nested, condition) => `${condition}{${nested}}`, rule)
          : rule);
      }
    };

    parsed.querySelectorAll("style").forEach(style => {
      const css = String(style.textContent || "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/@import[^;]+;?/gi, "")
        .replace(/expression\s*\([^)]*\)|-moz-binding\s*:[^;}]+|behavior\s*:[^;}]+/gi, "");
      parseRules(css);
    });
    return rules.length ? `<style data-hpsa-email-styles>${rules.join("\\n")}</style>` : "";
  }

  function sanitizeEmailHtml(source, includeHeadStyles = false, collapseQuotes = true) {
    const parsed = new DOMParser().parseFromString(String(source || ""), "text/html");
    const scopedStyles = scopedEmailStyleMarkup(parsed);
    const emailSurface = {};
    [parsed.documentElement, parsed.body].forEach(node => {
      if (!node) return;
      const legacyBg = node.getAttribute("bgcolor");
      if (legacyBg) emailSurface.backgroundColor = legacyBg;
      const inline = node.getAttribute("style") || "";
      if (inline) {
        const probe = parsed.createElement("div");
        probe.setAttribute("style", inline);
        if (probe.style.backgroundColor) emailSurface.backgroundColor = probe.style.backgroundColor;
        if (probe.style.color) emailSurface.color = probe.style.color;
      }
    });
    parsed.querySelectorAll("script,iframe,object,embed,form,base,link,meta[http-equiv],input,button,textarea,select,style").forEach((node) => node.remove());
    parsed.querySelectorAll("*").forEach((element) => {
      for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim();
        if (name.startsWith("on") || name === "srcdoc" || name === "srcset") {
          element.removeAttribute(attribute.name);
        } else if (name === "href" || name === "src" || name === "xlink:href") {
          const normalized = value.startsWith("//") ? `https:${value}`
            : (name === "href" && (/^www\./i.test(value) || /^[\w.-]+\.[A-Za-z]{2,}(?::\d+)?(?:\/|$)/.test(value)) ? `https://${value}` : value);
          const safe = /^(https?:|mailto:|tel:|cid:|data:image\/|#)/i.test(normalized);
          if (!safe) element.removeAttribute(attribute.name);
          else if (normalized !== value) element.setAttribute(attribute.name, normalized);
        } else if (name === "style" && /(expression\s*\(|javascript\s*:|-moz-binding|behavior\s*:|position\s*:\s*fixed|z-index\s*:)/i.test(value)) {
          element.removeAttribute(attribute.name);
        }
      }
      if (element.tagName === "A" && element.hasAttribute("href")) {
        if (element.getAttribute("href")?.startsWith("#")) {
          element.setAttribute("target", "_self");
          element.removeAttribute("rel");
        } else {
          element.setAttribute("target", "_blank");
          element.setAttribute("rel", "noopener noreferrer");
        }
      }
    });
    parsed.querySelectorAll("style").forEach((style) => {
      style.textContent = style.textContent
        .replace(/@import[^;]+;?/gi, "")
        .replace(/expression\s*\([^)]*\)|-moz-binding\s*:[^;}]+|behavior\s*:[^;}]+/gi, "");
    });
    const quotes = Array.from(parsed.body.querySelectorAll("blockquote"))
      .map((quote) => ({ quote, depth: (() => { let depth = 0; let parent = quote.parentElement; while (parent && parent !== parsed.body) { if (parent.tagName === "BLOCKQUOTE") depth++; parent = parent.parentElement; } return depth; })() }))
      .sort((a, b) => b.depth - a.depth);
    if (collapseQuotes) quotes.forEach(({ quote }) => {
      if (!quote.isConnected || quote.parentElement?.tagName === "DETAILS") return;
      const attribution = quote.previousElementSibling;
      const hideAttribution = attribution && (
        attribution.classList.contains("gmail_attr") || attribution.classList.contains("hpsa-quote-attribution") ||
        /On .{1,240} wrote:/i.test(attribution.textContent || "")
      );
      const details = parsed.createElement("details");
      details.setAttribute("data-hpsa-trimmed-quote", "true");
      const summary = parsed.createElement("summary");
      summary.textContent = "…";
      summary.setAttribute("aria-label", "Show quoted text");
      (hideAttribution ? attribution : quote).replaceWith(details);
      details.append(summary);
      if (hideAttribution) details.append(attribution);
      details.append(quote);
    });
    const walker = parsed.createTreeWalker(parsed.body, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.nodeValue?.trim() || node.parentElement?.closest("a,style,script,pre,code,textarea")) continue;
      if (/https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/i.test(node.nodeValue)) textNodes.push(node);
    }
    textNodes.forEach((node) => {
      const replacement = parsed.createElement("span");
      appendLinkedPlainText(replacement, node.nodeValue || "");
      node.replaceWith(...Array.from(replacement.childNodes));
    });
    const surfaceStyles = [];
    if (emailSurface.backgroundColor) surfaceStyles.push("background-color:" + emailSurface.backgroundColor);
    if (emailSurface.color) surfaceStyles.push("color:" + emailSurface.color);
    const surface = surfaceStyles.length
      ? '<div data-hpsa-email-body-surface style="' + surfaceStyles.join(";") + '">' + parsed.body.innerHTML + '</div>'
      : parsed.body.innerHTML;
    return scopedStyles + surface;
  }

  function plainTextAsEmailHtml(value) {
    const lines = String(value || "").split(/\r?\n/);
    const linked = document.createElement("div");
    const quoteStack = [linked];
    let depth = 0;
    let pendingDepth = 0;
    const setDepth = (target) => {
      while (depth > target) { quoteStack.pop(); depth--; }
      while (depth < target) {
        const quote = document.createElement("blockquote");
        quote.className = "gmail_quote";
        quote.style.cssText = "margin:8px 0;padding-left:9px;border-left:1px solid #9aa0a6";
        quoteStack[depth].append(quote);
        quoteStack.push(quote);
        depth++;
      }
    };
    const appendLine = (line) => {
      const wrapper = document.createElement("div");
      if (!line) wrapper.append(document.createElement("br"));
      else appendLinkedPlainText(wrapper, line);
      quoteStack[depth].append(wrapper);
    };
    lines.forEach((sourceLine) => {
      const prefix = sourceLine.match(/^\s*((?:>\s*)+)/);
      const markerDepth = prefix ? (prefix[1].match(/>/g) || []).length : 0;
      const line = prefix ? sourceLine.slice(prefix[0].length) : sourceLine;
      if (/^On .{1,240} wrote:\s*$/i.test(line.trim())) {
        const attributionDepth = markerDepth || pendingDepth || depth;
        setDepth(attributionDepth);
        const attribution = document.createElement("div");
        attribution.className = "gmail_attr";
        appendLinkedPlainText(attribution, line);
        quoteStack[depth].append(attribution);
        pendingDepth = attributionDepth + 1;
        return;
      }
      const targetDepth = markerDepth || pendingDepth || (!sourceLine.trim() ? depth : 0);
      setDepth(targetDepth);
      if (markerDepth) pendingDepth = 0;
      appendLine(line);
    });
    setDepth(0);
    return `<div style="white-space:pre-wrap">${linked.innerHTML}</div>`;
  }

  function composePlainText(root) {
    const blockTags = new Set(["DIV", "P", "LI", "TR"]);
    const read = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      if (node.tagName === "BR") return "\n";
      const value = Array.from(node.childNodes).map(read).join("");
      if (node.tagName === "BLOCKQUOTE") {
        return value.split("\n").map((line) => `> ${line}`).join("\n");
      }
      return blockTags.has(node.tagName) && value && !value.endsWith("\n") ? value + "\n" : value;
    };
    return read(root).replace(/\n{3,}/g, "\n\n").trimEnd();
  }

  function expandTrimmedQuotes(root) {
    root.querySelectorAll("details[data-hpsa-trimmed-quote]").forEach((details) => {
      const content = document.createDocumentFragment();
      Array.from(details.childNodes)
        .filter((node) => !(node.nodeType === Node.ELEMENT_NODE && node.tagName === "SUMMARY"))
        .forEach((node) => content.append(node));
      details.replaceWith(content);
    });
  }

  function findQuoteParts(quotes) {
    const parts = [];
    const seen = new Set();
    const addPart = (el) => {
      if (el && !seen.has(el)) {
        seen.add(el);
        parts.push(el);
      }
    };
    quotes.forEach((quote) => {
      const skipped = [];
      let prev = quote.previousSibling;
      while (prev) {
        if (prev.nodeType === Node.TEXT_NODE) {
          const text = (prev.nodeValue || "").trim();
          if (!text) {
            prev = prev.previousSibling;
            continue;
          }
          if (/^On .{1,240} wrote:$/is.test(text)) {
            const attrDiv = quote.ownerDocument.createElement("div");
            attrDiv.className = "hpsa-quote-attribution";
            attrDiv.textContent = text;
            prev.replaceWith(attrDiv);
            addPart(attrDiv);
            skipped.reverse().forEach(addPart);
          }
          break;
        }
        if (prev.nodeType === Node.ELEMENT_NODE) {
          const isEmptySpacer = prev.tagName === "BR" || (!prev.textContent?.trim() && !prev.querySelector("img,table,blockquote"));
          if (isEmptySpacer) {
            skipped.push(prev);
            prev = prev.previousSibling;
            continue;
          }
          const text = (prev.textContent || "").trim();
          const isAttribution =
            prev.classList.contains("gmail_attr") ||
            prev.classList.contains("hpsa-quote-attribution") ||
            /^On .{1,240} wrote:$/is.test(text);
          if (isAttribution) {
            addPart(prev);
            skipped.reverse().forEach(addPart);
          }
          break;
        }
        break;
      }
      addPart(quote);
    });
    return parts;
  }

  function wrapComposerQuotedContent(root) {
    const selector = '.gmail_quote_container,.hpsa-quote-container,.gmail_quote,.yahoo_quoted,.protonmail_quote,blockquote';
    const quotes = Array.from(root.querySelectorAll(selector))
      .filter((quote) => !quote.parentElement?.closest(selector));
    if (!quotes.length) return;
    const parts = findQuoteParts(quotes);
    const details = root.ownerDocument.createElement('details');
    details.setAttribute('data-hpsa-trimmed-quote', 'true');
    const summary = root.ownerDocument.createElement('summary');
    summary.setAttribute('aria-label', 'Show quoted text');
    summary.textContent = 'Show quoted text';
    parts[0].before(details);
    details.append(summary, ...parts);
    details.addEventListener('toggle', () => {
      summary.textContent = details.open ? 'Hide quoted text' : 'Show quoted text';
    });
  }

  function createEmailHtmlContainer(html, extraClass = "") {
    const container = document.createElement("div");
    container.className = ("email-html-content " + extraClass).trim();
    container.innerHTML = `<div class="email-html-scale">${sanitizeEmailHtml(html, false, false)}</div>`;
    attachGmailQuoteToggles(container);
    return container;
  }

  function sanitizedQuotedEmailMarkup(html) {
    return `<div class="email-html-content email-quoted-content"><div class="email-html-scale">${sanitizeEmailHtml(html, false, false)}</div></div>`;
  }

  function fitEmailHtmlToWidth(container) {
    if (!container || container.dataset.hpsaScaleBound === "true") return;
    const content = container.querySelector(":scope > .email-html-scale");
    if (!content) return;
    container.dataset.hpsaScaleBound = "true";
    // zoom scales layout (unlike transform), so the email's own height flows
    // into the tile and late content changes can't be clipped by a stale
    // snapshot height. Fall back to transform+manual height where unsupported.
    const useZoom = "zoom" in document.documentElement.style;

    let frame = 0;
    const fit = () => {
      frame = 0;
      const available = Math.max(0, container.clientWidth - 16);
      if (!available) return;

      content.style.zoom = "";
      content.style.transform = "none";
      content.style.width = "100%";
      content.style.transformOrigin = "";
      if (!useZoom) container.style.height = "auto";

      const contentRect = content.getBoundingClientRect();
      let left = 0;
      let right = Math.max(content.scrollWidth, contentRect.width);
      content.querySelectorAll("*").forEach((element) => {
        const rect = element.getBoundingClientRect();
        left = Math.min(left, rect.left - contentRect.left);
        right = Math.max(right, rect.right - contentRect.left);
      });

      const naturalWidth = Math.max(available, right - left);
      const scale = Math.min(1, available / naturalWidth);
      if (scale < 0.999) {
        content.style.width = naturalWidth + "px";
        if (useZoom) {
          content.style.zoom = String(scale);
        } else {
          content.style.transform = "scale(" + scale + ")";
          content.style.transformOrigin = "top left";
          container.style.height = Math.ceil(content.scrollHeight * scale) + "px";
        }
      } else {
        content.style.width = "100%";
        content.style.zoom = "";
        content.style.transform = "none";
        content.style.transformOrigin = "";
        if (!useZoom) container.style.height = "auto";
      }

      wrapSignatureBlocks(container);
      fitSignatureBlocks(container);
    };
    const schedule = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };

    schedule();
    container.querySelectorAll("img,video").forEach((media) => {
      media.addEventListener("load", schedule);
      media.addEventListener("loadedmetadata", schedule);
    });
    if (typeof ResizeObserver !== "undefined") {
      // Content height changes (quote toggles, late images) must re-fit so the
      // fallback path can refresh its snapshot height; with zoom it is a no-op.
      const observer = new ResizeObserver(schedule);
      observer.observe(content);
      if (container.parentElement) observer.observe(container.parentElement);
    }
    window.addEventListener("resize", schedule, { passive: true });
  }

  // Signature blocks have a fixed 520px design width; zoom them down as a
  // unit so the logo, divider and text all shrink proportionally on narrow
  // screens instead of the cells compressing independently.
  // Wrap clean signature tables with our fit-zoom divs for display.
  // Signatures in D1 are now clean (no wrapper divs) to avoid Gmail width issues.
  function wrapSignatureBlocks(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    rootEl.querySelectorAll('[data-hpsa-signature="true"]').forEach((sig) => {
      if (sig.querySelector('[data-hpsa-sig-outer]')) return; // Already wrapped
      const content = sig.innerHTML;
      sig.innerHTML = `<div data-hpsa-sig-outer style="width:100%"><div data-hpsa-sig style="width:max-content">${content}</div></div>`;
    });
  }

  function fitSignatureBlocks(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    rootEl.querySelectorAll("[data-hpsa-sig-outer]").forEach((outer) => {
      const inner = outer.firstElementChild;
      if (!inner) return;
      inner.style.zoom = "";
      inner.style.transform = "none";
      const naturalWidth = inner.offsetWidth;
      const naturalHeight = inner.offsetHeight;
      if (!naturalWidth) return;
      const available = outer.clientWidth;
      const scale = available ? Math.min(1, available / naturalWidth) : 1;
      if (scale >= 0.999) {
        outer.style.height = "";
        outer.style.overflow = "";
        return;
      }
      if ("zoom" in document.documentElement.style) {
        inner.style.zoom = String(scale);
      } else {
        inner.style.transform = "scale(" + scale + ")";
        inner.style.transformOrigin = "top left";
        outer.style.height = Math.ceil(naturalHeight * scale) + "px";
        outer.style.overflow = "hidden";
      }
    });
  }

  /* LP News-style email colour transformation with exact inline-style restoration. */
  const emailOriginalStyles = new WeakMap();

  function emailColorToRgba(value) {
    const match = String(value || "").match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/ ]\s*([\d.]+)%?)?\s*\)/i);
    if (!match) return null;
    const alpha = match[4] === undefined ? 1 : Number(match[4]) / (String(value).includes("%") ? 100 : 1);
    return { r:Math.max(0,Math.min(255,Number(match[1]))), g:Math.max(0,Math.min(255,Number(match[2]))), b:Math.max(0,Math.min(255,Number(match[3]))), a:Math.max(0,Math.min(1,alpha)) };
  }

  function emailRgbToHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r,g,b), min = Math.min(r,g,b), delta = max-min;
    let h=0, s=0, l=(max+min)/2;
    if (delta) {
      s=delta/(1-Math.abs(2*l-1));
      switch(max) { case r: h=((g-b)/delta)%6; break; case g: h=(b-r)/delta+2; break; default: h=(r-g)/delta+4; }
      h*=60; if(h<0) h+=360;
    }
    return {h,s,l};
  }

  function emailHslToRgb({h,s,l}) {
    const c=(1-Math.abs(2*l-1))*s, x=c*(1-Math.abs((h/60)%2-1)), m=l-c/2;
    let rgb;
    if(h<60) rgb=[c,x,0]; else if(h<120) rgb=[x,c,0]; else if(h<180) rgb=[0,c,x];
    else if(h<240) rgb=[0,x,c]; else if(h<300) rgb=[x,0,c]; else rgb=[c,0,x];
    return rgb.map(value=>Math.round((value+m)*255));
  }

  function emailDarkColor(value, kind) {
    const rgba = emailColorToRgba(value);
    if (!rgba || rgba.a === 0) return null;
    const hsl = emailRgbToHsl(rgba);
    let lightness = hsl.l;
    if (kind === "background") {
      if (lightness > 0.55) lightness = 0.11 + (1 - lightness) * 0.22;
      else if (lightness > 0.28) lightness = 0.13 + (lightness - 0.28) * 0.18;
    } else if (kind === "text") {
      if (lightness < 0.55) lightness = 0.88 - lightness * 0.12;
    } else {
      if (lightness > 0.55) lightness = 0.34;
      else if (lightness > 0.22) lightness = 0.30;
      else if (lightness < 0.20) lightness = 0.74;
    }
    const [r, g, b] = emailHslToRgb({
      ...hsl,
      l: Math.max(0, Math.min(1, lightness))
    });
    return `rgba(${r}, ${g}, ${b}, ${rgba.a})`;
  }

  function emailImageIsSmall(image) {
    // clientHeight is the layout size and ignores ancestor transforms, so a
    // large logo shrunk by fitEmailHtmlToWidth's scale() is not misclassified.
    const height = image.clientHeight || image.getBoundingClientRect().height || image.height || image.naturalHeight || 0;
    return height > 0 && height <= 60;
  }

  function emailGreyPaletteIsEligible(colours) {
    // Strict greyscale only: every visible pixel must be neutral. Single-hue
    // brand icons (blue Facebook etc.) must stay coloured in dark mode.
    if (!colours.length) return false;
    for (const colour of colours) {
      const chroma = Math.max(colour.r, colour.g, colour.b) - Math.min(colour.r, colour.g, colour.b);
      if (chroma > 24) return false;
    }
    return true;
  }

  const EMAIL_GREY_INVERT_FILTER = "invert(1) hue-rotate(180deg)";
  const emailOriginalMediaFilters = new WeakMap();

  function emailRestoreGreyInvert(element) {
    const original = emailOriginalMediaFilters.get(element);
    if (original !== undefined) {
      if (original) element.style.filter = original;
      else element.style.removeProperty("filter");
      emailOriginalMediaFilters.delete(element);
    }
    delete element.dataset.hpsaGreyInvert;
  }

  function emailMarkGreyInvert(element) {
    if (!emailOriginalMediaFilters.has(element)) {
      emailOriginalMediaFilters.set(element, element.style.filter || "");
    }
    element.style.filter = EMAIL_GREY_INVERT_FILTER;
    element.dataset.hpsaGreyInvert = "done";
  }

  function emailInvertSmallRaster(image, viaProxy) {
    const source = image.currentSrc || image.getAttribute("src") || image.getAttribute("data-src") || "";
    const isSvg = /\.svg(?:[?#]|$)/i.test(source) || source.startsWith("data:image/svg");
    // SVGs without intrinsic dimensions report naturalWidth 0; the rendered
    // size gate above still applies, so don't require natural size for them.
    if (!emailImageIsSmall(image) || !image.complete || (!image.naturalWidth && !isSvg)) return;
    if (image.dataset.hpsaGreyInvert === "done") return;
    if (!source) return;
    try {
      const probe = new Image();
      probe.crossOrigin = "anonymous";
      probe.onload = () => {
        try {
          const canvas = image.ownerDocument.createElement("canvas");
          const naturalWidth = probe.naturalWidth || 300;
          const naturalHeight = probe.naturalHeight || 150;
          const scale = Math.min(1, 128 / naturalWidth, 128 / naturalHeight);
          canvas.width = Math.max(1, Math.round(naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(naturalHeight * scale));
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context) return;
          context.drawImage(probe, 0, 0, canvas.width, canvas.height);
          const frame = context.getImageData(0, 0, canvas.width, canvas.height);
          const data = frame.data;
          const paletteColours = [];
          for (let p = 0; p < data.length; p += 4) {
            if (data[p + 3] < 24) continue;
            paletteColours.push({ r: data[p], g: data[p + 1], b: data[p + 2] });
          }
          if (!emailGreyPaletteIsEligible(paletteColours)) return;
          emailMarkGreyInvert(image);
        } catch (_) {
          // Unreadable probe images remain unchanged.
        }
      };
      probe.onerror = () => {
        // Hosts without CORS headers fail the direct probe; retry once through
        // the worker's image proxy, which re-serves the bytes with ACAO:*.
        if (viaProxy || source.startsWith("data:")) return;
        try {
          emailInvertSmallRaster(image, true);
        } catch (_) { /* give up */ }
      };
      if (viaProxy) {
        probe.src = "/api/img-proxy?u=" + encodeURIComponent(source);
      } else {
        probe.src = source;
      }
    } catch (_) {
      // Cross-origin or unreadable images remain unchanged.
    }
  }

  function emailSvgPaletteIsEligible(svg) {
    const view = svg.ownerDocument.defaultView;
    if (!view) return false;
    const colours = [];
    [svg, ...svg.querySelectorAll("*")].forEach(node => {
      const computed = view.getComputedStyle(node);
      ["fill", "stroke"].forEach(property => {
        const value = computed.getPropertyValue(property);
        if (!value || value === "none" || /^url\(/i.test(value)) return;
        const rgba = emailColorToRgba(value);
        if (rgba && rgba.a > 0) colours.push(rgba);
      });
    });
    return emailGreyPaletteIsEligible(colours);
  }

  function emailInvertSmallInlineSvg(svg, enabled) {
    if (!enabled) {
      emailRestoreGreyInvert(svg);
      return;
    }
    if (svg.dataset.hpsaGreyInvert === "done") return;
    const height = svg.clientHeight || svg.getBoundingClientRect().height;
    if (!(height > 0 && height <= 60)) return;
    if (!emailSvgPaletteIsEligible(svg)) return;
    emailMarkGreyInvert(svg);
  }

  function emailProcessImageForInvert(image) {
    if (image.dataset.hpsaGreyInvert === "done") return;
    const source = (image.getAttribute("src") || image.getAttribute("data-src") || "").toLowerCase();
    if (!(/\.png(?:[?#]|$)/i.test(source) || source.startsWith("data:image/png") ||
          /\.svg(?:[?#]|$)/i.test(source) || source.startsWith("data:image/svg+xml"))) return;
    if (image.complete) emailInvertSmallRaster(image);
    else image.addEventListener("load", () => emailInvertSmallRaster(image), { once: true });
  }

  function emailDarkGradient(value) {
    return String(value || "").replace(/rgba?\\(\\s*[\\d.]+[,\\s]+[\\d.]+[,\\s]+[\\d.]+(?:\\s*[,/]\\s*[\\d.]+%?)?\\s*\\)/gi, colour => {
      return emailDarkColor(colour, "background") || colour;
    });
  }

  function setEmailDarkMode(rootEl, enabled) {
    if (!rootEl) return;
    const view = rootEl.ownerDocument.defaultView;
    rootEl.dataset.theme = enabled ? "dark" : "light";
    const elements = [rootEl, ...rootEl.querySelectorAll("*")];

    elements.forEach(element => {
      if (element.matches("img,svg,video,audio,canvas,iframe,picture,source")) return;
      if (!enabled) {
        if (!emailOriginalStyles.has(element)) return;
        const original = emailOriginalStyles.get(element);
        if (original === null) element.removeAttribute("style");
        else element.setAttribute("style", original);
        emailOriginalStyles.delete(element);
        return;
      }
      if (emailOriginalStyles.has(element)) return;
      emailOriginalStyles.set(element, element.hasAttribute("style") ? element.getAttribute("style") : null);
      const computed = view.getComputedStyle(element);
      // Transform the colour layer even when an image or gradient is also present.
      const background = emailDarkColor(computed.backgroundColor, "background");
      if (background) element.style.setProperty("background-color", background, "important");
      if (computed.backgroundImage && computed.backgroundImage !== "none" &&
          /gradient\(/i.test(computed.backgroundImage)) {
        const gradient = emailDarkGradient(computed.backgroundImage);
        if (gradient !== computed.backgroundImage) {
          element.style.setProperty("background-image", gradient, "important");
        }
      }
      const color = emailDarkColor(computed.color, "text");
      if (color) element.style.setProperty("color", color, "important");
      const isQuoteRail = element.matches("blockquote") && !!element.closest("#hpsa-email-root");
      ["top", "right", "bottom", "left"].forEach(side => {
        if (isQuoteRail && side === "left") return;
        if (computed.getPropertyValue("border-" + side + "-style") === "none") return;
        const border = emailDarkColor(computed.getPropertyValue("border-" + side + "-color"), "border");
        if (border) element.style.setProperty("border-" + side + "-color", border, "important");
      });
    });

    const images = [...rootEl.querySelectorAll("img")];
    const inlineSvgs = [...rootEl.querySelectorAll("svg")];
    if (enabled) {
      inlineSvgs.forEach(svg => emailInvertSmallInlineSvg(svg, true));
      images.forEach(emailProcessImageForInvert);
    } else {
      inlineSvgs.forEach(svg => emailInvertSmallInlineSvg(svg, false));
      images.forEach(image => emailRestoreGreyInvert(image));
    }
  }

  function applyGmailDarkMode(rootEl) {
    setEmailDarkMode(rootEl,true);
  }

  function attachGmailQuoteToggles(rootEl) {
    const doc = rootEl.ownerDocument;
    const quoteDetails = Array.from(rootEl.querySelectorAll('details[data-hpsa-trimmed-quote]'));
    const depth = (el) => {
      let count = 0, parent = el.parentElement;
      while (parent && parent !== rootEl) { if (parent.matches('details[data-hpsa-trimmed-quote]')) count++; parent = parent.parentElement; }
      return count;
    };
    quoteDetails.sort((a, b) => depth(b) - depth(a)).forEach((details) => {
      if (!details.isConnected) return;
      const contents = Array.from(details.childNodes)
        .filter((child) => !(child.nodeType === Node.ELEMENT_NODE && child.tagName === 'SUMMARY'));
      details.replaceWith(...contents);
    });

    const quoteSelector = '.gmail_quote_container,.hpsa-quote-container,.gmail_quote,.yahoo_quoted,.protonmail_quote,blockquote';
    const quotes = Array.from(rootEl.querySelectorAll(quoteSelector))
      .filter((quote) => !quote.parentElement?.closest(quoteSelector));
    if (quotes.length && !rootEl.dataset.hpsaToggleBound) {
      rootEl.dataset.hpsaToggleBound = 'true';
      const parts = findQuoteParts(quotes);
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'hpsa-quote-toggle';
      button.textContent = '…';
      button.setAttribute('aria-label', 'Show quoted text');
      button.setAttribute('aria-expanded', 'false');
      parts.forEach((part) => { part.hidden = true; });
      button.addEventListener('click', () => {
        const expanding = parts.some((part) => part.hidden);
        parts.forEach((part) => { part.hidden = !expanding; });
        button.setAttribute('aria-expanded', String(expanding));
        button.setAttribute('aria-label', expanding ? 'Hide quoted text' : 'Show quoted text');
        button.title = expanding ? 'Hide quoted text' : 'Show quoted text';
        if (expanding && rootEl.dataset.theme === 'dark') {
          parts.forEach((part) => {
            part.querySelectorAll('img').forEach(emailProcessImageForInvert);
            part.querySelectorAll('svg').forEach((svg) => emailInvertSmallInlineSvg(svg, true));
          });
        }
      });
      parts[0].before(button);
    }

  }

  function renderThread(data) {
    const thread = data.thread || {};
    const messages = data.messages || [];

    // Top toolbar actions
    const toolbar = $("#threadToolbarActions");
    toolbar.replaceChildren();
    const isSpam = thread.folder_key === "spam";
    const isTrashed = !!Number(thread.is_trashed);
    const isArchived = !!Number(thread.is_archived);
    const isImportant = !!Number(thread.is_important);
    const isStarred = !!Number(thread.is_starred);

    const toolbarItems = [
      {
        label: isImportant ? "Remove important" : "Mark important",
        icon: "important",
        active: isImportant,
        fn: () => patchActiveThread({ isImportant: !isImportant }, false)
      },
      {
        label: isArchived ? "Move to inbox" : "Archive",
        icon: isArchived ? "inbox" : "archive",
        fn: () => patchActiveThread({ isArchived: !isArchived, ...(isArchived ? { folderKey: "inbox" } : {}) }, true)
      },
      {
        label: "Mark unread",
        icon: "unread",
        fn: () => patchActiveThread({ isRead: false }, true)
      },
      {
        label: isSpam ? "Not spam" : "Report spam",
        icon: isSpam ? "inbox" : "spam",
        fn: () => patchActiveThread({ folderKey: isSpam ? "inbox" : "spam" }, true)
      },
      {
        label: isTrashed ? "Restore from trash" : "Delete",
        icon: isTrashed ? "inbox" : "trash",
        fn: () => patchActiveThread({ isTrashed: !isTrashed }, true)
      }
    ];

    toolbarItems.forEach((item, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "icon-btn" + (item.active ? " accent-active" : "") +
        ([1, 4].includes(index) ? " thread-primary-action" : " thread-secondary-action");
      btn.title = item.label;
      btn.setAttribute("aria-label", item.label);
      btn.innerHTML = svgIcon(item.icon);
      btn.addEventListener("click", item.fn);
      toolbar.append(btn);
    });

    const mobileMore = document.createElement("details");
    mobileMore.className = "thread-mobile-more";
    const moreSummary = document.createElement("summary");
    moreSummary.className = "icon-btn";
    moreSummary.setAttribute("aria-label", "More thread actions");
    moreSummary.title = "More actions";
    moreSummary.innerHTML = svgIcon("more");
    const moreMenu = document.createElement("div");
    moreMenu.className = "thread-mobile-menu";
    toolbarItems.forEach((item, index) => {
      if ([1, 4].includes(index)) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "thread-mobile-menu-item";
      button.innerHTML = svgIcon(item.icon) + `<span>${esc(item.label)}</span>`;
      button.addEventListener("click", () => {
        mobileMore.open = false;
        item.fn();
      });
      moreMenu.append(button);
    });
    mobileMore.append(moreSummary, moreMenu);
    toolbar.append(mobileMore);

    const expandAllBtn = $("#threadExpandAllBtn");
    if (messages.length > 1) {
      expandAllBtn.classList.remove("hidden");
      const allExpanded = state.expandedMessageIndexes.size === messages.length;
      expandAllBtn.textContent = allExpanded ? "Collapse all" : "Expand all (" + messages.length + ")";
      expandAllBtn.onclick = () => {
        if (state.expandedMessageIndexes.size === messages.length) {
          state.expandedMessageIndexes = new Set([messages.length - 1]);
        } else {
          state.expandedMessageIndexes = new Set(messages.map((_, idx) => idx));
        }
        renderThread(data);
      };
    } else {
      expandAllBtn.classList.add("hidden");
    }
    if (messages.length > 1) {
      const expandItem = document.createElement("button");
      expandItem.type = "button";
      expandItem.className = "thread-mobile-menu-item thread-expand-menu-item";
      expandItem.innerHTML = svgIcon("expand") + `<span>${esc(expandAllBtn.textContent)}</span>`;
      expandItem.addEventListener("click", () => {
        mobileMore.open = false;
        expandAllBtn.click();
      });
      moreMenu.append(expandItem);
    }

    const host = $("#threadContent");
    host.replaceChildren();
    closeMsgContextMenu();

    // Thread subject header + star + labels
    const headerRow = document.createElement("div");
    headerRow.className = "thread-header-row";
    const subjectWrap = document.createElement("div");
    subjectWrap.style.minWidth = "0";
    const subjectEl = document.createElement("h2");
    subjectEl.className = "thread-subject";
    subjectEl.textContent = thread.subject || "(no subject)";
    subjectWrap.append(subjectEl);

    const labels = document.createElement("div");
    labels.className = "thread-labels";
    const box = state.mailboxes.find((b) => b.id === thread.mailbox_id);
    if (box) {
      const boxTag = document.createElement("span");
      boxTag.className = "pill-tag accent";
      boxTag.textContent = box.email;
      labels.append(boxTag);
    }
    const folderTag = document.createElement("span");
    folderTag.className = "pill-tag";
    folderTag.textContent = isTrashed ? "Trash" : isArchived ? "Archived" : (thread.folder_key || "inbox").toUpperCase();
    labels.append(folderTag);
    if (messages.length > 1) {
      const countTag = document.createElement("span");
      countTag.className = "pill-tag";
      countTag.textContent = messages.length + " messages";
      labels.append(countTag);
    }
    subjectWrap.append(labels);

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.className = "star-btn" + (isStarred ? " active" : "");
    starBtn.title = isStarred ? "Unstar thread" : "Star thread";
    starBtn.innerHTML = svgIcon("star");
    starBtn.addEventListener("click", () => patchActiveThread({ isStarred: !isStarred }, false));

    headerRow.append(subjectWrap, starBtn);
    host.append(headerRow);

    // Stacked Gmail-style message cards
    const stack = document.createElement("div");
    stack.className = "thread-messages";

    messages.forEach((msg, index) => {
      const expanded = state.expandedMessageIndexes.has(index);
      const card = document.createElement("article");
      card.className = "msg-card" + (expanded ? "" : " collapsed");

      const senderLabel = msg.from_name || msg.from_email || "Unknown sender";
      const toList = parseJson(msg.to_json, []);
      const ccList = parseJson(msg.cc_json, []);
      const bccList = parseJson(msg.bcc_json, []);
      const msgHeaders = parseJson(msg.headers_json, {});
      const plainParts = splitQuotedPlainText(msg.body_text || "");
      const snippetPreview = (() => {
        let text = (msg.body_text || "").replace(/\s+/g, " ").trim();
        // Remove quoted content for cleaner preview
        const quoteIndex = text.indexOf(">");
        if (quoteIndex > 0) text = text.substring(0, quoteIndex);
        return text.slice(0, 120) || "Click to expand message";
      })();

      const msgHeader = document.createElement("div");
      msgHeader.className = "msg-header";
      msgHeader.innerHTML = `
        <div class="msg-avatar">${esc(initials(senderLabel))}</div>
        <div class="msg-meta">
          <div class="msg-meta-top">
            <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
              <span class="msg-sender-name">${esc(senderLabel)}</span>
              ${expanded && msg.from_email ? `<span class="msg-sender-email">&lt;${esc(msg.from_email)}&gt;</span>` : ""}
            </div>
            <span class="msg-head-right"><span class="msg-time">${esc(formatDate(msg.sent_at || msg.received_at))}</span><span class="msg-head-actions"></span></span>
          </div>
          <div class="msg-meta-sub">
            ${expanded ? esc("to " + (toList.join(", ") || "you")) : esc(snippetPreview)}
          </div>
        </div>
      `;
      const msgAvatarEl = msgHeader.querySelector(".msg-avatar");
      if (msgAvatarEl) attachGravatarAvatar(msgAvatarEl, msg.from_email, 76);
      msgHeader.addEventListener("click", () => {
        if (state.expandedMessageIndexes.has(index)) state.expandedMessageIndexes.delete(index);
        else state.expandedMessageIndexes.add(index);
        renderThread(data);
      });

      // Per-message action buttons (Gmail-style), pinned top-right after the date
      const replyBtn = document.createElement("button");
      replyBtn.type = "button";
      replyBtn.className = "msg-action-btn";
      replyBtn.title = "Reply";
      replyBtn.innerHTML = svgIcon("reply");
      replyBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openCompose({ mode: "reply", message: msg, thread });
      });
      
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "msg-action-btn";
      moreBtn.title = "More";
      moreBtn.innerHTML = svgIcon("more");
      moreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeMsgContextMenu();
        // Show context menu with more options
        const menu = document.createElement("div");
        menu.className = "msg-context-menu";
        const options = [
          { label: "Forward", icon: "forward", action: () => openCompose({ mode: "forward", message: msg, thread }) },
          { label: "Mark as unread", icon: "unread", action: () => patchMessageRead(msg.id, false) },
          { label: "Star", icon: "star", action: () => patchMessageStar(msg.id, !msg.is_starred) }
        ];
        options.forEach(opt => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "msg-context-item";
          btn.innerHTML = `${svgIcon(opt.icon)}<span>${opt.label}</span>`;
          btn.addEventListener("click", () => {
            closeMsgContextMenu();
            opt.action();
          });
          menu.append(btn);
        });
        document.body.append(menu);
        const rect = moreBtn.getBoundingClientRect();
        menu.style.top = rect.bottom + "px";
        menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + "px";

        const onOutside = (ev) => {
          if (!menu.contains(ev.target)) closeMsgContextMenu();
        };
        const onScroll = () => closeMsgContextMenu();
        const onKey = (ev) => {
          if (ev.key === "Escape") closeMsgContextMenu();
        };
        document.addEventListener("pointerdown", onOutside, true);
        window.addEventListener("scroll", onScroll, true);
        document.addEventListener("keydown", onKey, true);
        activeMsgMenuCleanup = () => {
          menu.remove();
          document.removeEventListener("pointerdown", onOutside, true);
          window.removeEventListener("scroll", onScroll, true);
          document.removeEventListener("keydown", onKey, true);
        };
      });
      
      msgHeader.querySelector(".msg-head-actions").append(replyBtn, moreBtn);
      card.append(msgHeader);

      if (expanded) {
        const bodyWrap = document.createElement("div");
        bodyWrap.className = "msg-body-wrap";

        // Collapsible details toggle
        const detailsToggle = document.createElement("button");
        detailsToggle.type = "button";
        detailsToggle.className = "btn-ghost";
        detailsToggle.style.cssText = "padding:2px 8px;font-size:12px;margin-bottom:8px";
        detailsToggle.textContent = "Details ▾";
        const detailsBox = document.createElement("div");
        detailsBox.className = "msg-details-box hidden";
        detailsBox.innerHTML = `
          <div><strong>From:</strong> ${esc(senderLabel)} &lt;${esc(msg.from_email || "")}&gt;</div>
          <div><strong>To:</strong> ${esc(toList.join(", ") || "—")}</div>
          ${ccList.length ? `<div><strong>Cc:</strong> ${esc(ccList.join(", "))}</div>` : ""}
          ${bccList.length ? `<div><strong>Bcc:</strong> ${esc(bccList.join(", "))}</div>` : ""}
          <div><strong>Date:</strong> ${esc(formatFullDate(msg.sent_at || msg.received_at))}</div>
          ${msgHeaders?.spamFilter ? `<div><strong>Spam check:</strong> ${esc(msgHeaders.spamFilter.decision)} (score ${esc(msgHeaders.spamFilter.score)})</div>` : ""}
        `;
        detailsToggle.addEventListener("click", () => detailsBox.classList.toggle("hidden"));
        bodyWrap.append(detailsToggle, detailsBox);

        if (msg.body_html) {
          const emailContent = createEmailHtmlContainer(msg.body_html);
          bodyWrap.append(emailContent);
          fitEmailHtmlToWidth(emailContent);
        } else {
          const plainEl = document.createElement("div");
          plainEl.className = "msg-plain";
          appendLinkedPlainText(plainEl, plainParts.main || "(empty message)");
          bodyWrap.append(plainEl);

          if (plainParts.quoted) {
            const qToggle = document.createElement("button");
            qToggle.type = "button";
            qToggle.className = "quote-toggle";
            qToggle.textContent = "…";
            qToggle.setAttribute("aria-label", "Show quoted text");
            qToggle.title = "Show quoted text";
            const qBlock = document.createElement("div");
            qBlock.className = "quoted-block hidden";
            appendLinkedPlainText(qBlock, plainParts.quoted);
            qToggle.addEventListener("click", () => {
              const hidden = qBlock.classList.toggle("hidden");
              qToggle.textContent = "…";
              qToggle.setAttribute("aria-label", hidden ? "Show quoted text" : "Hide quoted text");
              qToggle.title = hidden ? "Show quoted text" : "Hide quoted text";
            });
            bodyWrap.append(qToggle, qBlock);
          }
        }

        const files = parseJson(msg.attachment_json, []);
        if (Array.isArray(files) && files.length) {
          const attWrap = document.createElement("div");
          attWrap.className = "msg-attachments";
          files.forEach((file) => {
            const link = document.createElement("a");
            link.href = "#";
            link.className = "attachment-chip";
            link.innerHTML = `${svgIcon("paperclip")}<span>${esc(file.name || "Attachment")}</span><small>${esc(formatBytes(file.size))}</small>${svgIcon("download")}`;
            link.addEventListener("click", (e) => downloadAttachment(e, file));
            attWrap.append(link);
          });
          bodyWrap.append(attWrap);
        }

        // "To" line below message content (Gmail-style)
        const toLine = document.createElement("div");
        toLine.className = "msg-to-line";
        toLine.textContent = "to " + (toList.join(", ") || "you");
        bodyWrap.append(toLine);

        card.append(bodyWrap);
      }

      stack.append(card);
    });

    host.append(stack);

    // Dark-mode colour transforms need computed styles, which only resolve
    // once the email DOM is connected — running them while detached leaves
    // stylesheet-driven colours (and the processed-element bookkeeping)
    // permanently untransformed.
    if (effectiveTheme === "dark") {
      host.querySelectorAll(".email-html-content").forEach((root) => {
        setEmailDarkMode(root, true);
      });
    }

    // Sticky bottom action bar (Gmail-style)
    if (messages.length) {
      const latest = messages[messages.length - 1];
      const bottomBar = document.createElement("div");
      bottomBar.className = "thread-bottom-bar";
      
      // Reply button
      const replyBtn = document.createElement("button");
      replyBtn.type = "button";
      replyBtn.className = "btn-primary";
      replyBtn.innerHTML = `${svgIcon("reply")}<span>Reply</span>`;
      replyBtn.addEventListener("click", () => openCompose({ mode: "reply", message: latest, thread }));
      bottomBar.append(replyBtn);
      
      // Forward button
      const forwardBtn = document.createElement("button");
      forwardBtn.type = "button";
      forwardBtn.className = "btn-outline";
      forwardBtn.innerHTML = `${svgIcon("forward")}<span>Forward</span>`;
      forwardBtn.addEventListener("click", () => openCompose({ mode: "forward", message: latest, thread }));
      bottomBar.append(forwardBtn);
      
      host.append(bottomBar);
    }
  }

  function openCompose({ mode = "new", message = null, thread = null, draft = null } = {}) {
    const dock = $("#hpsaCompose");
    const form = $("#composeForm");
    form.reset();
    $("#composeError").textContent = "";
    $("#composeEditor").innerHTML = "";
    $("#composeCcRow").classList.add("hidden");
    $("#composeBccRow").classList.add("hidden");

    state.compose = {
      draftId: "",
      threadId: "",
      attachments: [],
      mode
    };

    const ownEmails = new Set(state.mailboxes.map((m) => m.email.toLowerCase()));
    const defaultBoxId =
      thread?.mailbox_id ||
      draft?.mailbox_id ||
      state.preferredSendMailboxId ||
      state.mailboxId ||
      state.mailboxes.find((b) => Number(b.is_primary))?.id ||
      state.mailboxes[0]?.id ||
      "";
    if (defaultBoxId) $("#composeFrom").value = defaultBoxId;

    if (mode === "draft" && draft) {
      $("#composeTitle").textContent = "Edit draft";
      state.compose.draftId = draft.id || "";
      state.compose.threadId = draft.thread_id || "";
      const to = parseJson(draft.to_json, []);
      const cc = parseJson(draft.cc_json, []);
      const bcc = parseJson(draft.bcc_json, []);
      $("#composeTo").value = to.join(", ");
      $("#composeCc").value = cc.join(", ");
      $("#composeBcc").value = bcc.join(", ");
      if (cc.length || bcc.length) {
        $("#composeCcRow").classList.remove("hidden");
        $("#composeBccRow").classList.remove("hidden");
      }
      $("#composeSubject").value = draft.subject || "";
      if (draft.body_html) {
        const editor = $("#composeEditor");
        editor.innerHTML = sanitizeEmailHtml(draft.body_html, false, false);
        expandTrimmedQuotes(editor);
        wrapComposerQuotedContent(editor);
      }
      else $("#composeEditor").innerText = draft.body_text || "";

      const attRows = parseJson(draft.attachments_json, []);
      state.compose.attachments = Array.isArray(attRows)
        ? attRows.filter((a) => a && a.id).map((a) => ({ id: a.id, name: a.name || a.id, size: a.size || 0 }))
        : [];
    } else if ((mode === "reply" || mode === "replyAll") && message && thread) {
      $("#composeTitle").textContent = mode === "replyAll" ? "Reply all" : "Reply";
      state.compose.threadId = thread.id || "";

      const fromAddr = (m) => (m && m.from_email ? m.from_email.toLowerCase() : "");
      if (fromAddr(message) && ownEmails.has(fromAddr(message))) {
        const msgs = Array.isArray(state.currentThread?.messages) ? state.currentThread.messages : [];
        const idx = msgs.findIndex((m) => m === message || (message.id && m.id === message.id));
        const prior = (idx >= 0 ? msgs.slice(0, idx) : msgs).slice().reverse();
        const target = prior.find((m) => fromAddr(m) && !ownEmails.has(fromAddr(m)));
        if (target) message = target;
      }

      const origTo = parseJson(message.to_json, []);
      const origCc = parseJson(message.cc_json, []);
      const headers = parseJson(message.headers_json, {});
      const replyTo = extractReplyTo(headers, parseJson(message.reply_to_json, []));
      if (mode === "replyAll") {
        const replyTargets = replyTo.length ? replyTo : [message.from_email];
        const toAddresses = new Map();
        [...replyTargets, ...origTo].filter((e) => e && !ownEmails.has(e.toLowerCase()))
          .forEach((address) => { if (!toAddresses.has(address.toLowerCase())) toAddresses.set(address.toLowerCase(), address); });
        if (!toAddresses.size && message.from_email) toAddresses.set(message.from_email.toLowerCase(), message.from_email);
        const toSet = new Set(toAddresses.values());
        const toKeys = new Set([...toAddresses.keys()]);
        const ccSet = new Set(origCc.filter((e) => e && !ownEmails.has(e.toLowerCase()) && !toKeys.has(e.toLowerCase())));
        $("#composeTo").value = [...toSet].join(", ");
        if (ccSet.size) {
          $("#composeCc").value = [...ccSet].join(", ");
          $("#composeCcRow").classList.remove("hidden");
        }
      } else {
        $("#composeTo").value = (replyTo.length ? replyTo : [message.from_email]).filter(Boolean).join(", ");
      }

      const rawSubj = thread.subject || "";
      $("#composeSubject").value = /^re:/i.test(rawSubj) ? rawSubj : "Re: " + rawSubj;
      const fromName = (message.from_name || "").trim();
      const fromEmail = message.from_email
        ? `${fromName ? ", " : ""}&lt;<a href="mailto:${esc(message.from_email)}">${esc(message.from_email)}</a>&gt;`
        : "";
      const quoted = `<div><br></div><details data-hpsa-trimmed-quote="true"><summary aria-label="Show quoted text">Show quoted text</summary><div class="gmail_quote gmail_quote_container hpsa-quote-container"><div dir="ltr" class="gmail_attr hpsa-quote-attribution" data-role="quote-attribution">On ${esc(formatFullDate(message.sent_at || message.received_at))} ${esc(fromName)}${fromEmail} wrote:<br></div><blockquote class="gmail_quote hpsa-quoted-message" style="margin:4px 0 0 0;padding-left:9px;border-left:1px solid #9aa0a6;color:#a4a49b">${sanitizedQuotedEmailMarkup(message.body_html || plainTextAsEmailHtml(message.body_text || ""))}</blockquote></div></details>`;
      $("#composeEditor").innerHTML = quoted;
    } else if (mode === "forward" && message && thread) {
      $("#composeTitle").textContent = "Forward";
      const rawSubj = thread.subject || "";
      $("#composeSubject").value = /^fwd:/i.test(rawSubj) ? rawSubj : "Fwd: " + rawSubj;
      const fwdHeader = `<div><br></div><details data-hpsa-trimmed-quote="true"><summary aria-label="Show forwarded message">…</summary><div style="padding-top:8px;border-top:1px solid #333;color:#a4a49b;font-size:13px">---------- Forwarded message ---------<br>From: ${esc(message.from_name || "")} &lt;${esc(message.from_email || "")}&gt;<br>Date: ${esc(formatFullDate(message.sent_at || message.received_at))}<br>Subject: ${esc(rawSubj)}</div><div style="margin-top:10px">${sanitizedQuotedEmailMarkup(message.body_html || plainTextAsEmailHtml(message.body_text || ""))}</div></details>`;
      $("#composeEditor").innerHTML = fwdHeader;
    } else {
      $("#composeTitle").textContent = "New message";
    }

    $("#composeEditor").querySelectorAll(".email-html-content").forEach((root) => {
      wrapComposerQuotedContent(root);
    });
    $("#composeEditor").querySelectorAll(".email-html-content").forEach((root) => {
      fitEmailHtmlToWidth(root);
      setEmailDarkMode(root, effectiveTheme === "dark");
    });

    // Fetch and insert signature for the selected mailbox (skip auto-insert on existing drafts unless alias changes)
    const mailboxId = $("#composeFrom").value || state.preferredSendMailboxId || state.mailboxes[0]?.id;
    if (mailboxId && mode !== "draft") {
      applyComposeSignature(mailboxId);
    }

    renderComposeAttachments();
    dock.classList.add("open");
    document.body.classList.add("compose-open");
    if (mode === "new" || mode === "forward") $("#composeTo").focus();
    else $("#composeEditor").focus();
  }

  const signatureCache = new Map();
  let signatureRequestSeq = 0;

  function findOwnComposeSignature(editor) {
    const quoteSelector = '[data-hpsa-trimmed-quote], .gmail_quote_container, .hpsa-quote-container, .yahoo_quoted, .protonmail_quote, blockquote';
    const candidates = editor.querySelectorAll('[data-hpsa-signature="true"]');
    for (const el of candidates) {
      if (!el.closest(quoteSelector)) {
        return el.closest('[data-hpsa-sig-wrap="true"]') || el;
      }
    }
    return null;
  }

  async function applyComposeSignature(mailboxId, { forceInsert = false } = {}) {
    const editor = $("#composeEditor");
    const dock = $("#hpsaCompose");
    if (!editor || !mailboxId) return;

    const seq = ++signatureRequestSeq;
    let html = "";
    try {
      if (signatureCache.has(mailboxId)) {
        html = signatureCache.get(mailboxId) || "";
      } else {
        const sig = await request("/signature?mailboxId=" + encodeURIComponent(mailboxId));
        html = (sig && sig.html) ? sig.html : "";
        signatureCache.set(mailboxId, html);
      }
    } catch {
      return;
    }

    if (seq !== signatureRequestSeq || !dock?.classList.contains("open")) return;
    if ($("#composeFrom")?.value && $("#composeFrom").value !== mailboxId) return;

    let activeSigEl = null;
    const existingSig = findOwnComposeSignature(editor);
    if (existingSig) {
      if (!html) {
        existingSig.remove();
        return;
      }
      const holder = document.createElement("div");
      holder.innerHTML = html;
      const replacement = holder.firstElementChild;
      if (replacement) {
        existingSig.replaceWith(replacement);
        activeSigEl = replacement;
      }
    } else {
      if (!html) return;
      if (state.compose.mode === "draft" && !forceInsert) return;

      const quoteEl = editor.querySelector('[data-hpsa-trimmed-quote]') ||
        editor.querySelector('.gmail_quote_container') ||
        editor.querySelector('.hpsa-quote-container') ||
        editor.querySelector('.yahoo_quoted') ||
        editor.querySelector('.protonmail_quote') ||
        editor.querySelector('blockquote.gmail_quote') ||
        editor.querySelector('blockquote');

      const holder = document.createElement("div");
      holder.innerHTML = `<div><br></div>${html}<div><br></div>`;
      activeSigEl = holder.querySelector('[data-hpsa-signature="true"]');

      if (quoteEl) {
        while (holder.firstChild) {
          quoteEl.parentNode.insertBefore(holder.firstChild, quoteEl);
        }
      } else if (!editor.textContent.trim() && !editor.querySelector("img, table")) {
        editor.replaceChildren();
        while (holder.firstChild) editor.append(holder.firstChild);
      } else {
        while (holder.firstChild) editor.append(holder.firstChild);
      }
    }

    if (activeSigEl && effectiveTheme === "dark") {
      setEmailDarkMode(activeSigEl, true);
    }
  }

  function closeCompose() {
    const dock = $("#hpsaCompose");
    closeMsgContextMenu();
    dock.classList.remove("open", "expanded");
    document.body.classList.remove("compose-open");
  }

  function renderComposeAttachments() {
    const wrap = $("#composeAttachments");
    const items = state.compose.attachments;
    wrap.classList.toggle("hidden", !items.length);
    wrap.replaceChildren();
    items.forEach((att) => {
      const chip = document.createElement("span");
      chip.className = "compose-att-chip";
      chip.innerHTML = `${svgIcon("paperclip")}<span>${esc(att.name)}</span><small style="color:var(--text-secondary)">${esc(formatBytes(att.size))}</small>`;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "icon-btn";
      rm.style.cssText = "width:20px;height:20px";
      rm.setAttribute("aria-label", "Remove attachment");
      rm.innerHTML = svgIcon("close");
      rm.addEventListener("click", async () => {
        try {
          if (!state.compose.draftId) {
            await request("/attachments/" + encodeURIComponent(att.id), { method: "DELETE" }).catch(() => {});
          }
          state.compose.attachments = state.compose.attachments.filter((item) => item.id !== att.id);
          renderComposeAttachments();
        } catch (error) {
          notify(error.message, true);
        }
      });
      chip.append(rm);
      wrap.append(chip);
    });
  }

  async function handleAttachmentSelect(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;

    const currentBytes = state.compose.attachments.reduce((sum, a) => sum + Number(a.size || 0), 0);
    let runningBytes = currentBytes;

    for (const file of files) {
      if (state.compose.attachments.length >= 20) {
        notify("Maximum of 20 attachments per message.", true);
        break;
      }
      if (file.size > MAX_ATTACHMENT_SIZE) {
        notify(`${file.name} exceeds the 5 MB per-file limit.`, true);
        continue;
      }
      if (runningBytes + file.size > MAX_TOTAL_ATTACHMENTS) {
        notify("Combined attachments exceed the 20 MB limit.", true);
        break;
      }
      try {
        const formData = new FormData();
        formData.append("file", file);
        const uploaded = await request("/attachments", { method: "POST", body: formData });
        state.compose.attachments.push(uploaded);
        runningBytes += Number(uploaded.size || file.size);
        renderComposeAttachments();
      } catch (error) {
        notify(error.message, true);
      }
    }
  }

  function getComposePayload() {
    const editor = $("#composeEditor");
    // The live editor carries render-only mutations (dark-mode !important
    // styles, fit zoom). Restore originals, clone while clean, then re-apply
    // so recipients never receive our display styles.
    const darkRoots = [...editor.querySelectorAll(".email-html-content, [data-hpsa-signature='true']")];
    const wasDark = effectiveTheme === "dark" && darkRoots.length > 0;
    if (wasDark) darkRoots.forEach((root) => setEmailDarkMode(root, false));
    const fullBody = editor.cloneNode(true);
    if (wasDark) darkRoots.forEach((root) => setEmailDarkMode(root, true));
    fullBody.querySelectorAll(".email-html-content").forEach((el) => el.style.removeProperty("height"));
    fullBody.querySelectorAll(".email-html-scale").forEach((el) => {
      ["zoom", "transform", "transformOrigin", "width"].forEach((p) => el.style.removeProperty(p));
    });
    fullBody.querySelectorAll("[data-hpsa-sig]").forEach((el) => {
      ["zoom", "transform", "transformOrigin"].forEach((p) => el.style.removeProperty(p));
    });
    fullBody.querySelectorAll("[data-hpsa-sig-outer]").forEach((el) => {
      ["height", "overflow"].forEach((p) => el.style.removeProperty(p));
    });
    fullBody.querySelectorAll("[data-hpsa-scale-bound]").forEach((el) => el.removeAttribute("data-hpsa-scale-bound"));
    expandTrimmedQuotes(fullBody);
    const bodyText = composePlainText(fullBody);
    const bodyHtml = fullBody.innerHTML.trim();
    return {
      mailboxId: $("#composeFrom").value || state.preferredSendMailboxId || state.mailboxes[0]?.id,
      to: splitAddresses($("#composeTo").value),
      cc: splitAddresses($("#composeCc").value),
      bcc: splitAddresses($("#composeBcc").value),
      subject: $("#composeSubject").value.trim(),
      bodyText,
      bodyHtml,
      ...(state.compose.threadId ? { threadId: state.compose.threadId } : {}),
      ...(state.compose.draftId ? { id: state.compose.draftId } : {})
    };
  }

  async function saveDraft(silent = false) {
    const base = getComposePayload();
    try {
      const result = await request("/drafts", {
        method: "POST",
        body: JSON.stringify({
          ...base,
          attachments: state.compose.attachments.map((a) => a.id)
        })
      });
      state.compose.draftId = result.id;
      if (!silent) notify("Draft saved.");
      if (state.folder === "drafts") await loadMessages();
    } catch (error) {
      $("#composeError").textContent = error.message;
    }
  }

  async function discardCompose() {
    const draftId = state.compose.draftId;
    const tempAttachments = state.compose.attachments;
    try {
      if (draftId) {
        await request("/drafts/" + encodeURIComponent(draftId), { method: "DELETE" });
      } else {
        await Promise.all(
          tempAttachments.map((a) => request("/attachments/" + encodeURIComponent(a.id), { method: "DELETE" }).catch(() => {}))
        );
      }
      closeCompose();
      notify("Draft discarded.");
      if (state.folder === "drafts") await loadMessages();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function handleSend(e) {
    e.preventDefault();

    // Let the browser paint the closed compose window before preparing the
    // potentially large quoted HTML body.
    closeCompose();
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const reopenWithError = (message) => {
      $("#hpsaCompose").classList.add("open");
      document.body.classList.add("compose-open");
      $("#composeError").textContent = message;
    };

    try {
      const payload = getComposePayload();
      if (!payload.to.length) {
        reopenWithError("Add at least one recipient.");
        return;
      }
      if (!payload.subject && !payload.bodyText) {
        reopenWithError("Add a subject or message body.");
        return;
      }

      const allRecipients = [...payload.to, ...payload.cc, ...payload.bcc];
      const emailValidation = validateEmailAddresses(allRecipients);
      if (!emailValidation.valid) {
        reopenWithError(`Invalid email address(es): ${emailValidation.invalid.join(", ")}`);
        return;
      }

      const pendingAttachments = state.compose.attachments.slice();
      if (pendingAttachments.length > 0) {
        const totalSize = pendingAttachments.reduce((sum, attachment) => sum + (attachment.size || 0), 0);
        if (totalSize > MAX_TOTAL_ATTACHMENTS) {
          reopenWithError("Total attachment size exceeds 20MB limit.");
          return;
        }
      }

      const pendingThreadId = state.compose.threadId || "";
      const pendingDraftId = state.compose.draftId || "";
      const sendBody = {
        mailboxId: payload.mailboxId,
        to: payload.to,
        cc: payload.cc,
        bcc: payload.bcc,
        subject: payload.subject,
        bodyText: payload.bodyText || "(see HTML body)",
        bodyHtml: payload.bodyHtml,
        ...(payload.threadId ? { threadId: payload.threadId } : {}),
        ...(pendingDraftId ? { draftId: pendingDraftId } : {}),
        ...(pendingAttachments.length ? { attachmentIds: pendingAttachments.map((attachment) => attachment.id) } : {})
      };

      notify("Sending…");
      request("/send", { method: "POST", body: JSON.stringify(sendBody) })
        .then(async () => {
          notify("Message sent.");
          if (state.activeThreadId && pendingThreadId === state.activeThreadId) {
            await openThread(state.activeThreadId, { silent: true });
          }
          if (state.folder === "sent" || state.folder === "drafts") {
            await loadMessages();
          }
        })
        .catch((error) => {
          notify("Send failed: " + error.message, true);
          restoreComposeAfterFailedSend(sendBody, pendingAttachments, pendingThreadId, pendingDraftId);
        });
    } catch (error) {
      const message = error && error.message ? error.message : "Unable to prepare message.";
      reopenWithError(message);
      notify(message, true);
    }
  }

  function restoreComposeAfterFailedSend(sendBody, attachments, threadId, draftId) {
    openCompose({ mode: "new" });
    if (sendBody.mailboxId) $("#composeFrom").value = sendBody.mailboxId;
    $("#composeTo").value = (sendBody.to || []).join(", ");
    $("#composeCc").value = (sendBody.cc || []).join(", ");
    $("#composeBcc").value = (sendBody.bcc || []).join(", ");
    if ((sendBody.cc || []).length || (sendBody.bcc || []).length) {
      $("#composeCcRow").classList.remove("hidden");
      $("#composeBccRow").classList.remove("hidden");
    }
    $("#composeSubject").value = sendBody.subject || "";
    const editor = $("#composeEditor");
    editor.innerHTML = sanitizeEmailHtml(sendBody.bodyHtml || "", false, false);
    expandTrimmedQuotes(editor);
    wrapComposerQuotedContent(editor);
    editor.querySelectorAll(".email-html-content").forEach((root) => {
      fitEmailHtmlToWidth(root);
      setEmailDarkMode(root, effectiveTheme === "dark");
    });
    state.compose.threadId = threadId;
    state.compose.draftId = draftId;
    state.compose.attachments = attachments;
    renderComposeAttachments();
    const btn = $("#composeSendBtn");
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Send";
    }
    const mobileSend = $("#composeMobileSendBtn");
    if (mobileSend) mobileSend.disabled = false;
  }

  async function downloadAttachment(event, file) {
    event.preventDefault();
    try {
      const response = await fetch(API + "/attachments/" + encodeURIComponent(file.id), {
        headers: { Authorization: "Bearer " + state.token }
      });
      if (!response.ok) throw new Error("Attachment could not be downloaded.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name || "attachment";
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function boot() {
    buildDialogs();
    if (!state.token) {
      $("#hpsaAuth").classList.add("open");
      return;
    }
    try {
      await initialise();
    } catch (error) {
      localStorage.removeItem(TOKEN_KEY);
      state.token = "";
      $("#hpsaAuth").classList.add("open");
      $("#hpsaLoginError").textContent = error.message;
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
