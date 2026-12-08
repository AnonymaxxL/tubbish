// Page publique : envoyer des fichiers à quelqu'un sans avoir de compte
const lien = new URLSearchParams(location.search).get("lien") || "";
let limite = 0;

function envoyerVersB2(url, fichier, type, progression) {
  return new Promise((resolve, reject) => {
    const requete = new XMLHttpRequest();
    requete.open("PUT", url);
    requete.setRequestHeader("Content-Type", type);
    requete.upload.onprogress = (e) => e.lengthComputable && progression(e.loaded / e.total);
    requete.onload = () => (requete.status >= 200 && requete.status < 300 ? resolve() : reject(new Error(t("L'envoi a échoué."))));
    requete.onerror = () => reject(new Error(t("Connexion interrompue.")));
    requete.send(fichier);
  });
}

async function envoyer(fichier, etat) {
  if (fichier.size > limite) throw new Error(t("Dépasse {taille}.", { taille: taille(limite) }));
  if (fichier.size === 0) throw new Error(t("Fichier vide."));
  const type = fichier.type || "application/octet-stream";
  const envoi = await serveur(`/drops/${lien}/uploads`, "POST", {
    name: fichier.name, size: fichier.size, mime: type, sender: el("expediteur").value.trim(),
  });
  let derniere;
  for (let essai = 1; essai <= 3; essai++) {
    try {
      await envoyerVersB2(envoi.upload_url, fichier, envoi.content_type, (p) => { etat.textContent = `${Math.round(p * 100)} %`; });
      derniere = null;
      break;
    } catch (erreur) {
      derniere = erreur;
      etat.textContent = t("Nouvel essai…");
      await new Promise((r) => setTimeout(r, 1500 * essai));
    }
  }
  if (derniere) throw derniere;
  await serveur(`/drops/${lien}/files/${envoi.id}/complete`, "POST");
}

async function envoyerTout(fichiers) {
  el("choisir").disabled = true;
  for (const fichier of fichiers) {
    const ligne = document.createElement("li");
    const nom = document.createElement("span");
    nom.textContent = `${fichier.name} · ${taille(fichier.size)}`;
    const etat = document.createElement("strong");
    etat.textContent = t("En attente…");
    ligne.append(nom, etat);
    el("envois").prepend(ligne);
    try {
      await envoyer(fichier, etat);
      etat.textContent = t("Envoyé ✓");
      ligne.className = "ok";
    } catch (erreur) {
      etat.textContent = erreur.message;
      ligne.className = "erreur";
    }
  }
  el("choisir").disabled = false;
}

// On prévient si la personne quitte la page pendant un envoi
window.addEventListener("beforeunload", (e) => { if (el("choisir").disabled) e.preventDefault(); });

async function demarrer() {
  try {
    const depot = await serveur(`/drops/${lien}`);
    limite = depot.max_file;
    if (depot.title) el("titre").textContent = depot.title;
    el("limites").textContent = t("{taille} maximum par fichier.", { taille: taille(limite) });
    el("message").hidden = true;
    el("contenu").hidden = false;
  } catch (erreur) {
    el("message").textContent = lien ? erreur.message : t("Ce lien n'est pas complet.");
  }
}

el("choisir").addEventListener("click", () => el("fichiers").click());
el("fichiers").addEventListener("change", (e) => {
  const fichiers = [...e.target.files];
  e.target.value = "";
  if (fichiers.length) envoyerTout(fichiers);
});
demarrer();
