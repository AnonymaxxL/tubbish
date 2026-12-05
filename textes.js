// Textes et liens envoyés d'un appareil à l'autre
const textes = { actif: false, liste: [] };

const estUnLien = (texte) => /^https?:\/\/\S+$/i.test(texte.trim());

// Les textes sont rangés dans la même liste que les fichiers
function enFichier(t) {
  const premiere = t.body.split("\n").find((ligne) => ligne.trim()) || "";
  return {
    kind: "texte", id: t.id, body: t.body, created_at: t.created_at, expires_at: t.expires_at,
    from_device: t.from_device, to_device: t.to_device, size: t.body.length,
    name: premiere.trim().slice(0, 80),
  };
}

async function lireTextes() {
  try {
    const lecture = await client.from("texts").select("id, body, from_device, to_device, created_at, expires_at")
      .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false });
    if (lecture.error || !Array.isArray(lecture.data)) throw lecture.error || new Error("réponse inattendue");
    textes.actif = true;
    textes.liste = lecture.data.map(enFichier);
  } catch {
    textes.actif = false; // textes.sql pas encore lancé : le bouton reste caché
    textes.liste = [];
  }
  return textes.liste;
}

async function copierTexte(texte) {
  try {
    await navigator.clipboard.writeText(texte);
    afficher("Texte copié.");
  } catch {
    prompt("Copie ce texte :", texte);
  }
}

function ligneTexte(t) {
  const jours = Math.ceil((new Date(t.expires_at) - Date.now()) / 86400000);
  const ligne = document.createElement("li");
  const tete = document.createElement("div");
  tete.className = "ligne-fichier";
  const vignette = document.createElement("div");
  vignette.className = "vignette";
  vignette.textContent = estUnLien(t.body) ? "LIEN" : "TXT";
  const bloc = document.createElement("div");
  bloc.className = "texte-fichier";
  const corps = document.createElement("p");
  corps.className = "texte-corps";
  corps.textContent = t.body;
  const infos = document.createElement("span");
  infos.textContent = `Texte · expire dans ${jours} jour${jours > 1 ? "s" : ""} au plus`;
  bloc.append(corps, infos);
  const de = nomAppareil(t.from_device);
  if (t.from_device && t.from_device !== appareils.moi && de) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = `Reçu de ${de}`;
    bloc.append(badge);
  } else if (t.to_device) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = "Seulement sur cet appareil";
    bloc.append(badge);
  }
  tete.append(vignette, bloc);

  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(
    bouton("Copier", () => copierTexte(t.body)),
    ...(estUnLien(t.body) ? [bouton("Ouvrir", () => window.open(t.body.trim(), "_blank", "noopener,noreferrer"))] : []),
    ...(t.body.length > 160 || t.body.includes("\n") ? [bouton("Tout afficher", (b) => {
      const ouvert = corps.classList.toggle("ouvert");
      b.textContent = ouvert ? "Réduire" : "Tout afficher";
    })] : []),
    bouton("Supprimer", async () => {
      if (!confirm("Supprimer ce texte ?")) return;
      await serveur(`/texts/${t.id}`, "DELETE");
      afficher("Texte supprimé.");
      await lister();
    }),
  );
  ligne.append(tete, actions);
  return ligne;
}

// Fenêtre d'écriture : l'appareil est choisi avant, comme pour un fichier
async function ecrireTexte() {
  if (!(await demanderDestination())) return;
  const fenetre = el("texte-dialogue");
  const zone = el("texte-zone");
  const envoi = el("texte-ok");
  const compteur = el("texte-compteur");
  const cible = destination;
  zone.value = "";
  compteur.textContent = "";
  envoi.disabled = true;
  zone.oninput = () => {
    envoi.disabled = !zone.value.trim();
    compteur.textContent = zone.value.length > 4500 ? `${zone.value.length} / 5000` : "";
  };
  el("texte-annuler").onclick = () => fenetre.close();
  envoi.onclick = async () => {
    envoi.disabled = true;
    try {
      await serveur("/texts", "POST", {
        body: zone.value, from_device: appareils.moi || null, to_device: cible || null,
      });
      fenetre.close();
      afficher(cible ? "Texte envoyé." : "Texte enregistré.");
      await lister();
    } catch (erreur) {
      afficher(erreur.message);
      envoi.disabled = !zone.value.trim();
    }
  };
  fenetre.showModal();
  zone.focus();
}

el("texte-ouvrir").addEventListener("click", ecrireTexte);
