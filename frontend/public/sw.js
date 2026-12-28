// The salesman's pages without internet (scope /sr). Pages: the network first, the kept page when there is none. Build files never
// change under their name, so the kept one is used. Answers of the API are not kept here: src/lib/outbox.ts does that per user.
const KEEP = "sr-v3";
const PAGES = ["/sr", "/sr/shops", "/sr/shops/visit", "/sr/shops/order", "/sr/collect", "/sr/orders", "/sr/day-end", "/sr/me", "/sr/new-order", "/sr/history", "/sr/deliver", "/sr/closing", "/sr/verify"];

async function keepPage(cache, path, res) {
  const html = await res.clone().text();
  const files = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) ?? [])];
  const have = await Promise.all(files.map((f) => cache.match(f)));
  await Promise.all(files.filter((_, i) => !have[i]).map((f) => cache.add(f)));
  await cache.put(path, res); // last: a page is kept only together with its files
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(KEEP).then((c) => Promise.all(PAGES.map((p) => fetch(p).then((r) => (r.ok ? keepPage(c, p, r) : undefined)).catch(() => undefined)))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== KEEP).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate" && url.pathname.startsWith("/sr")) {
    e.respondWith((async () => {
      const cache = await caches.open(KEEP);
      try {
        const res = await fetch(e.request);
        if (res.ok) e.waitUntil(keepPage(cache, url.pathname, res.clone()).catch(() => undefined));
        if (res.status < 500) return res;
        return (await cache.match(url.pathname)) ?? res;
      } catch (x) {
        const old = (await cache.match(url.pathname)) ?? (await cache.match("/sr"));
        if (old) return old;
        throw x;
      }
    })());
  } else if (url.pathname.startsWith("/_next/static/")) {
    // shortcut: files of old builds stay until the name of KEEP changes; clean them when the phone's storage matters
    e.respondWith(caches.open(KEEP).then(async (c) => (await c.match(e.request)) ?? fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
  }
});
