// 2. Afficher les fichiers du dépôt (la base ne renvoie que les tiens)
function bouton(texte, action) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texte;
  b.addEventListener("click", async () => {
    b.disabled = true;
    try { await action(b); } catch (erreur) { afficher(erreur.message); }
    b.disabled = false;
  });
  return b;
}

let signatureListe = "";
let dejaVus = null;

// Prévient quand un fichier arrive d'un autre appareil pendant que la page est ouverte
function annoncerArrivees(fichiers) {
  const ids = new Set(fichiers.map((f) => f.id));
  const nouveaux = dejaVus ? fichiers.filter((f) => !dejaVus.has(f.id) && (f.drop_id || f.sender_name || (appareils.moi && f.from_device && f.from_device !== appareils.moi))) : [];
  dejaVus = ids;
  if (!nouveaux.length) return;
  const de = nouveaux[0].sender_name || nomAppareil(nouveaux[0].from_device);
  if (nouveaux.length === 1 && nouveaux[0].kind === "texte") return afficher(de ? t("Un texte vient d'arriver de {de}.", { de }) : t("Un texte vient d'arriver."));
  if (nouveaux.length > 1) afficher(de ? t("{n} nouveaux éléments sont arrivés de {de}.", { n: nouveaux.length, de }) : t("{n} nouveaux éléments sont arrivés.", { n: nouveaux.length }));
  else afficher(de ? t("« {nom} » vient d'arriver de {de}.", { nom: nouveaux[0].name, de }) : t("« {nom} » vient d'arriver.", { nom: nouveaux[0].name }));
}

async function lireFichiers() {
  const requete = (colonnes) => client.from("files").select(colonnes)
    .eq("uploaded", true).order("created_at", { ascending: false });
  const base = "id, name, size, mime, expires_at, share_token, created_at";
  const depots = "sender_name, drop_id";
  // Les colonnes des appareils et des dossiers n'existent qu'une fois leur mise en place faite
  const liens = "share_expires_at, share_max_downloads, share_downloads, share_protected";
  for (const colonnes of [`${base}, from_device, to_device, folder_id, ${liens}, ${depots}`, `${base}, from_device, to_device, folder_id, ${liens}`, `${base}, from_device, to_device, folder_id`, `${base}, from_device, to_device`, base]) {
    const lecture = await requete(colonnes);
    if (!lecture.error) return lecture;
  }
  return requete(base);
}

async function lister() {
  const [{ data, error }] = await Promise.all([lireFichiers(), lireTextes()]);
  if (error) return afficher(t("Impossible de lire ton dépôt. Recharge la page."));
  el("texte-ouvrir").hidden = !textes.actif;

  // Rien n'a changé : on ne redessine pas (évite de recharger les vignettes)
  const signature = JSON.stringify([data, textes.liste, appareils.liste, appareils.moi, dossiers.liste]);
  if (signature === signatureListe) return;
  signatureListe = signature;

  // Un fichier envoyé vers un appareil n'apparaît que sur cet appareil
  const visibles = [...data, ...textes.liste].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)).filter((f) => !f.to_device || f.to_device === appareils.moi);
  annoncerArrivees(visibles);
  visibles.sort((a, b) => (b.to_device === appareils.moi) - (a.to_device === appareils.moi));
  fichiersAffichables = visibles;
  dessiner();
  chargerVignettes();
}

// Dessine la liste selon le filtre et la recherche choisis (sans redemander les fichiers)
let fichiersAffichables = [];

