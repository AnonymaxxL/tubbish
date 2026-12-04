// Appareils de ton compte : chaque téléphone ou ordinateur a un nom,
// et on peut envoyer un fichier directement vers l'un d'eux.
const appareils = { actif: false, liste: [], moi: null };
const nomAppareil = (id) => appareils.liste.find((a) => a.id === id)?.name || null;

function nomParDefaut() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Téléphone Android" : "Tablette Android";
  if (/Windows/.test(ua)) return "Ordinateur Windows";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Linux/.test(ua)) return "Ordinateur Linux";
  return "Mon appareil";
}

// Inscrit cet appareil si besoin, puis lit la liste. Sans effet si le service d'appareils n'est pas prêt.
async function chargerAppareils() {
  try {
    const { data } = await client.auth.getSession();
    const cle = `tubbish-appareil-${data.session.user.id}`;
    let connu = null;
    try { connu = localStorage.getItem(cle); } catch { /* stockage indisponible */ }
    let moi = await serveur("/devices", "POST", connu ? { id: connu } : { name: nomParDefaut() });
    if (connu && moi.id !== connu) moi = await serveur("/devices", "POST", { id: moi.id, name: nomParDefaut() });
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
  const renommer = (appareil) => petit("Renommer", async () => {
    const nouveau = (prompt("Nom de cet appareil :", appareil.name) || "").trim().slice(0, 40);
    if (!nouveau || nouveau === appareil.name) return;
    await serveur("/devices", "POST", { id: appareil.id, name: nouveau });
    await chargerAppareils();
    await lister();
  });

  ligne(radio("", "Tous mes appareils (mon dépôt)"));
  for (const appareil of appareils.liste.filter((a) => a.id !== appareils.moi)) {
    ligne(
      radio(appareil.id, appareil.name),
      renommer(appareil),
      petit("Retirer", async () => {
        if (!confirm(`Retirer « ${appareil.name} » de tes appareils ?`)) return;
        await serveur(`/devices/${appareil.id}`, "DELETE");
        await chargerAppareils();
        await lister();
      }),
    );
  }
  const moi = appareils.liste.find((a) => a.id === appareils.moi);
  if (moi) {
    const nom = document.createElement("span");
    nom.textContent = `Cet appareil : ${moi.name}`;
    ligne(nom, renommer(moi));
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
