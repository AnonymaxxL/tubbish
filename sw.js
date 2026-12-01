// Réseau d'abord : les mises à jour arrivent tout de suite.
// La copie en cache ne sert que si la connexion est coupée.
const CACHE = "tubbish-v1";
const FILES = ["./", "index.html", "style.css", "app.js", "config.js", "commun.js", "connexion.html", "connexion.js", "depot.html", "depot.js", "partage.html", "partage.js", "manifest.webmanifest", "icon-192.png", "favicon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith("tubbish-") && key !== CACHE).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

// Seules les pages du site sont concernées, jamais les comptes ni les fichiers envoyés
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;

  event.respondWith(
    fetch(request, { cache: "no-cache" })
      .then((response) => {
        // Les adresses avec paramètres (liens, codes) ne sont pas gardées
        if (response.ok && !url.search) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      })
      .catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error())
  );
});
