// Réseau d'abord : les mises à jour arrivent tout de suite.
// La copie en cache ne sert que si la connexion est coupée.
importScripts("memoire.js");

const CACHE = "tubbish-v11";
const FILES = ["./", "index.html", "style.css", "app.js", "config.js", "commun.js", "connexion.html", "connexion.js", "confirme.html", "confirme.js", "depot.html", "depot.js", "camera.js", "appareils.js", "apercu.js", "memoire.js", "partage.html", "partage.js", "manifest.webmanifest", "icon-192.png", "favicon.png"];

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
  if (url.origin !== location.origin) return;

  // Menu « Partager » du téléphone : on garde les fichiers reçus, puis on ouvre le dépôt
  if (request.method === "POST" && url.pathname.endsWith("/recevoir-fichier")) {
    event.respondWith((async () => {
      try {
        const fichiers = (await request.formData()).getAll("fichier").filter((f) => f instanceof File && f.size);
        const deja = (await memoire.lire("partages")) || [];
        await memoire.ecrire("partages", [...deja, ...fichiers]);
      } catch { /* le dépôt l'indiquera si rien n'est arrivé */ }
      return Response.redirect(new URL("depot.html?recu=1", self.registration.scope).href, 303);
    })());
    return;
  }
  if (request.method !== "GET") return;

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

// Envois en arrière-plan : le navigateur continue l'envoi même si la page est fermée,
// puis on prévient le serveur que le fichier est arrivé.
async function valider(id) {
  const session = await memoire.lire("session");
  if (!session) return false;
  try {
    const reponse = await fetch(`${session.api}/files/${id}/complete`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}` },
    });
    return reponse.ok;
  } catch {
    return false;
  }
}

self.addEventListener("backgroundfetchsuccess", (event) => {
  event.waitUntil((async () => {
    const valide = await valider(event.registration.id);
    await event.updateUI({ title: valide ? "Envoi terminé" : "Envoi terminé : ouvre Tubbish pour finir" }).catch(() => {});
  })());
});

self.addEventListener("backgroundfetchfail", (event) => {
  event.waitUntil(event.updateUI({ title: "L'envoi a échoué" }).catch(() => {}));
});

self.addEventListener("backgroundfetchclick", (event) => {
  event.waitUntil(clients.openWindow("depot.html"));
});
