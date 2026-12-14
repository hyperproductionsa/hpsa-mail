const SHELL_CACHE = "hpsa-shell-v1";
const API_CACHE = "hpsa-api-v1";
const SHELL_ASSETS = ["/", "/index.html", "/app.js", "/styles.css", "/logo.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== API_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function ttlFor(pathname) {
  if (pathname === "/api/me" || pathname === "/api/mailboxes" || pathname === "/api/folders") {
    return 300000;
  }
  if (pathname.startsWith("/api/threads/")) {
    return 300000;
  }
  return 60000;
}

async function apiCacheFirst(request) {
  const cache = await caches.open(API_CACHE);
  const hit = await cache.match(request);
  const now = Date.now();
  if (hit) {
    const cachedAt = Number(hit.headers.get("x-hpsa-cached-at") || 0);
    if (now - cachedAt < ttlFor(new URL(request.url).pathname)) {
      return hit;
    }
  }
  try {
    const res = await fetch(request);
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set("x-hpsa-cached-at", String(now));
      const body = await res.clone().blob();
      await cache.put(request, new Response(body, {
        status: res.status,
        statusText: res.statusText,
        headers
      }));
    }
    return res;
  } catch (error) {
    if (hit) return hit;
    throw error;
  }
}

async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch (error) {
    const hit = await cache.match(request);
    if (hit) return hit;
    if (request.mode === "navigate") {
      return cache.match("/index.html");
    }
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/api/")) {
    if (url.pathname.includes("/sync") || url.pathname.startsWith("/api/attachments/")) return;
    event.respondWith(apiCacheFirst(request));
    return;
  }

  event.respondWith(networkFirst(request));
});
