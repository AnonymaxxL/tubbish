// Dossiers, filtres et recherche
const dossiers = { actif: false, liste: [] };
const TYPES = [["tout", "Tout"], ["images", "Images"], ["videos", "Vidéos"], ["autres", "Autres"]];
const vue = { filtre: "tout", recherche: "" }; // filtre : un type, ou l'identifiant d'un dossier

const sansAccent = (texte) => texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Le dossier actuellement ouvert, s'il y en a un
const dossierOuvert = () => dossiers.liste.find((d) => d.id === vue.filtre) || null;

function typeDe(fichier) {
  const mime = fichier.mime || "";
  if (mime.startsWith("image/")) return "images";
  if (mime.startsWith("video/")) return "videos";
  return "autres";
}

function correspond(fichier) {
  if (vue.filtre !== "tout") {
    if (TYPES.some(([id]) => id === vue.filtre)) { if (typeDe(fichier) !== vue.filtre) return false; }
    else if (fichier.folder_id !== vue.filtre) return false;
  }
  const mot = sansAccent(vue.recherche.trim());
  return !mot || sansAccent(fichier.name).includes(mot);
}

async function chargerDossiers() {
  try {
    const lecture = await client.from("folders").select("id, name").order("name");
    if (lecture.error || !Array.isArray(lecture.data)) throw lecture.error || new Error("réponse inattendue");
    dossiers.liste = lecture.data;
    dossiers.actif = true;
  } catch {
    dossiers.actif = false;
    dossiers.liste = [];
  }
  if (!TYPES.some(([id]) => id === vue.filtre) && !dossierOuvert()) vue.filtre = "tout";
  dessinerFiltres();
}

function choisirFiltre(filtre) {
  vue.filtre = filtre;
  dessinerFiltres();
  dessiner();
}

function dessinerFiltres() {
  const puce = (texte, filtre, classe = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = texte;
    b.className = classe;
    b.setAttribute("aria-pressed", String(vue.filtre === filtre));
    b.addEventListener("click", () => choisirFiltre(filtre));
    return b;
  };
  const nouveau = document.createElement("button");
  nouveau.type = "button";
  nouveau.className = "nouveau";
  nouveau.textContent = "+ Dossier";
  nouveau.addEventListener("click", async () => { const d = await creerDossier(); if (d) choisirFiltre(d.id); });
  el("filtres").replaceChildren(
    ...TYPES.map(([id, nom]) => puce(nom, id)),
    ...dossiers.liste.map((d) => puce(d.name, d.id)),
    ...(dossiers.actif ? [nouveau] : []),
  );

  // Renommer ou supprimer le dossier ouvert
  const ouvert = dossierOuvert();
  const actions = el("dossier-actions");
  actions.hidden = !ouvert;
  if (ouvert) {
    const nom = document.createElement("strong");
    nom.textContent = `Dossier « ${ouvert.name} »`;
    actions.replaceChildren(
      nom,
      bouton("Renommer", () => renommerDossier(ouvert)),
      bouton("Supprimer", () => supprimerDossier(ouvert)),
    );
    for (const b of actions.querySelectorAll("button")) b.className = "link-button";
  }
}

// Affiche la recherche et les filtres dès qu'il y a de quoi filtrer
function afficherOutils(total, affiches) {
  el("outils").hidden = total === 0 && dossiers.liste.length === 0;
  const message = el("aucun");
  message.hidden = total === 0 || affiches > 0;
  if (!message.hidden) {
    message.textContent = vue.recherche.trim()
      ? "Aucun fichier ne correspond à ta recherche."
      : dossierOuvert()
        ? "Ce dossier est vide. Utilise « Déplacer » sur un fichier pour le ranger ici."
        : "Aucun fichier de ce type.";
  }
}

async function creerDossier() {
  const nom = (prompt("Nom du nouveau dossier :") || "").trim().slice(0, 40);
  if (!nom) return null;
  try {
    const dossier = await serveur("/folders", "POST", { name: nom });
    await chargerDossiers();
    return dossier;
  } catch (erreur) {
    afficher(erreur.message);
    return null;
  }
}

async function renommerDossier(dossier) {
  const nom = (prompt("Nouveau nom du dossier :", dossier.name) || "").trim().slice(0, 40);
  if (!nom || nom === dossier.name) return;
  try {
    await serveur(`/folders/${dossier.id}/rename`, "POST", { name: nom });
    await chargerDossiers();
  } catch (erreur) {
    afficher(erreur.message);
  }
}

async function supprimerDossier(dossier) {
  if (!confirm(`Supprimer le dossier « ${dossier.name} » ? Ses fichiers sont conservés.`)) return;
  try {
    await serveur(`/folders/${dossier.id}`, "DELETE");
    vue.filtre = "tout";
    await chargerDossiers();
    await lister();
    afficher("Dossier supprimé. Ses fichiers sont toujours là.");
  } catch (erreur) {
    afficher(erreur.message);
  }
}

// Fenêtre « Déplacer vers »
function deplacerFichier(fichier) {
  const fenetre = el("dossier-dialogue");
  if (!fenetre.showModal) return;
  const choix = el("dossier-choix");
  let coche = fichier.folder_id || "";

  const afficherChoix = () => {
    const ligne = (valeur, texte) => {
      const l = document.createElement("div");
      const e = document.createElement("label");
      const i = document.createElement("input");
      l.className = "destination-ligne";
      i.type = "radio";
      i.name = "dossier";
      i.value = valeur;
      i.checked = valeur === coche;
      i.addEventListener("change", () => { coche = valeur; });
      e.append(i, texte);
      l.append(e);
      return l;
    };
    choix.replaceChildren(ligne("", "Aucun dossier"), ...dossiers.liste.map((d) => ligne(d.id, d.name)));
  };
  afficherChoix();

  el("dossier-nouveau").onclick = async () => {
    const dossier = await creerDossier();
    if (dossier) { coche = dossier.id; afficherChoix(); }
  };
  el("dossier-annuler").onclick = () => fenetre.close();
  el("dossier-ok").onclick = async () => {
    fenetre.close();
    if (coche === (fichier.folder_id || "")) return;
    try {
      await serveur(`/files/${fichier.id}/folder`, "POST", { folder_id: coche || null });
      await lister();
      const dossier = dossiers.liste.find((d) => d.id === coche);
      afficher(dossier ? `Rangé dans « ${dossier.name} ».` : "Retiré du dossier.");
    } catch (erreur) {
      afficher(erreur.message);
    }
  };
  fenetre.showModal();
}

el("recherche").addEventListener("input", (event) => {
  vue.recherche = event.target.value;
  dessiner();
});
