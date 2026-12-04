// Notifications du téléphone : prévenir quand un fichier arrive, même si Tubbish est fermé
const notifier = el("notifier");

const notificationsPossibles = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function versOctets(base64url) {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

async function abonnementActuel() {
  const reg = await navigator.serviceWorker.ready;
  return { reg, abonnement: await reg.pushManager.getSubscription() };
}

// Enregistre l'abonnement de cet appareil auprès du serveur
async function enregistrerAbonnement(abonnement) {
  const infos = abonnement.toJSON();
  await serveur("/push/subscribe", "POST", {
    device_id: appareils.moi,
    endpoint: infos.endpoint,
    p256dh: infos.keys.p256dh,
    auth: infos.keys.auth,
  });
}

async function majBoutonNotifications() {
  if (!notificationsPossibles() || !appareils.actif || Notification.permission === "denied") {
    notifier.hidden = true;
    return;
  }
  let actif = false;
  try { actif = Notification.permission === "granted" && !!(await abonnementActuel()).abonnement; } catch { /* non disponible */ }
  notifier.textContent = actif ? "Notifications activées sur cet appareil (désactiver)" : "Activer les notifications sur cet appareil";
  notifier.dataset.actif = actif ? "1" : "";
  notifier.hidden = false;
}

async function activerNotifications() {
  if ((await Notification.requestPermission()) !== "granted") {
    afficher("Les notifications ne sont pas autorisées. Tu peux les autoriser dans les réglages du navigateur.");
    return;
  }
  const { reg, abonnement } = await abonnementActuel();
  const { key } = await serveur("/push/key");
  const nouveau = abonnement || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: versOctets(key) });
  await enregistrerAbonnement(nouveau);
  afficher("Notifications activées. Tu seras prévenu quand un fichier arrive.");
}

async function desactiverNotifications() {
  const { abonnement } = await abonnementActuel();
  if (!abonnement) return;
  const endpoint = abonnement.endpoint;
  await abonnement.unsubscribe();
  await serveur("/push/unsubscribe", "POST", { endpoint }).catch(() => {});
  afficher("Notifications désactivées sur cet appareil.");
}

notifier.addEventListener("click", async () => {
  notifier.disabled = true;
  try {
    if (notifier.dataset.actif) await desactiverNotifications();
    else await activerNotifications();
  } catch (erreur) {
    afficher(erreur.message?.includes("pas encore prêtes")
      ? erreur.message
      : "Impossible d'activer les notifications sur cet appareil.");
  }
  notifier.disabled = false;
  await majBoutonNotifications();
});

// Au chargement : on affiche le bouton, et on remet l'abonnement à jour s'il est déjà actif
async function initialiserNotifications() {
  await majBoutonNotifications();
  if (notifier.dataset.actif) {
    try { await enregistrerAbonnement((await abonnementActuel()).abonnement); } catch { /* sans importance */ }
  }
}
