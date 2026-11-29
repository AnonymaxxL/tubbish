const GO = 1024 ** 3;
const el = (id) => document.getElementById(id);
const afficher = (texte) => { el("message").textContent = texte; };

// 1. Parler au serveur avec la session de la personne connectée
async function serveur(chemin, method = "GET", corps) {
  const { data } = await client.auth.getSession();
  if (!data.session) return location.replace("connexion.html");

  // Le serveur gratuit s'endort : on prévient si la réponse tarde
  const attente = setTimeout(() => afficher("Le serveur se réveille, patiente environ une minute…"), 4000);
  let reponse;
  try {
    reponse = await fetch(API_URL + chemin, {
      method,
      headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" },
      body: corps && JSON.stringify(corps),
    });
  } catch {
    throw new Error("Le serveur ne répond pas. Réessaie dans un instant.");
  } finally {
    clearTimeout(attente);
  }
  const resultat = await reponse.json().catch(() => ({}));
  if (!reponse.ok) {
    throw new Error(typeof resultat.detail === "string" ? resultat.detail : "Une erreur est survenue.");
  }
  return resultat;
}

// 2. Afficher les fichiers du dépôt (la base ne renvoie que les tiens)
function taille(octets) {
  if (octets >= GO) return `${(octets / GO).toFixed(1).replace(".", ",")} Go`;
  if (octets >= 1024 ** 2) return `${Math.round(octets / 1024 ** 2)} Mo`;
  return `${Math.max(1, Math.round(octets / 1024))} Ko`;
}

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

async function lister() {
  const { data, error } = await client.from("files")
    .select("id, name, size, expires_at")
    .eq("uploaded", true)
    .order("created_at", { ascending: false });
  if (error) return afficher("Impossible de lire ton dépôt. Recharge la page.");

  el("vide").hidden = data.length > 0;
  el("liste").replaceChildren(...data.map((fichier) => {
    const jours = Math.ceil((new Date(fichier.expires_at) - Date.now()) / 86400000);
    const ligne = document.createElement("li");
    const nom = document.createElement("strong");
    const infos = document.createElement("span");
    const actions = document.createElement("div");
    nom.textContent = fichier.name;
    infos.textContent = `${taille(fichier.size)} · expire dans ${jours} jour${jours > 1 ? "s" : ""} au plus`;
    actions.className = "actions";
    actions.append(
      bouton("Télécharger", async () => {
        const { url } = await serveur(`/files/${fichier.id}/download`);
        afficher("");
        location.assign(url);
      }),
      bouton("Supprimer", async () => {
        if (!confirm(`Supprimer « ${fichier.name} » ?`)) return;
        await serveur(`/files/${fichier.id}`, "DELETE");
        afficher("Fichier supprimé.");
        await lister();
      }),
    );
    ligne.append(nom, infos, actions);
    return ligne;
  }));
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
      afficher(`Envoi : ${pourcent} %. Garde cette page ouverte.`);
    };
    requete.onload = () => (requete.status < 300 ? resolve() : echec());
    requete.onerror = requete.onabort = echec;
    requete.send(fichier);
  });
}

async function envoyer(fichier) {
  if (!fichier.size) throw new Error("Ce fichier est vide.");
  if (fichier.size > 2 * GO) throw new Error("Ce fichier dépasse 2 Go.");
  if (fichier.type.startsWith("video/")) {
    const secondes = await duree(fichier);
    if (secondes !== null && (secondes < 15 || secondes > 30 * 60)) {
      throw new Error("La vidéo doit durer entre 15 secondes et 30 minutes.");
    }
  }
  afficher("Préparation de l'envoi…");
  const envoi = await serveur("/uploads", "POST", { name: fichier.name.slice(-255), size: fichier.size, mime: fichier.type });
  try {
    el("progression").value = 0;
    el("progression").hidden = false;
    await transferer(envoi.upload_url, fichier, envoi.content_type);
    await serveur(`/files/${envoi.id}/complete`, "POST");
  } catch (erreur) {
    await serveur(`/files/${envoi.id}`, "DELETE").catch(() => {});
    throw erreur;
  }
  afficher("Fichier envoyé.");
  await lister();
}

el("fichier").addEventListener("change", async (event) => {
  const champ = event.target;
  const fichier = champ.files[0];
  if (!fichier) return;
  champ.disabled = true;
  try { await envoyer(fichier); } catch (erreur) { afficher(erreur.message); }
  el("progression").hidden = true;
  champ.value = "";
  champ.disabled = false;
});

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
  await lister();
}

el("deconnexion").addEventListener("click", async () => {
  await client?.auth.signOut({ scope: "local" });
  location.replace("index.html");
});

ouvrirDepot();
