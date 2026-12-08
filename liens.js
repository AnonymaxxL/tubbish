// Fenêtre « Partager » : crée le lien et règle ses options (durée, limite, mot de passe)
const DUREES = [["", "Jusqu'à la suppression du fichier"], ["1", "1 heure"], ["24", "24 heures"], ["72", "3 jours"]];
const LIMITES = [["", "Illimité"], ["1", "1 téléchargement"], ["5", "5 téléchargements"], ["10", "10 téléchargements"], ["50", "50 téléchargements"], ["100", "100 téléchargements"]];

function adresseDuLien(token) {
  return new URL(`partage.html?lien=${token}`, location.href).href;
}

async function copierLien(adresse) {
  try {
    await navigator.clipboard.writeText(adresse);
    afficher(t("Lien copié. Colle-le dans un message pour l'envoyer."));
  } catch {
    prompt(t("Copie ce lien :"), adresse);
  }
}

function remplirChoix(select, choix, valeur, extra) {
  select.replaceChildren(...[...(extra ? [extra] : []), ...choix].map(([v, libelle]) => new Option(traduireTexte(libelle), v)));
  select.value = valeur;
}

function ouvrirPartage(fichier) {
  const fenetre = el("lien-dialogue");
  if (!fenetre.showModal) return;
  const reglages = "share_protected" in fichier; // faux tant que liens.sql n'a pas été lancé
  const partage = !!fichier.share_token;
  const fin = fichier.share_expires_at && new Date(fichier.share_expires_at) > new Date() ? fichier.share_expires_at : null;
  let retirer = false;

  el("lien-titre").textContent = t("Partager « {nom} »", { nom: fichier.name });
  el("lien-reglages").hidden = !reglages;
  el("lien-adresse-bloc").hidden = !partage;
  el("lien-qr-zone").hidden = !partage;
  el("lien-adresse").value = partage ? adresseDuLien(fichier.share_token) : "";
  el("lien-qr-bloc").hidden = true;
  el("lien-qr-bouton").textContent = t("Code QR");

  remplirChoix(el("lien-duree"), DUREES, fin ? "garder" : "",
    fin ? ["garder", t("Expire le {date}", { date: new Date(fin).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })] : null);
  const max = fichier.share_max_downloads ? String(fichier.share_max_downloads) : "";
  remplirChoix(el("lien-limite"), LIMITES, max,
    max && !LIMITES.some(([v]) => v === max) ? [max, "{n} téléchargements".replace("{n}", max)] : null);
  if (partage && max) el("lien-limite").title = t("{n} déjà fait|{n} déjà faits", { n: fichier.share_downloads || 0 });

  const mdp = el("lien-mdp");
  mdp.value = "";
  mdp.placeholder = fichier.share_protected ? t("Mot de passe défini — laisse vide pour le garder") : t("Aucun (facultatif)");
  el("lien-mdp-retirer").hidden = !fichier.share_protected;
  el("lien-mdp-retirer").textContent = t("Retirer le mot de passe");
  el("lien-mdp-retirer").onclick = () => {
    retirer = !retirer;
    mdp.disabled = retirer;
    mdp.value = "";
    el("lien-mdp-retirer").textContent = retirer ? t("Garder le mot de passe") : t("Retirer le mot de passe");
    mdp.placeholder = retirer ? t("Le mot de passe sera retiré") : t("Mot de passe défini — laisse vide pour le garder");
  };
  mdp.disabled = false;

  const principal = el("lien-ok");
  principal.textContent = partage ? t("Enregistrer et copier le lien") : t("Créer et copier le lien");
  el("lien-arreter").hidden = !partage;

  el("lien-copier").onclick = () => copierLien(el("lien-adresse").value);
  el("lien-fermer").onclick = () => fenetre.close();
  el("lien-arreter").onclick = async () => {
    fenetre.close();
    try {
      await serveur(`/files/${fichier.id}/share`, "DELETE");
      afficher(t("Le lien ne fonctionne plus."));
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

// Code QR du lien : dessiné sur la page, rien n'est envoyé à un service extérieur
function dessinerQr(adresse) {
  const qr = qrcode(0, "M");
  qr.addData(adresse);
  qr.make();
  const n = qr.getModuleCount(), cote = 8, marge = 4;
  const toile = el("lien-qr");
  toile.width = toile.height = (n + marge * 2) * cote;
  const c = toile.getContext("2d");
  c.fillStyle = "#fff";
  c.fillRect(0, 0, toile.width, toile.height);
  c.fillStyle = "#000";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) c.fillRect((x + marge) * cote, (y + marge) * cote, cote, cote);
}

function basculerQr() {
  const bloc = el("lien-qr-bloc");
  bloc.hidden = !bloc.hidden;
  el("lien-qr-bouton").textContent = bloc.hidden ? t("Code QR") : t("Masquer le code QR");
  if (!bloc.hidden) dessinerQr(el("lien-adresse").value);
}

el("lien-qr-bouton").addEventListener("click", basculerQr);
el("lien-qr-enregistrer").addEventListener("click", () => {
  el("lien-qr").toBlob((blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "tubbish-code-qr.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
});