function dessiner() {
  const tous = fichiersAffichables;
  const affiches = tous.filter(correspond);
  el("vide").hidden = tous.length > 0;
  afficherOutils(tous.length, affiches.length);
  el("liste").replaceChildren(...affiches.map((fichier) => {
    if (fichier.kind === "texte") return ligneTexte(fichier);
    const jours = Math.ceil((new Date(fichier.expires_at) - Date.now()) / 86400000);
    const ligne = document.createElement("li");
    const tete = document.createElement("div");
    const textes = document.createElement("div");
    const nom = document.createElement("strong");
    const infos = document.createElement("span");
    const actions = document.createElement("div");
    tete.className = "ligne-fichier";
    textes.className = "texte-fichier";
    nom.textContent = fichier.name;
    infos.textContent = t("{taille} · expire dans {n} jour au plus|{taille} · expire dans {n} jours au plus", { taille: taille(fichier.size), n: jours });
    textes.append(nom, infos);

    if (fichier.drop_id || fichier.sender_name) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = t("Reçu de {de}", { de: fichier.sender_name || t("un visiteur") });
      textes.append(badge);
    } else if (fichier.to_device) {
      const de = nomAppareil(fichier.from_device);
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = fichier.from_device === appareils.moi || !de ? t("Seulement sur cet appareil") : t("Reçu de {de}", { de });
      textes.append(badge);
    }

    const peutVoir = apercuPossible(fichier.mime);
    const vignette = document.createElement(peutVoir ? "button" : "div");
    vignette.className = "vignette";
    vignette.textContent = etiquette(fichier);
    if (peutVoir) {
      vignette.type = "button";
      vignette.dataset.fichier = fichier.id;
      vignette.dataset.mime = fichier.mime;
      vignette.setAttribute("aria-label", t("Aperçu de {nom}", { nom: fichier.name }));
      vignette.addEventListener("click", () => ouvrirApercu(fichier).catch((erreur) => afficher(erreur.message)));
    }
    tete.append(vignette, textes);

    actions.className = "actions";
    actions.append(
      ...(peutVoir ? [bouton(t("Aperçu"), () => ouvrirApercu(fichier))] : []),
      bouton(t("Télécharger"), async () => {
        const { url } = await serveur(`/files/${fichier.id}/download`);
        afficher("");
        location.assign(url);
      }),
      bouton(fichier.share_token ? t("Options du lien") : t("Partager"), () => ouvrirPartage(fichier)),
      ...(dossiers.actif ? [bouton(t("Déplacer"), () => deplacerFichier(fichier))] : []),
      bouton(t("Supprimer"), async () => {
        if (!confirm(t("Supprimer « {nom} » ?", { nom: fichier.name }))) return;
        await serveur(`/files/${fichier.id}`, "DELETE");
        afficher(t("Fichier supprimé."));
        await lister();
      }),
    );
    ligne.append(tete, actions);
    return ligne;
  }));
  poserVignettes();
}

// 3. Durée d'une vidéo (null si le navigateur ne sait pas la lire)
function duree(fichier) {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(fichier);
    const finir = (valeur) => { URL.revokeObjectURL(url); resolve(valeur); };
    video.preload = "metadata";
    video.onloadedmetadata = () => finir(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => finir(null);
    setTimeout(() => finir(null), 8000);
    video.src = url;
  });
}

// 4. Envoi direct du navigateur vers Backblaze, avec la progression.
// Les gros fichiers partent par morceaux de 16 Mo : si la connexion coupe (téléphone verrouillé,
// changement d'appli, mauvais réseau), on ne renvoie que le morceau en cours et l'envoi reprend
// tout seul au retour. Tu ne repars jamais de zéro.
const PETIT = 32 * 1024 * 1024; // en dessous, le fichier part d'un seul bloc

