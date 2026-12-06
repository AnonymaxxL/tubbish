// Dépôt public : un lien où n'importe qui peut t'envoyer des fichiers sans compte
const DUREES_DEPOT = [["", "Jamais"], ["24", "24 heures"], ["168", "7 jours"], ["720", "30 jours"]];
const TAILLES_DEPOT = [["25", "25 Mo"], ["100", "100 Mo"], ["500", "500 Mo"]];

const adresseDuDepot = (token) => new URL(`deposer.html?lien=${token}`, location.href).href;

async function ouvrirDepot() {
  const fenetre = el("depot-dialogue");
  if (!fenetre.showModal) return;
  let etat;
  try {
    etat = await serveur("/drop");
  } catch (erreur) {
    return afficher(erreur.message);
  }
  let nouveau = false;
  const existe = etat.exists;
  el("depot-adresse-bloc").hidden = !existe;
  el("depot-adresse").value = existe ? adresseDuDepot(etat.token) : "";
  el("depot-actif-bloc").hidden = !existe;
  el("depot-actif").checked = existe ? etat.active : true;
  el("depot-titre").value = existe ? etat.title : "";
  remplir(el("depot-taille"), TAILLES_DEPOT, String(existe ? etat.max_file_mb : 100),
    existe && !TAILLES_DEPOT.some(([v]) => v === String(etat.max_file_mb)) ? [String(etat.max_file_mb), `${etat.max_file_mb} Mo`] : null);
  const fin = existe && etat.expires_at && new Date(etat.expires_at) > new Date() ? etat.expires_at : null;
  remplir(el("depot-duree"), DUREES_DEPOT, fin ? "garder" : "",
    fin ? ["garder", `Expire le ${new Date(fin).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`] : null);
  el("depot-recus").textContent = existe
    ? (etat.received ? `${etat.received} fichier${etat.received > 1 ? "s" : ""} reçu${etat.received > 1 ? "s" : ""} encore présent${etat.received > 1 ? "s" : ""}.` : "Aucun fichier reçu pour l'instant.")
    : "";
  el("depot-nouveau").hidden = !existe;
  el("depot-nouveau").textContent = "Créer un nouveau lien";
  el("depot-nouveau").onclick = () => {
    nouveau = !nouveau;
    el("depot-nouveau").textContent = nouveau ? "Garder le lien actuel" : "Créer un nouveau lien";
    el("depot-nouveau-aide").hidden = !nouveau;
  };
  el("depot-nouveau-aide").hidden = true;
  el("depot-ok").textContent = existe ? "Enregistrer et copier le lien" : "Activer et copier le lien";
  el("depot-copier").onclick = () => copierLien(el("depot-adresse").value);
  el("depot-fermer").onclick = () => fenetre.close();
  el("depot-ok").onclick = async () => {
    el("depot-ok").disabled = true;
    try {
      const corps = {
        active: existe ? el("depot-actif").checked : true,
        title: el("depot-titre").value.trim(),
        max_file_mb: Number(el("depot-taille").value),
        nouveau_lien: nouveau,
      };
      const duree = el("depot-duree").value;
      if (duree !== "garder") corps.duree_heures = duree ? Number(duree) : null;
      const sauve = await serveur("/drop", "POST", corps);
      fenetre.close();
      if (sauve.active) await copierLien(adresseDuDepot(sauve.token));
      else afficher("Le dépôt est désactivé : plus personne ne peut t'envoyer de fichier.");
    } catch (erreur) {
      afficher(erreur.message);
    }
    el("depot-ok").disabled = false;
  };
  fenetre.showModal();
}

// Menu du compte (en haut à droite) : les actions rares y sont rangées
const menu = el("menu");
function fermerMenu() {
  menu.hidden = true;
  el("menu-ouvrir").setAttribute("aria-expanded", "false");
}
el("menu-ouvrir").addEventListener("click", (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
  el("menu-ouvrir").setAttribute("aria-expanded", String(!menu.hidden));
});
document.addEventListener("click", (e) => { if (!menu.contains(e.target)) fermerMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fermerMenu(); });
menu.addEventListener("click", fermerMenu);
el("depot-ouvrir").addEventListener("click", ouvrirDepot);
