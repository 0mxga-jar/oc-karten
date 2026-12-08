/* Service Worker: App-Hülle offline. Die mitgelieferten Decks (decks/*.zip, decks/index.json) lädt die App beim Start
   aus dem Netz und speichert sie in IndexedDB; offline arbeitet sie mit dem gespeicherten Stand. */
var VERSION = "oc-karten-v10";
var HUELLE = ["./", "index.html", "style.css", "logic.js", "app.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(HUELLE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // App-Hülle: Netz zuerst (damit Updates ankommen), sonst Cache
  e.respondWith(fetch(e.request).then(function (r) {
    if (r.ok) { var kopie = r.clone(); caches.open(VERSION).then(function (c) { c.put(e.request, kopie); }); }
    return r;
  }).catch(function () {
    return caches.match(e.request, { ignoreSearch: true }).then(function (m) { return m || caches.match("index.html"); });
  }));
});
