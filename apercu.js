// Aperçu des fichiers : petites images dans la liste, et visionneuse plein écran
const apercuPossible = (mime) => {
  mime = (mime || "").toLowerCase();
  if (mime === "image/svg+xml") return false;
  return /^(image|video|audio)\//.test(mime) || mime === "application/pdf";
};

function etiquette(fichier) {
  const point = fichier.name.lastIndexOf(".");
  const ext = point > 0 ? fichier.name.slice(point + 1, point + 5).toUpperCase() : "";
  return ext || t("FICHIER").slice(0, 4);
}

// Adresses des vignettes, demandées une seule fois par version de la liste
let urlsVignettes = {};

async function chargerVignettes() {
  try { urlsVignettes = await serveur("/previews"); } catch { return; }
  poserVignettes();
}

// Met les petites images dans les vignettes qui n'en ont pas encore
function poserVignettes() {
  document.querySelectorAll("#liste [data-fichier]").forEach((vignette) => {
    const url = urlsVignettes[vignette.dataset.fichier];
    if (!url || vignette.querySelector("img, video")) return;
    let media;
    if (vignette.dataset.mime.startsWith("video/")) {
      media = document.createElement("video");
      media.muted = true;
      media.playsInline = true;
      media.preload = "metadata";
      media.src = `${url}#t=0.5`;
    } else {
      media = new Image();
      media.alt = "";
      media.src = url;
    }
    media.addEventListener("error", () => media.remove());
    vignette.append(media);
  });
}

async function ouvrirApercu(fichier) {
  const { url, mime } = await serveur(`/files/${fichier.id}/preview`);
  let media;
  if (mime.startsWith("image/")) {
    media = new Image();
    media.alt = fichier.name;
  } else if (mime.startsWith("video/") || mime.startsWith("audio/")) {
    media = document.createElement(mime.startsWith("video/") ? "video" : "audio");
    media.controls = true;
    media.playsInline = true;
    media.preload = "metadata";
  } else {
    media = document.createElement("a");
    media.className = "button";
    media.href = url;
    media.target = "_blank";
    media.rel = "noopener";
    media.textContent = t("Ouvrir le PDF");
  }
  if (media.tagName !== "A") media.src = url;
  el("visionneuse-titre").textContent = fichier.name;
  el("visionneuse-contenu").replaceChildren(media);
  el("visionneuse").hidden = false;
  document.body.classList.add("camera-ouverte");
  afficher("");
}

function fermerApercu() {
  el("visionneuse-contenu").replaceChildren(); // coupe aussi la lecture
  el("visionneuse").hidden = true;
  document.body.classList.remove("camera-ouverte");
}

el("visionneuse-fermer").addEventListener("click", fermerApercu);
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !el("visionneuse").hidden) fermerApercu(); });
