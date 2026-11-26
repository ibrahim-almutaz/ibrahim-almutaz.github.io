// عامل الخدمة — يتولّد وقت البناء. الصفحات وملفات JSON: الشبكة أولاً. الخطوط والصور فقط: الكاش أولاً.
const VERSION = "{{ build_id }}";
const CACHE = "blog-" + VERSION;
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("blog-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin !== location.origin || u.pathname.includes("/admin/")) return;
  if (/\.pdf$/i.test(u.pathname)) return; // ملفات PDF ما تُخزَّن
  const asset = /\.(woff2?|png|jpe?g|webp|gif|svg|ico)$/i.test(u.pathname);
  if (asset) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(r).then((hit) => hit || fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); return res; }))));
    return;
  }
  const page = r.mode === "navigate" || /\.json$/i.test(u.pathname);
  if (!page) return; // CSS وJS: من المتصفح نفسه (أرقام الإصدار ?v= تكفي)
  // no-cache: يتحقق من الخادم كل مرة، فيظهر أي تعديل جديد فوراً بدل انتظار كاش المتصفح
  e.respondWith(fetch(r, { cache: "no-cache" }).then((res) => {
    if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(r, cp)); }
    return res;
  }).catch(() => caches.match(r).then((hit) => hit || caches.match("{{ base }}/404.html"))));
});
