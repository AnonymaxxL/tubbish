const inscription = new URLSearchParams(location.search).get("mode") === "inscription";
const formulaire = document.getElementById("formulaire");
const message = formulaire.querySelector(".message");
const bouton = formulaire.querySelector("button");
const { email, password, confirm } = formulaire.elements;

document.getElementById("voir").addEventListener("change", (event) => {
  password.type = confirm.type = event.target.checked ? "text" : "password";
});

// Si la personne vient d'un lien partagé, on l'y ramène ensuite
const lien = new URLSearchParams(location.search).get("lien") || "";
const retour = /^[0-9a-f-]{36}$/i.test(lien) ? `partage.html?lien=${lien}` : "depot.html";
const suite = retour === "depot.html" ? "" : `lien=${lien}`;

// 1. La même page sert à la connexion et à l'inscription
if (inscription) {
  document.title = "Créer un compte | Tubbish";
  document.getElementById("titre").textContent = bouton.textContent = "Créer un compte";
  document.getElementById("confirmation").hidden = false;
  confirm.disabled = false;
  confirm.required = true;
  document.getElementById("oubli").hidden = true;
  password.minLength = 8;
  password.autocomplete = "new-password";
  document.getElementById("question").textContent = "Déjà un compte ?";
  const bascule = document.getElementById("lien-mode");
  bascule.textContent = "Se connecter";
}

const autreMode = [inscription ? "" : "mode=inscription", suite].filter(Boolean).join("&");
document.getElementById("lien-mode").href = `connexion.html${autreMode && `?${autreMode}`}`;

// 2. Les messages d'erreur en français
const ERREURS = {
  invalid_credentials: "Adresse e-mail ou mot de passe incorrect.",
  user_already_exists: "Un compte existe déjà avec cette adresse.",
  weak_password: "Choisis un mot de passe plus solide.",
  email_not_confirmed: "Confirme d'abord ton adresse e-mail.",
  email_address_invalid: "Cette adresse e-mail n'est pas acceptée.",
  email_address_not_authorized: "L'envoi d'e-mails vers cette adresse n'est pas encore possible.",
  over_email_send_rate_limit: "Trop d'e-mails envoyés. Réessaie plus tard.",
  over_request_rate_limit: "Trop de tentatives. Patiente quelques minutes.",
  signup_disabled: "Les inscriptions sont fermées pour le moment.",
};
const afficher = (texte) => { message.textContent = texte; };

// 3. Déjà connecté : on va directement au dépôt
if (!client) {
  afficher("Le service de connexion ne répond pas. Vérifie ta connexion et recharge la page.");
  bouton.disabled = true;
} else {
  client.auth.getSession().then(({ data }) => {
    if (data.session) location.replace(retour);
  });
}

// 4. Envoi du formulaire
formulaire.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (inscription && password.value !== confirm.value) {
    afficher("Les deux mots de passe sont différents.");
    return;
  }
  bouton.disabled = true;
  afficher("Un instant…");
  const identifiants = { email: email.value.trim(), password: password.value };
  const { data, error } = inscription
    ? await client.auth.signUp({ ...identifiants, options: { emailRedirectTo: new URL(retour, location.href).href } })
    : await client.auth.signInWithPassword(identifiants);
  bouton.disabled = false;

  if (error) afficher(ERREURS[error.code] || "Une erreur est survenue. Réessaie dans un instant.");
  else if (data.session) location.assign(retour);
  else afficher("Ouvre l'e-mail de confirmation pour activer ton compte.");
});
