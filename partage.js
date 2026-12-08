// Page ouverte depuis un lien partagé
const lien = new URLSearchParams(location.search).get("lien") || "";

async function ouvrirLien() {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(lien)) throw new Error(t("Ce lien n'est pas valable."));
    const fichier = await serveur(`/shared/${lien}`);
    const jours = Math.ceil((new Date(fichier.expires_at) - Date.now()) / 86400000);
    el("nom").textContent = fichier.name;
    const heures = Math.ceil((new Date(fichier.expires_at) - Date.now()) / 3600000);
    const reste = jours >= 2 ? t("{n} jours", { n: jours }) : heures > 1 ? t("{n} heures", { n: heures }) : t("moins d'une heure");
    el("infos").textContent = t("{taille} · expire dans {reste} au plus", { taille: taille(fichier.size), reste })
      + (fichier.remaining != null ? " · " + t("{n} téléchargement restant|{n} téléchargements restants", { n: fichier.remaining }) : "");
    el("mdp-bloc").hidden = !fichier.protected;
    preparerSignalement(fichier.name);
    el("contenu").hidden = false;
    afficherSurPage("");

    const session = client && (await client.auth.getSession()).data.session;
    if (session) {
      el("telecharger").hidden = false;
    } else {
      el("connexion").href = `connexion.html?lien=${lien}`;
      el("inscription").href = `connexion.html?mode=inscription&lien=${lien}`;
      el("connexion").hidden = el("inscription").hidden = false;
    }
  } catch (erreur) {
    afficherSurPage(erreur.message);
  }
}

// Le signalement part par e-mail, avec les informations utiles déjà remplies
function preparerSignalement(nom) {
  const sujet = t("Signalement d'un fichier sur Tubbish");
  const texte = [
    t("Lien : {adresse}", { adresse: new URL(`partage.html?lien=${lien}`, location.href).href }),
    t("Fichier : {nom}", { nom }),
    "",
    t("Pourquoi ce contenu est illégal ou contraire aux règles :"),
    "",
    "",
    t("Mon nom (facultatif pour un contenu pédocriminel) :"),
    "",
    t("Je confirme faire ce signalement de bonne foi."),
  ].join("\r\n");
  el("signaler").href = `mailto:rolandagbolan04@gmail.com?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(texte)}`;
}

el("telecharger").addEventListener("click", async () => {
  el("telecharger").disabled = true;
  try {
    if (!el("mdp-bloc").hidden && !el("mdp").value) throw new Error(t("Entre le mot de passe du lien."));
    const { url } = await serveur(`/shared/${lien}/download`, "POST", { mot_de_passe: el("mdp").value });
    afficherSurPage("");
    location.assign(url);
  } catch (erreur) {
    afficherSurPage(erreur.message);
  }
  el("telecharger").disabled = false;
});

ouvrirLien();
