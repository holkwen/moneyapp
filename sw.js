// Keeps a copy of the app's files so it works offline. It never sees your entries.
// Change VERSION whenever any file changes, or phones will keep the old one.
const VERSION = "money-29";
const FILES = [
  "./", "app.css", "app.js", "core.js", "i18n.js", "invest.js", "recur.js", "store.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png",
  "locales/cs.json", "locales/da.json", "locales/de.json", "locales/el.json", "locales/es.json", "locales/fi.json", "locales/fr.json", "locales/hu.json",
  "locales/it.json", "locales/nl.json", "locales/no.json", "locales/pl.json", "locales/pt.json", "locales/ro.json", "locales/sv.json", "locales/tr.json", "locales/uk.json",
];

self.addEventListener("install", e => {
  self.skipWaiting(); // safe: an open page has already loaded all its files; it offers a reload
  e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))));
});
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("money-") && k !== VERSION).map(k => caches.delete(k))))));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === "navigate" ? "./" : e.request;
  e.respondWith(caches.open(VERSION).then(c => c.match(key)).then(hit => hit ?? fetch(e.request)));
});
