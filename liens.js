// Fenêtre « Partager » : crée le lien et règle ses options (durée, limite, mot de passe)
const DUREES = [["", "Jusqu'à la suppression du fichier"], ["1", "1 heure"], ["24", "24 heures"], ["72", "3 jours"]];
const LIMITES = [["", "Illimité"], ["1", "1 téléchargement"], ["5", "5 téléchargements"], ["10", "10 téléchargements"], ["50", "50 téléchargements"], ["100", "100 téléchargements"]];

function adresseDuLien(token) {
  return new URL(`partage.html?lien=${token}`, location.href).href;
}

async function copierLien(adresse) {
  try {
    await navigator.clipboard.writeText(adresse);
    afficher("Lien copié. Colle-le dans un message pour l'envoyer.");
  } catch {
    prompt("Copie ce lien :", adresse);
  }
}

function remplir(select, choix, valeur, extra) {
  select.replaceChildren(...[...(extra ? [extra] : []), ...choix].map(([v, t]) => new Option(t, v)));
  select.value = valeur;
}

function ouvrirPartage(fichier) {
  const fenetre = el("lien-dialogue");
  if (!fenetre.showModal) return;
  const reglages = "share_protected" in fichier; // faux tant que liens.sql n'a pas été lancé
  const partage = !!fichier.share_token;
  const fin = fichier.share_expires_at && new Date(fichier.share_expires_at) > new Date() ? fichier.share_expires_at : null;
  let retirer = false;

  el("lien-titre").textContent = `Partager « ${fichier.name} »`;
  el("lien-reglages").hidden = !reglages;
  el("lien-adresse-bloc").hidden = !partage;
  el("lien-adresse").value = partage ? adresseDuLien(fichier.share_token) : "";

  remplir(el("lien-duree"), DUREES, fin ? "garder" : "",
    fin ? ["garder", `Expire le ${new Date(fin).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`] : null);
  const max = fichier.share_max_downloads ? String(fichier.share_max_downloads) : "";
  remplir(el("lien-limite"), LIMITES, max,
    max && !LIMITES.some(([v]) => v === max) ? [max, `${max} téléchargements`] : null);
  if (partage && max) el("lien-limite").title = `${fichier.share_downloads || 0} déjà fait${(fichier.share_downloads || 0) > 1 ? "s" : ""}`;

  const mdp = el("lien-mdp");
  mdp.value = "";
  mdp.placeholder = fichier.share_protected ? "Mot de passe défini — laisse vide pour le garder" : "Aucun (facultatif)";
  el("lien-mdp-retirer").hidden = !fichier.share_protected;
  el("lien-mdp-retirer").textContent = "Retirer le mot de passe";
  el("lien-mdp-retirer").onclick = () => {
    retirer = !retirer;
    mdp.disabled = retirer;
    mdp.value = "";
    el("lien-mdp-retirer").textContent = retirer ? "Garder le mot de passe" : "Retirer le mot de passe";
    mdp.placeholder = retirer ? "Le mot de passe sera retiré" : "Mot de passe défini — laisse vide pour le garder";
  };
  mdp.disabled = false;

  const principal = el("lien-ok");
  principal.textContent = partage ? "Enregistrer et copier le lien" : "Créer et copier le lien";
  el("lien-arreter").hidden = !partage;

  el("lien-copier").onclick = () => copierLien(el("lien-adresse").value);
  el("lien-fermer").onclick = () => fenetre.close();
  el("lien-arreter").onclick = async () => {
    fenetre.close();
    try {
      await serveur(`/files/${fichier.id}/share`, "DELETE");
      afficher("Le lien ne fonctionne plus.");
      await lister();
    } catch (erreur) { afficher(erreur.message); }
  };
  principal.onclick = async () => {
    principal.disabled = true;
    try {
      let corps;
      if (reglages) {
        corps = {};
        const duree = el("lien-duree").value;
        if (duree !== "garder") corps.duree_heures = duree ? Number(duree) : null;
        corps.max_telechargements = el("lien-limite").value ? Number(el("lien-limite").value) : null;
        if (retirer) corps.mot_de_passe = "";
        else if (mdp.value.trim()) corps.mot_de_passe = mdp.value.trim();
      }
      const etat = await serveur(`/files/${fichier.id}/share`, "POST", corps);
      fenetre.close();
      await lister();
      await copierLien(adresseDuLien(etat.token));
    } catch (erreur) {
      afficher(erreur.message);
    }
    principal.disabled = false;
  };
  fenetre.showModal();
}
