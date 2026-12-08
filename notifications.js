// Notifications du téléphone : prévenir quand un fichier arrive, même si Tubbish est fermé.
// La demande d'autorisation arrive sous forme de notification, pas de bouton dans la page.
const CLE_REFUS = "tubbish-notifications-plus-tard";
const DELAI_REFUS = 7 * 86400000; // on ne redemande pas avant une semaine

const notificationsPossibles = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function versOctets(base64url) {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

// Abonne cet appareil (si besoin) et le fait connaître au serveur. Suppose l'autorisation accordée.
async function abonnerAppareil(codeLangue = langue) {
  const reg = await navigator.serviceWorker.ready;
  let abonnement = await reg.pushManager.getSubscription();
  if (!abonnement) {
    const { key } = await serveur("/push/key");
    abonnement = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: versOctets(key) });
  }
  const infos = abonnement.toJSON();
  await serveur("/push/subscribe", "POST", {
    device_id: appareils.moi,
    lang: codeLangue,
    endpoint: infos.endpoint,
    p256dh: infos.keys.p256dh,
    auth: infos.keys.auth,
  });
}

// Appelé quand la personne appuie sur « Activer » : le geste permet d'afficher la demande du navigateur
async function activerNotifications() {
  try {
    if ((await Notification.requestPermission()) !== "granted") {
      if (Notification.permission === "denied") afficher(t("Notifications refusées. Tu peux les autoriser dans les réglages du site."));
      return;
    }
    await abonnerAppareil();
    afficher(t("Notifications activées. Tu seras prévenu quand un fichier arrive."));
  } catch (erreur) {
    afficher(/pas encore prêtes|not (yet )?ready/i.test(erreur.message || "") ? erreur.message : t("Impossible d'activer les notifications sur cet appareil."));
  }
}

function plusTard() {
  try { localStorage.setItem(CLE_REFUS, String(Date.now())); } catch { /* sans importance */ }
}

async function initialiserNotifications() {
  if (!notificationsPossibles() || !appareils.actif) return;
  if (Notification.permission === "granted") {
    try { await abonnerAppareil(); } catch { /* sans importance */ }
    return;
  }
  if (Notification.permission !== "default") return;
  let refus = 0;
  try { refus = Number(localStorage.getItem(CLE_REFUS)) || 0; } catch { /* stockage indisponible */ }
  if (Date.now() - refus < DELAI_REFUS) return;
  // Un court instant après l'ouverture ; si l'écran est occupé, on réessaie un peu plus tard
  let essais = 0;
  const proposer = () => {
    if (notification || !el("camera").hidden || el("destination-bloc").open) {
      if (++essais < 6) setTimeout(proposer, 5000);
      return;
    }
    afficher(t("Veux-tu être prévenu quand un fichier arrive sur cet appareil ?"), {
      duree: 20000,
      actions: [{ texte: t("Activer"), fait: activerNotifications }, { texte: t("Plus tard"), fait: plusTard }],
      quandFerme: plusTard,
    });
  };
  setTimeout(proposer, 4000);
}

// Quand la langue change, le serveur doit écrire les notifications dans la nouvelle langue
function prevenirDuChangementDeLangue(code) {
  if (!notificationsPossibles() || Notification.permission !== "granted" || !appareils.moi) return Promise.resolve();
  return abonnerAppareil(code);
}
