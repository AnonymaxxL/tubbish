// Appareils de ton compte : chaque téléphone ou ordinateur a un nom,
// et on peut envoyer un fichier directement vers l'un d'eux.
const appareils = { actif: false, liste: [], moi: null };
const nomAffiche = (nom) => traduireTexte(nom);
const nomAppareil = (id) => nomAffiche(appareils.liste.find((a) => a.id === id)?.name || "") || null;

// Noms génériques : seuls ceux-là sont remplacés automatiquement, jamais un nom choisi par la personne
const NOMS_GENERIQUES = ["iPhone", "iPad", "Téléphone Android", "Tablette Android", "Ordinateur Windows", "Mac", "Ordinateur Linux", "Mon appareil", "Appareil",
  "Android phone", "Android tablet", "Windows computer", "Linux computer", "My device", "Device"];

// Marque d'après le code du modèle (donné par Chrome sur Android)
const MARQUES = [
  [/^(SM|GT|SC|SCG)-/i, "Samsung"], [/^Pixel/i, "Google"], [/^(Redmi|POCO|Mi )/i, "Xiaomi"],
  [/^CPH/i, "OPPO"], [/^RMX/i, "realme"], [/^moto/i, "Motorola"], [/^(TECNO|Infinix|itel)/i, ""],
  [/^(LE|NE|IN|KB|HD|GM|CPH)\d{4}$/i, "OnePlus"], [/^(HUAWEI|HONOR)/i, ""],
];

function marqueAndroid(modele) {
  modele = (modele || "").trim();
  if (!modele) return null;
  const trouve = MARQUES.find(([motif]) => motif.test(modele));
  if (!trouve) return modele; // modèle inconnu : on l'affiche tel quel
  return trouve[1] ? `${trouve[1]} ${modele}` : modele;
}

async function nomParDefaut() {
  const ua = navigator.userAgent;
  let infos = {};
  try { infos = (await navigator.userAgentData?.getHighEntropyValues(["model", "platformVersion"])) || {}; } catch { /* non pris en charge */ }
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return marqueAndroid(infos.model) || (/Mobile/.test(ua) ? "Téléphone Android" : "Tablette Android");
  const navigateur = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  const suite = navigateur ? ` (${navigateur})` : "";
  if (/Windows/.test(ua)) {
    const version = parseInt(infos.platformVersion, 10);
    return `PC Windows${version >= 13 ? " 11" : version > 0 ? " 10" : ""}${suite}`;
  }
  if (/Macintosh/.test(ua)) return `Mac${suite}`;
  if (/Linux/.test(ua)) return `Ordinateur Linux${suite}`;
  return "Mon appareil";
}

// Inscrit cet appareil si besoin, puis lit la liste. Sans effet si le service d'appareils n'est pas prêt.
let chargementAppareils = null;
// Un seul chargement à la fois : deux appels en même temps créeraient l'appareil en double
function chargerAppareils() {
  chargementAppareils ||= lireAppareils().finally(() => { chargementAppareils = null; });
  return chargementAppareils;
}

async function lireAppareils() {
  try {
    const { data } = await client.auth.getSession();
    const cle = `tubbish-appareil-${data.session.user.id}`;
    let connu = null;
    try { connu = localStorage.getItem(cle); } catch { /* stockage indisponible */ }
    const nomProbable = await nomParDefaut();
    let moi = await serveur("/devices", "POST", connu ? { id: connu } : { name: nomProbable });
    if (connu && moi.id !== connu) moi = await serveur("/devices", "POST", { id: moi.id, name: nomProbable });
    // Un nom générique (ancienne version) est remplacé par un nom plus précis
    else if (connu && NOMS_GENERIQUES.includes(moi.name) && moi.name !== nomProbable) {
      moi = await serveur("/devices", "POST", { id: moi.id, name: nomProbable });
    }
    if (!moi?.id) throw new Error("appareil non enregistré");
    try { localStorage.setItem(cle, moi.id); } catch { /* sans importance */ }
    const lecture = await client.from("devices").select("id, name").order("created_at");
    if (lecture.error) throw lecture.error;
    appareils.liste = lecture.data;
    appareils.moi = moi.id;
    appareils.actif = true;
  } catch {
    appareils.actif = false;
  }
  afficherAppareils();
}

// Fenêtre « Envoyer vers » : on choisit où va le fichier, on peut renommer ses appareils
let destination = ""; // "" = mon dépôt, visible sur tous mes appareils

function afficherAppareils() {
  const choix = el("destination-choix");
  const coche = choix.querySelector("input:checked")?.value ?? destination;
  const lignes = [];
  const ligne = (contenu, ...actions) => {
    const l = document.createElement("div");
    l.className = "destination-ligne";
    l.append(contenu, ...actions);
    lignes.push(l);
  };
  const radio = (valeur, texte) => {
    const l = document.createElement("label");
    const i = document.createElement("input");
    i.type = "radio";
    i.name = "destination";
    i.value = valeur;
    i.checked = valeur === coche;
    l.append(i, texte);
    return l;
  };
  const petit = (texte, action) => {
    const b = bouton(texte, action);
    b.className = "link-button";
    return b;
  };
  const renommer = (appareil) => petit(t("Renommer"), async () => {
    const nouveau = (prompt(t("Nom de cet appareil :"), appareil.name) || "").trim().slice(0, 40);
    if (!nouveau || nouveau === appareil.name) return;
    await serveur("/devices", "POST", { id: appareil.id, name: nouveau });
    await chargerAppareils();
    await lister();
  });

  ligne(radio("", t("Tous mes appareils (mon dépôt)")));
  const moi = appareils.liste.find((a) => a.id === appareils.moi);
  if (moi) ligne(radio(moi.id, t("Seulement cet appareil : {nom}", { nom: nomAffiche(moi.name) })), renommer(moi));
  for (const appareil of appareils.liste.filter((a) => a.id !== appareils.moi)) {
    ligne(
      radio(appareil.id, t("Seulement {nom}", { nom: nomAffiche(appareil.name) })),
      renommer(appareil),
      petit(t("Retirer"), async () => {
        if (!confirm(t("Retirer « {nom} » de tes appareils ?", { nom: nomAffiche(appareil.name) }))) return;
        await serveur(`/devices/${appareil.id}`, "DELETE");
        await chargerAppareils();
        await lister();
      }),
    );
  }
  choix.replaceChildren(...lignes);
  if (!choix.querySelector("input:checked")) choix.querySelector("input").checked = true;
}

// Renvoie true si on peut continuer (choix fait, ou rien à choisir), false si on annule
function demanderDestination() {
  destination = "";
  if (!appareils.actif || appareils.liste.length < 2 || !el("destination-bloc").showModal) return Promise.resolve(true);
  afficherAppareils();
  const fenetre = el("destination-bloc");
  return new Promise((resolve) => {
    const finir = (continuer) => {
      if (continuer) destination = fenetre.querySelector("input:checked")?.value || "";
      fenetre.onclose = null;
      if (fenetre.open) fenetre.close();
      resolve(continuer);
    };
    el("destination-ok").onclick = () => finir(true);
    el("destination-annuler").onclick = () => finir(false);
    fenetre.onclose = () => finir(false);
    fenetre.showModal();
  });
}
