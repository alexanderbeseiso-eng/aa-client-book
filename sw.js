// Caches the app shell so the card and QR open instantly, even offline.
const V = "aa-v71";
const SHELL = ["./", "index.html", "styles.css", "app.js", "config.js", "manifest.webmanifest",
  "vendor/qrcode.min.js", "vendor/supabase.js", "img/me.jpg", "alexander-beseiso.vcf", "img/logo-cream.png", "img/logo-green.png",
  "icons/icon-192.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting() });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))); self.clients.claim() });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return; // Supabase calls always go to the network
  // network first so updates land, cache as fallback
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => { const copy = r.clone(); caches.open(V).then(c => c.put(e.request, copy)); return r }).catch(() => caches.match(e.request).then(m => m || caches.match("index.html"))));
});

// Push notifications: new requests, follow-ups due, stock that hasn't moved.
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {} } catch { d = { title: "A&A Client Book", body: e.data ? e.data.text() : "" } }
  e.waitUntil(self.registration.showNotification(d.title || "A&A Client Book", {
    body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: d.url || "./" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => x.url.startsWith(self.registration.scope));
    if (c) { c.focus(); return c.navigate ? c.navigate(url).catch(() => {}) : null }
    return self.clients.openWindow(url);
  }));
});
