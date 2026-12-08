// Textes et liens envoyés d'un appareil à l'autre
const textes = { actif: false, liste: [] };

const estUnLien = (texte) => /^https?:\/\/\S+$/i.test(texte.trim());

// Les textes sont rangés dans la même liste que les fichiers
function enFichier(x) {
  const premiere = x.body.split("\n").find((ligne) => ligne.trim()) || "";
  return {
    kind: "texte", id: x.id, body: x.body, created_at: x.created_at, expires_at: x.expires_at,
    from_device: x.from_device, to_device: x.to_device, size: x.body.length,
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
    afficher(t("Texte copié."));
  } catch {
    prompt(t("Copie ce texte :"), texte);
  }
}

function ligneTexte(x) {
  const jours = Math.ceil((new Date(x.expires_at) - Date.now()) / 86400000);
  const ligne = document.createElement("li");
  const tete = document.createElement("div");
  tete.className = "ligne-fichier";
  const vignette = document.createElement("div");
  vignette.className = "vignette";
  vignette.textContent = estUnLien(x.body) ? "LIEN" : "TXT";
  const bloc = document.createElement("div");
  bloc.className = "texte-fichier";
  const corps = document.createElement("p");
  corps.className = "texte-corps";
  corps.textContent = x.body;
  const infos = document.createElement("span");
  infos.textContent = t("Texte · expire dans {n} jour au plus|Texte · expire dans {n} jours au plus", { n: jours });
  bloc.append(corps, infos);
  const de = nomAppareil(x.from_device);
  if (x.from_device && x.from_device !== appareils.moi && de) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = t("Reçu de {de}", { de });
    bloc.append(badge);
  } else if (x.to_device) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = t("Seulement sur cet appareil");
    bloc.append(badge);
  }
  tete.append(vignette, bloc);

  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(
    bouton(t("Copier"), () => copierTexte(x.body)),
    ...(estUnLien(x.body) ? [bouton(t("Ouvrir"), () => window.open(x.body.trim(), "_blank", "noopener,noreferrer"))] : []),
    ...(x.body.length > 160 || x.body.includes("\n") ? [bouton(t("Tout afficher"), (b) => {
      const ouvert = corps.classList.toggle("ouvert");
      b.textContent = ouvert ? t("Réduire") : t("Tout afficher");
    })] : []),
    bouton(t("Supprimer"), async () => {
      if (!confirm(t("Supprimer ce texte ?"))) return;
      await serveur(`/texts/${x.id}`, "DELETE");
      afficher(t("Texte supprimé."));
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
      afficher(cible ? t("Texte envoyé.") : t("Texte enregistré."));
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
