// 2. Afficher les fichiers du dépôt (la base ne renvoie que les tiens)
function bouton(texte, action) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texte;
  b.addEventListener("click", async () => {
    b.disabled = true;
    try { await action(); } catch (erreur) { afficher(erreur.message); }
    b.disabled = false;
  });
  return b;
}

let signatureListe = "";
let dejaVus = null;

// Prévient quand un fichier arrive d'un autre appareil pendant que la page est ouverte
function annoncerArrivees(fichiers) {
  const ids = new Set(fichiers.map((f) => f.id));
  const nouveaux = dejaVus ? fichiers.filter((f) => !dejaVus.has(f.id) && appareils.moi && f.from_device && f.from_device !== appareils.moi) : [];
  dejaVus = ids;
  if (!nouveaux.length) return;
  const de = nomAppareil(nouveaux[0].from_device);
  afficher(nouveaux.length > 1
    ? `${nouveaux.length} nouveaux fichiers sont arrivés${de ? ` de ${de}` : ""}.`
    : `« ${nouveaux[0].name} » vient d'arriver${de ? ` de ${de}` : ""}.`);
}

async function lireFichiers() {
  const requete = (colonnes) => client.from("files").select(colonnes)
    .eq("uploaded", true).order("created_at", { ascending: false });
  const base = "id, name, size, mime, expires_at, share_token";
  // Les colonnes des appareils et des dossiers n'existent qu'une fois leur mise en place faite
  for (const colonnes of [`${base}, from_device, to_device, folder_id`, `${base}, from_device, to_device`, base]) {
    const lecture = await requete(colonnes);
    if (!lecture.error) return lecture;
  }
  return requete(base);
}

