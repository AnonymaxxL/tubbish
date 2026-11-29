// Outils partagés par "Mon dépôt" et par la page d'un lien
const GO = 1024 ** 3;
const el = (id) => document.getElementById(id);
const afficher = (texte) => { el("message").textContent = texte; };

// Parler au serveur, avec la session si la personne est connectée
async function serveur(chemin, method = "GET", corps) {
  const { data } = await client.auth.getSession();
  const entetes = { "Content-Type": "application/json" };
  if (data.session) entetes.Authorization = `Bearer ${data.session.access_token}`;

  // Le serveur gratuit s'endort : on prévient si la réponse tarde
  const attente = setTimeout(() => afficher("Le serveur se réveille, patiente environ une minute…"), 4000);
  let reponse;
  try {
    reponse = await fetch(API_URL + chemin, {
      method,
      headers: entetes,
      body: corps && JSON.stringify(corps),
    });
  } catch {
    throw new Error("Le serveur ne répond pas. Réessaie dans un instant.");
  } finally {
    clearTimeout(attente);
  }
  const resultat = await reponse.json().catch(() => ({}));
  if (!reponse.ok) {
    throw new Error(typeof resultat.detail === "string" ? resultat.detail : "Une erreur est survenue.");
  }
  return resultat;
}

function taille(octets) {
  if (octets >= GO) return `${(octets / GO).toFixed(1).replace(".", ",")} Go`;
  if (octets >= 1024 ** 2) return `${Math.round(octets / 1024 ** 2)} Mo`;
  return `${Math.max(1, Math.round(octets / 1024))} Ko`;
}

