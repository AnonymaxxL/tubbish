// Page ouverte depuis un lien partagé
const lien = new URLSearchParams(location.search).get("lien") || "";

async function ouvrirLien() {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(lien)) throw new Error("Ce lien n'est pas valable.");
    const fichier = await serveur(`/shared/${lien}`);
    const jours = Math.ceil((new Date(fichier.expires_at) - Date.now()) / 86400000);
    el("nom").textContent = fichier.name;
    el("infos").textContent = `${taille(fichier.size)} · expire dans ${jours} jour${jours > 1 ? "s" : ""} au plus`;
    el("contenu").hidden = false;
    afficher("");

    const session = client && (await client.auth.getSession()).data.session;
    if (session) {
      el("telecharger").hidden = false;
    } else {
      el("connexion").href = `connexion.html?lien=${lien}`;
      el("inscription").href = `connexion.html?mode=inscription&lien=${lien}`;
      el("connexion").hidden = el("inscription").hidden = false;
    }
  } catch (erreur) {
    afficher(erreur.message);
  }
}

el("telecharger").addEventListener("click", async () => {
  el("telecharger").disabled = true;
  try {
    const { url } = await serveur(`/shared/${lien}/download`);
    afficher("");
    location.assign(url);
  } catch (erreur) {
    afficher(erreur.message);
  }
  el("telecharger").disabled = false;
});

ouvrirLien();
