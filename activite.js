// Statistiques et historique du compte
const GENRES = {
  envoi: "Envoyé",
  partage: "Lien créé",
  telechargement: "Téléchargé",
  depot: "Reçu",
  texte: "Texte",
};

function quand(date) {
  const d = new Date(date);
  const heure = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const jours = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (jours === 0) return `Aujourd'hui à ${heure}`;
  if (jours === 1) return `Hier à ${heure}`;
  return `${d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} à ${heure}`;
}

function ligne(titre, detail, droite) {
  const li = document.createElement("li");
  const gauche = document.createElement("div");
  const t = document.createElement("strong");
  t.textContent = titre;
  const p = document.createElement("span");
  p.textContent = detail;
  gauche.append(t, p);
  li.append(gauche);
  if (droite) {
    const d = document.createElement("span");
    d.className = "droite";
    d.textContent = droite;
    li.append(d);
  }
  return li;
}

function phraseHistorique(e) {
  const fichier = e.name ? `« ${e.name} »` : "";
  switch (e.kind) {
    case "envoi": return [`${fichier} envoyé`, e.size ? taille(e.size) : ""];
    case "partage": return [`Lien créé pour ${fichier}`, ""];
    case "telechargement": return [`${fichier} téléchargé`, e.detail || ""];
    case "depot": return [`${fichier} reçu de ${e.detail || "un visiteur"}`, e.size ? taille(e.size) : ""];
    case "texte": return [`Texte envoyé (${e.size || 0} caractères)`, e.detail || ""];
    default: return [fichier, ""];
  }
}

function dessiner(a) {
  const { utilise, maximum, fichiers } = a.espace;
  el("jauge-barre").style.width = `${Math.min(100, (utilise / maximum) * 100)}%`;
  el("jauge").setAttribute("aria-label", `${taille(utilise)} utilisés sur ${taille(maximum)}`);
  el("espace").textContent = `${taille(utilise)} utilisés sur ${taille(maximum)} · ${fichiers} fichier${fichiers > 1 ? "s" : ""} en ce moment`;

  const m = a.mois;
  const cases = [
    [m.envois, "envoyés", m.octets ? taille(m.octets) : ""],
    [m.telechargements, "téléchargements de tes liens", ""],
    [m.depots, "fichiers reçus", ""],
    [m.textes, "textes envoyés", ""],
  ];
  el("chiffres").replaceChildren(...cases.map(([n, nom, plus]) => {
    const c = document.createElement("div");
    c.className = "chiffre";
    const g = document.createElement("strong");
    g.textContent = n;
    const l = document.createElement("span");
    l.textContent = plus ? `${nom} · ${plus}` : nom;
    c.append(g, l);
    return c;
  }));

  // Les 7 derniers jours : une barre par jour
  const jours = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const cle = d.toISOString().slice(0, 10);
    const v = a.jours[cle] || { envoi: 0, telechargement: 0, depot: 0 };
    jours.push({ cle, d, total: v.envoi + v.telechargement + v.depot, v });
  }
  const max = Math.max(1, ...jours.map((j) => j.total));
  el("jours").setAttribute("aria-label", jours.map((j) => `${j.total} le ${j.d.toLocaleDateString("fr-FR", { weekday: "long" })}`).join(", "));
  el("jours").replaceChildren(...jours.map((j) => {
    const colonne = document.createElement("div");
    colonne.className = "jour";
    colonne.title = `${j.v.envoi} envoi(s), ${j.v.telechargement} téléchargement(s), ${j.v.depot} reçu(s)`;
    const n = document.createElement("span");
    n.textContent = j.total || "";
    const barre = document.createElement("i");
    barre.style.height = `${Math.max(j.total ? 8 : 3, (j.total / max) * 100)}%`;
    const nom = document.createElement("small");
    nom.textContent = j.d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
    colonne.append(n, barre, nom);
    return colonne;
  }));

  el("populaires-bloc").hidden = !a.populaires.length;
  el("populaires").replaceChildren(...a.populaires.map((f) => ligne(f.name, `${f.downloads} téléchargement${f.downloads > 1 ? "s" : ""}`)));

  const vide = el("historique-vide");
  vide.hidden = a.historique.length > 0;
  vide.textContent = a.actif ? "Rien pour l'instant. Tes envois, partages et fichiers reçus apparaîtront ici." : "L'historique n'est pas encore activé : lance activite.sql dans Supabase.";
  el("effacer").hidden = !a.historique.length;
  el("historique").replaceChildren(...a.historique.map((e) => {
    const [titre, detail] = phraseHistorique(e);
    return ligne(titre, detail, quand(e.created_at));
  }));
}

async function demarrer() {
  const { data } = await client.auth.getSession();
  if (!data.session) return location.replace("connexion.html");
  try {
    dessiner(await serveur("/activity"));
    el("message").hidden = true;
    el("contenu").hidden = false;
  } catch (erreur) {
    el("message").textContent = erreur.message;
  }
}

el("effacer").addEventListener("click", async () => {
  if (!confirm("Effacer tout l'historique ? Tes fichiers ne sont pas touchés.")) return;
  try {
    await serveur("/activity", "DELETE");
    dessiner(await serveur("/activity"));
  } catch (erreur) {
    afficher(erreur.message);
  }
});

demarrer();