async function lister() {
  const { data, error } = await lireFichiers();
  if (error) return afficher("Impossible de lire ton dépôt. Recharge la page.");

  // Rien n'a changé : on ne redessine pas (évite de recharger les vignettes)
  const signature = JSON.stringify([data, appareils.liste, appareils.moi, dossiers.liste]);
  if (signature === signatureListe) return;
  signatureListe = signature;

  // Un fichier envoyé vers un appareil n'apparaît que sur cet appareil
  const visibles = data.filter((f) => !f.to_device || f.to_device === appareils.moi);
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
    infos.textContent = `${taille(fichier.size)} · expire dans ${jours} jour${jours > 1 ? "s" : ""} au plus`;
    textes.append(nom, infos);

    if (fichier.to_device) {
      const de = nomAppareil(fichier.from_device);
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = fichier.from_device === appareils.moi || !de ? "Seulement sur cet appareil" : `Reçu de ${de}`;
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
      vignette.setAttribute("aria-label", `Aperçu de ${fichier.name}`);
      vignette.addEventListener("click", () => ouvrirApercu(fichier).catch((erreur) => afficher(erreur.message)));
    }
    tete.append(vignette, textes);

    actions.className = "actions";
    actions.append(
      ...(peutVoir ? [bouton("Aperçu", () => ouvrirApercu(fichier))] : []),
      bouton("Télécharger", async () => {
        const { url } = await serveur(`/files/${fichier.id}/download`);
        afficher("");
        location.assign(url);
      }),
      bouton(fichier.share_token ? "Copier le lien" : "Partager", async () => {
        const { token } = await serveur(`/files/${fichier.id}/share`, "POST");
        const lien = new URL(`partage.html?lien=${token}`, location.href).href;
        await lister();
        try {
          await navigator.clipboard.writeText(lien);
          afficher("Lien copié. Colle-le dans un message pour l'envoyer.");
        } catch {
          prompt("Copie ce lien :", lien);
          afficher("");
        }
      }),
      ...(fichier.share_token ? [bouton("Arrêter le partage", async () => {
        await serveur(`/files/${fichier.id}/share`, "DELETE");
        afficher("Le lien ne fonctionne plus.");
        await lister();
      })] : []),
      ...(dossiers.actif ? [bouton("Déplacer", () => deplacerFichier(fichier))] : []),
      bouton("Supprimer", async () => {
        if (!confirm(`Supprimer « ${fichier.name} » ?`)) return;
        await serveur(`/files/${fichier.id}`, "DELETE");
        afficher("Fichier supprimé.");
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

// 4. Envoi direct du navigateur vers Backblaze, avec la progression
function transferer(url, fichier, type) {
  return new Promise((resolve, reject) => {
    const requete = new XMLHttpRequest();
    const echec = () => reject(new Error("L'envoi a échoué. Vérifie ta connexion et réessaie."));
    requete.open("PUT", url);
    requete.setRequestHeader("Content-Type", type);
    requete.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const pourcent = Math.round((event.loaded / event.total) * 100);
      el("progression").value = pourcent;
      afficherEtat(`Envoi : ${pourcent} %. Garde cette page ouverte.`);
    };
    requete.onload = () => (requete.status < 300 ? resolve() : echec());
    requete.onerror = requete.onabort = echec;
    requete.send(fichier);
  });
}

// 4 bis. Envoi en arrière-plan (Chrome sur Android) : il continue si tu quittes la page.
// Ailleurs, l'envoi reste lié à la page ouverte.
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

async function enregistrement() {
  if (!surMobile() || !("BackgroundFetchManager" in self) || !("serviceWorker" in navigator)) return null;
  try {
    const pret = await Promise.race([navigator.serviceWorker.ready, new Promise((_, non) => setTimeout(non, 3000))]);
    return pret.backgroundFetch ? pret : null;
  } catch {
    return null;
  }
}

async function oublierEnvoi(id) {
  try {
    const envois = (await memoire.lire("envois")) || {};
    delete envois[id];
    await memoire.ecrire("envois", envois);
  } catch { /* sans importance */ }
}

// Suit un envoi en arrière-plan tant que la page est ouverte
function suivre(envoi, nom, total) {
  return new Promise((resolve, reject) => {
    const maj = () => {
      const pourcent = Math.min(100, Math.round((envoi.uploaded / (envoi.uploadTotal || total)) * 100)) || 0;
      el("progression").hidden = false;
      el("progression").value = pourcent;
      if (envoi.result === "success") resolve();
      else if (envoi.result === "failure") reject(Object.assign(new Error(`L'envoi de « ${nom} » a échoué. Réessaie.`), { rienEnvoye: !envoi.uploaded }));
      else afficherEtat(`Envoi : ${pourcent} %. Tu peux quitter la page, l'envoi continue.`);
    };
    envoi.addEventListener("progress", maj);
    maj();
  });
}

// Renvoie false si l'envoi en arrière-plan n'est pas possible : on utilise alors l'envoi classique
async function envoyerEnFond(envoi, fichier) {
  const reg = await enregistrement();
  if (!reg) return false;
  const { data } = await client.auth.getSession();
  await memoire.ecrire("session", { api: API_URL, token: data.session.access_token });
  const envois = (await memoire.lire("envois")) || {};
  envois[envoi.id] = { nom: fichier.name, debut: Date.now() };
  await memoire.ecrire("envois", envois);
  let suivi;
  try {
    suivi = await reg.backgroundFetch.fetch(
      envoi.id,
      new Request(envoi.upload_url, { method: "PUT", headers: { "Content-Type": envoi.content_type }, body: fichier }),
      { title: `Envoi de ${fichier.name}`, icons: [{ src: "icon-192.png", sizes: "192x192", type: "image/png" }] },
    );
  } catch {
    await oublierEnvoi(envoi.id);
    return false;
  }
  try {
    await suivre(suivi, fichier.name, fichier.size);
  } catch {
    // L'envoi en arrière-plan a échoué : le fichier est encore là, on passe à l'envoi classique
    // (et on oublie l'envoi raté, sinon il serait supprimé à la prochaine ouverture)
    try { await suivi.abort(); } catch { /* déjà terminé */ }
    await oublierEnvoi(envoi.id);
    return false;
  }
  return true;
}


// À l'ouverture : on termine les envois lancés en arrière-plan
async function reprendreEnvois() {
  let envois;
  try { envois = (await memoire.lire("envois")) || {}; } catch { return; }
  const reg = await enregistrement();
  for (const [id, infos] of Object.entries(envois)) {
    const suivi = await reg?.backgroundFetch.get(id).catch(() => undefined);
    if (suivi && suivi.result === "") {
      afficherEtat(`Envoi de « ${infos.nom} » en cours en arrière-plan…`);
      suivre(suivi, infos.nom, 1).then(() => reprendreEnvois(), () => reprendreEnvois());
      continue;
    }
    try {
      if (suivi?.result === "failure") throw new Error("échec");
      await serveur(`/files/${id}/complete`, "POST");
      afficher(`« ${infos.nom} » est envoyé.`);
    } catch {
      await serveur(`/files/${id}`, "DELETE").catch(() => {});
      afficher(`L'envoi de « ${infos.nom} » n'a pas abouti. Réessaie.`);
    }
    await oublierEnvoi(id);
    await lister();
  }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && !el("fichier").disabled) { reprendreEnvois(); lister(); } });

async function envoyer(fichier) {
  if (!fichier.size) throw new Error("Ce fichier est vide.");
  if (fichier.size > 2 * GO) throw new Error("Ce fichier dépasse 2 Go.");
  if (fichier.type.startsWith("video/")) {
    const secondes = await duree(fichier);
    if (secondes !== null && (secondes < 15 || secondes > 30 * 60)) {
      throw new Error("La vidéo doit durer entre 15 secondes et 30 minutes.");
    }
  }
  afficherEtat("Préparation de l'envoi…");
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
    if (!(await envoyerEnFond(envoi, fichier))) {
      await transferer(envoi.upload_url, fichier, envoi.content_type);
    }
    await serveur(`/files/${envoi.id}/complete`, "POST");
    await oublierEnvoi(envoi.id);
  } catch (erreur) {
    await oublierEnvoi(envoi.id);
    await serveur(`/files/${envoi.id}`, "DELETE").catch(() => {});
    throw erreur;
  } finally {
    relacherEcran();
  }
  const pour = corps.to_device && nomAppareil(corps.to_device);
  if (!corps.to_device) afficher(dossier ? `Fichier envoyé dans « ${dossier.name} ».` : "Fichier envoyé.");
  else if (corps.to_device === appareils.moi) afficher("Fichier envoyé sur cet appareil. Il n'apparaîtra pas sur tes autres appareils.");
  else afficher(`Fichier envoyé vers « ${pour} ». Il apparaît là-bas, pas ici.`);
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
    afficherEtat(`Fichier choisi : ${fichier.name} (${taille(fichier.size)}). Vérification…`);
    try { await envoyer(fichier); } catch (erreur) { afficher(fichiers.length > 1 ? `${fichier.name} : ${erreur.message}` : erreur.message); }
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
    afficher("Aucun fichier reçu. Réessaie, ou choisis-le depuis ta galerie.");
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
    el("chargement").textContent = "Le service ne répond pas. Vérifie ta connexion et recharge la page.";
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
    afficher("La page s'est rechargée pendant le choix du fichier, il n'a pas été reçu. Prends d'abord la photo avec l'appareil photo, puis choisis-la dans la galerie.");
  }
}

// Une panne imprévue s'affiche au lieu de rester invisible
const panne = () => afficher("Un problème est survenu. Envoie une capture de cet écran à l'adresse de contact.");
window.addEventListener("error", panne);
window.addEventListener("unhandledrejection", panne);

el("deconnexion").addEventListener("click", async () => {
  await client?.auth.signOut({ scope: "local" });
  location.replace("index.html");
});

// Les fichiers envoyés vers cet appareil depuis un autre apparaissent d'eux-mêmes
setInterval(() => { if (!document.hidden && !el("fichier").disabled && el("contenu").hidden === false) lister(); }, 20000);

ouvrirDepot();
