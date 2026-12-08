// Outils partagés par "Mon dépôt" et par la page d'un lien
const GO = 1024 ** 3;
const el = (id) => document.getElementById(id);

// Message fixe dans la page (page d'un lien partagé)
const afficherSurPage = (texte) => { el("message").textContent = texte; };

// Progression d'un envoi : une ligne dans la page, pas une notification
function afficherEtat(texte) {
  const ligne = el("message");
  if (ligne) ligne.textContent = texte;
  else afficher(texte, { attente: true });
}

// Notifications : un petit message en bas de l'écran, qui disparaît seul.
// { attente: true } le garde affiché jusqu'au message suivant (envoi en cours...).
let notification = null;
let minuteurNotification = null;

function conteneurNotifications() {
  let conteneur = el("notifications");
  if (!conteneur) {
    conteneur = document.createElement("div");
    conteneur.id = "notifications";
    conteneur.setAttribute("role", "status");
    conteneur.setAttribute("aria-live", "polite");
    if ("popover" in conteneur) conteneur.popover = "manual"; // passe au-dessus des fenêtres ouvertes
    document.body.append(conteneur);
  }
  return conteneur;
}

function fermerNotification() {
  clearTimeout(minuteurNotification);
  const ancienne = notification;
  notification = null;
  if (!ancienne) return;
  ancienne.quandFerme?.(); // fermée sans avoir touché à un bouton
  ancienne.classList.remove("visible");
  setTimeout(() => {
    ancienne.remove();
    if (!notification) try { el("notifications")?.hidePopover?.(); } catch { /* déjà fermé */ }
  }, 200);
}

// options : attente (reste affichée), actions [{ texte, fait }] (boutons), quandFerme (si ignorée), duree (ms)
function afficher(texte, { attente = false, actions = [], quandFerme = null, duree = 0 } = {}) {
  if (el("message")) el("message").textContent = ""; // le message final remplace la progression
  if (!texte) return fermerNotification();
  const conteneur = conteneurNotifications();
  if (!notification) {
    notification = document.createElement("div");
    notification.className = "notification";
    notification.addEventListener("click", () => { if (!notification.querySelector(".notification-action")) fermerNotification(); });
    conteneur.replaceChildren(notification);
    // Remis en haut de la pile, au-dessus d'une fenêtre ouverte entre-temps
    try { conteneur.hidePopover?.(); conteneur.showPopover?.(); } catch { /* sans importance */ }
    requestAnimationFrame(() => notification?.classList.add("visible"));
  }
  const courante = notification;
  courante.quandFerme = quandFerme;
  const message = document.createElement("span");
  message.className = "notification-texte";
  message.textContent = texte;
  const fermer = document.createElement("button");
  fermer.type = "button";
  fermer.textContent = "×";
  fermer.setAttribute("aria-label", t("Fermer"));
  const boutons = actions.map(({ texte: libelle, fait }) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "notification-action";
    b.textContent = libelle;
    b.addEventListener("click", (event) => {
      event.stopPropagation();
      courante.quandFerme = null; // l'action vaut réponse
      fermerNotification();
      fait?.();
    });
    return b;
  });
  courante.replaceChildren(message, ...(boutons.length ? [Object.assign(document.createElement("div"), { className: "notification-actions" })] : []), fermer);
  if (boutons.length) courante.querySelector(".notification-actions").append(...boutons);
  clearTimeout(minuteurNotification);
  if (!attente) {
    // Disparue toute seule : ce n'est pas un refus, on pourra la proposer de nouveau
    minuteurNotification = setTimeout(() => { courante.quandFerme = null; fermerNotification(); }, duree || Math.min(9000, Math.max(4000, texte.length * 70)));
  }
}

// Parler au serveur, avec la session si la personne est connectée
async function serveur(chemin, method = "GET", corps) {
  const { data } = client ? await client.auth.getSession() : { data: {} }; // pages publiques : pas de compte
  const entetes = { "Content-Type": "application/json" };
  if (data.session) entetes.Authorization = `Bearer ${data.session.access_token}`;

  // Le serveur gratuit s'endort : on prévient si la réponse tarde
  let reveil = false;
  const attente = setTimeout(() => { reveil = true; afficherEtat(t("Le serveur se réveille, patiente environ une minute…")); }, 4000);
  let reponse;
  try {
    reponse = await fetch(API_URL + chemin, {
      method,
      headers: entetes,
      body: corps && JSON.stringify(corps),
    });
  } catch {
    throw new Error(t("Le serveur ne répond pas. Réessaie dans un instant."));
  } finally {
    clearTimeout(attente);
    if (reveil) afficherEtat("");
  }
  const resultat = await reponse.json().catch(() => ({}));
  if (!reponse.ok) {
    throw new Error(typeof resultat.detail === "string" ? traduireTexte(resultat.detail) : t("Une erreur est survenue."));
  }
  return resultat;
}

function taille(octets) {
  if (octets >= GO) return t("{n} Go", { n: (octets / GO).toFixed(1).replace(".", langue === "fr" ? "," : ".") });
  if (octets >= 1024 ** 2) return t("{n} Mo", { n: Math.round(octets / 1024 ** 2) });
  return t("{n} Ko", { n: Math.max(1, Math.round(octets / 1024)) });
}

