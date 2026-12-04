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

function afficherAppareils() {
  const autres = appareils.liste.filter((a) => a.id !== appareils.moi);
  const choix = el("destination");
  const valeur = choix.value;
  const vide = new Option("Mon dépôt (visible sur tous mes appareils)", "");
  choix.replaceChildren(vide, ...autres.map((a) => new Option(`Vers : ${a.name}`, a.id)));
  choix.value = autres.some((a) => a.id === valeur) ? valeur : "";
  el("destination-bloc").hidden = !appareils.actif || autres.length === 0;
  el("appareils-bloc").hidden = !appareils.actif;

  el("appareils-liste").replaceChildren(...appareils.liste.map((appareil) => {
    const ligne = document.createElement("li");
    const nom = document.createElement("strong");
    const actions = document.createElement("div");
    nom.textContent = appareil.id === appareils.moi ? `${appareil.name} (cet appareil)` : appareil.name;
    actions.className = "actions";
    actions.append(bouton("Renommer", async () => {
      const nouveau = (prompt("Nom de cet appareil :", appareil.name) || "").trim().slice(0, 40);
      if (!nouveau || nouveau === appareil.name) return;
      await serveur("/devices", "POST", { id: appareil.id, name: nouveau });
      await chargerAppareils();
      await lister();
    }));
    if (appareil.id !== appareils.moi) {
      actions.append(bouton("Supprimer", async () => {
        if (!confirm(`Retirer « ${appareil.name} » de tes appareils ?`)) return;
        await serveur(`/devices/${appareil.id}`, "DELETE");
        await chargerAppareils();
        await lister();
      }));
    }
    ligne.append(nom, actions);
    return ligne;
  }));
}