function envoyerMorceau(url, morceau, type, progression) {
  return new Promise((resolve, reject) => {
    const requete = new XMLHttpRequest();
    requete.open("PUT", url);
    if (type) requete.setRequestHeader("Content-Type", type);
    requete.upload.onprogress = (event) => { if (event.lengthComputable) progression(event.loaded); };
    requete.onload = () => (requete.status < 300 ? resolve() : reject(Object.assign(new Error("refusé"), { statut: requete.status })));
    requete.onerror = requete.onabort = requete.ontimeout = () => reject(new Error("réseau"));
    requete.send(morceau);
  });
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Attend que la connexion soit revenue et que l'écran soit de nouveau affiché
function attendreRetour() {
  const pret = () => navigator.onLine && !document.hidden;
  if (pret()) return Promise.resolve();
  afficherEtat(t("Envoi en pause. Il reprend dès que tu reviens sur Tubbish avec une connexion."));
  return new Promise((resolve) => {
    const verifier = () => {
      if (!pret()) return;
      window.removeEventListener("online", verifier);
      document.removeEventListener("visibilitychange", verifier);
      resolve();
    };
    window.addEventListener("online", verifier);
    document.addEventListener("visibilitychange", verifier);
  });
}

// Refait l'action si elle échoue. Une coupure hors de l'écran ou hors connexion n'use aucun essai.
async function avecReprises(action, essais = 5) {
  let echecs = 0;
  for (let tentative = 1; ; tentative++) {
    try {
      return await action(tentative);
    } catch (erreur) {
      const interrompu = document.hidden || !navigator.onLine;
      if (!interrompu && ++echecs >= essais) throw new Error(t("L'envoi a échoué. Vérifie ta connexion et réessaie."));
      await attendreRetour();
      if (!interrompu) await pause(Math.min(1000 * 2 ** echecs, 15000));
    }
  }
}

function montrerProgression(envoyes, total) {
  const pourcent = Math.min(100, Math.round((envoyes / total) * 100));
  el("progression").value = pourcent;
  afficherEtat(t("Envoi : {pourcent} %. Garde cette page ouverte.", { pourcent }));
}

// Un fichier d'un seul bloc
function transferer(url, fichier, type) {
  return avecReprises(() => envoyerMorceau(url, fichier, type, (n) => montrerProgression(n, fichier.size)));
}

// Un gros fichier, morceau par morceau. Renvoie l'identifiant à donner au serveur pour tout assembler.
async function transfererParMorceaux(envoi, fichier) {
  const info = await avecReprises(() => serveur(`/files/${envoi.id}/multipart`, "POST"));
  let adresses = {};
  let termines = 0;
  for (let n = 1; n <= info.parts; n++) {
    const debut = (n - 1) * info.part_size;
    const morceau = fichier.slice(debut, Math.min(debut + info.part_size, fichier.size));
    await avecReprises(async (tentative) => {
      // Les adresses viennent par huit ; on en redemande après un échec (elles ont pu expirer)
      if (!adresses[n] || tentative > 1) {
        const numeros = Array.from({ length: Math.min(8, info.parts - n + 1) }, (_, i) => n + i);
        Object.assign(adresses, (await serveur(`/files/${envoi.id}/parts`, "POST", { upload_id: info.upload_id, numeros })).urls);
      }
      await envoyerMorceau(adresses[n], morceau, null, (octets) => montrerProgression(termines + octets, fichier.size));
    });
    termines += morceau.size;
    montrerProgression(termines, fichier.size);
  }
  return info.upload_id;
}

// Garde l'écran allumé pendant un envoi (là où le navigateur le permet)
let verrou = null;
async function garderEcran() {
  try { verrou = await navigator.wakeLock?.request("screen"); } catch { verrou = null; }
}
function relacherEcran() {
  verrou?.release().catch(() => {});
  verrou = null;
}

// Seulement sur téléphone ou tablette : sur ordinateur, l'envoi classique continue très bien
// quand on change d'onglet, et il affiche sa progression dans la page.
const surMobile = () => !!navigator.userAgentData?.mobile || /Android|iPhone|iPad/.test(navigator.userAgent);

// Anciens envois en arrière-plan d'une version précédente : on les termine ou on les nettoie une fois
async function reprendreEnvois() {
  let envois;
  try { envois = (await memoire.lire("envois")) || {}; } catch { return; }
  for (const [id, infos] of Object.entries(envois)) {
    try {
      await serveur(`/files/${id}/complete`, "POST");
      afficher(t("« {nom} » est envoyé.", { nom: infos.nom }));
    } catch {
      await serveur(`/files/${id}`, "DELETE").catch(() => {});
    }
    try {
      const restants = (await memoire.lire("envois")) || {};
      delete restants[id];
      await memoire.ecrire("envois", restants);
    } catch { /* sans importance */ }
    await lister();
  }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && !el("fichier").disabled) lister(); });

async function envoyer(fichier) {
  if (!fichier.size) throw new Error(t("Ce fichier est vide."));
  if (fichier.size > 2 * GO) throw new Error(t("Ce fichier dépasse 2 Go."));
  if (fichier.type.startsWith("video/")) {
    const secondes = await duree(fichier);
    if (secondes !== null && (secondes < 15 || secondes > 30 * 60)) {
      throw new Error(t("La vidéo doit durer entre 15 secondes et 30 minutes."));
    }
  }
  afficherEtat(t("Préparation de l'envoi…"));
  const corps = { name: fichier.name.slice(-255), size: fichier.size, mime: fichier.type };
  if (appareils.actif) {
    corps.from_device = appareils.moi;
    if (destination) corps.to_device = destination;
  }
  const dossier = dossiers.actif && dossierOuvert();
  if (dossier) corps.folder_id = dossier.id; // un envoi depuis un dossier y reste rangé
  const envoi = await serveur("/uploads", "POST", corps);
  try {
    el("progression").value = 0;
    el("progression").hidden = false;
    await garderEcran();
    let assemblage;
    if (fichier.size > PETIT) assemblage = { upload_id: await transfererParMorceaux(envoi, fichier) };
    else await transferer(envoi.upload_url, fichier, envoi.content_type);
    await serveur(`/files/${envoi.id}/complete`, "POST", assemblage);
  } catch (erreur) {
    await serveur(`/files/${envoi.id}`, "DELETE").catch(() => {});
    throw erreur;
  } finally {
    relacherEcran();
  }
  const pour = corps.to_device && nomAppareil(corps.to_device);
  if (!corps.to_device) afficher(dossier ? t("Fichier envoyé dans « {nom} ».", { nom: dossier.name }) : t("Fichier envoyé."));
  else if (corps.to_device === appareils.moi) afficher(t("Fichier envoyé sur cet appareil. Il n'apparaîtra pas sur tes autres appareils."));
  else afficher(t("Fichier envoyé vers « {pour} ». Il apparaît là-bas, pas ici.", { pour }));
  await lister();
}

// Certains téléphones rechargent la page pendant le choix d'un fichier :
// on le note pour pouvoir l'expliquer au lieu de ne rien afficher
const CHOIX = "tubbish-choix-en-cours";
el("fichier").addEventListener("click", () => sessionStorage.setItem(CHOIX, "1"));
el("envoyer").addEventListener("click", async () => { if (await demanderDestination()) el("fichier").click(); });
el("fichier").addEventListener("cancel", () => sessionStorage.removeItem(CHOIX));

// Envoie les fichiers un par un
async function lancer(fichiers) {
  const champ = el("fichier");
  champ.disabled = el("envoyer").disabled = true;
  for (const fichier of fichiers) {
    afficherEtat(t("Fichier choisi : {nom} ({taille}). Vérification…", { nom: fichier.name, taille: taille(fichier.size) }));
    try { await envoyer(fichier); } catch (erreur) { afficher(fichiers.length > 1 ? t("{nom} : {erreur}", { nom: fichier.name, erreur: erreur.message }) : erreur.message); }
  }
  el("progression").hidden = true;
  champ.value = "";
  champ.disabled = el("envoyer").disabled = false;
  destination = "";
}

el("fichier").addEventListener("change", (event) => {
  sessionStorage.removeItem(CHOIX);
  const fichiers = [...event.target.files];
  if (!fichiers.length) {
    afficher(t("Aucun fichier reçu. Réessaie, ou choisis-le depuis ta galerie."));
    return;
  }
  lancer(fichiers);
});

// Fichiers reçus par le menu « Partager » du téléphone
async function envoyerPartages() {
  let recus;
  try { recus = (await memoire.lire("partages")) || []; } catch { return; }
  if (!recus.length) return;
  await memoire.ecrire("partages", []);
  await lancer(recus);
}

// 5. Cette page est réservée aux personnes connectées
async function ouvrirDepot() {
  if (!client) {
    el("chargement").textContent = t("Le service ne répond pas. Vérifie ta connexion et recharge la page.");
    return;
  }
  const { data } = await client.auth.getSession();
  if (!data.session) return location.replace("connexion.html");
  el("email").textContent = data.session.user.email;
  el("chargement").hidden = true;
  el("contenu").hidden = false;
  fetch(`${API_URL}/health`).catch(() => {}); // réveille le serveur à l'avance
  chargerAppareils().then(() => { lister(); initialiserNotifications(); });
  chargerDossiers().then(() => lister());
  await lister();
  await reprendreEnvois();
  await envoyerPartages();
  if (sessionStorage.getItem(CHOIX)) {
    sessionStorage.removeItem(CHOIX);
    afficher(t("La page s'est rechargée pendant le choix du fichier, il n'a pas été reçu. Prends d'abord la photo avec l'appareil photo, puis choisis-la dans la galerie."));
  }
}

// Une panne imprévue s'affiche au lieu de rester invisible
const panne = () => afficher(t("Un problème est survenu. Envoie une capture de cet écran à l'adresse de contact."));
window.addEventListener("error", panne);
window.addEventListener("unhandledrejection", panne);

el("deconnexion").addEventListener("click", async () => {
  await client?.auth.signOut({ scope: "local" });
  location.replace("index.html");
});

// Les fichiers envoyés vers cet appareil depuis un autre apparaissent d'eux-mêmes
setInterval(() => { if (!document.hidden && !el("fichier").disabled && el("contenu").hidden === false) lister(); }, 20000);

ouvrirDepot();
