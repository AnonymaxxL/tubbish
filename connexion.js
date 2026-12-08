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
  document.title = t("Créer un compte | Tubbish");
  document.getElementById("titre").textContent = bouton.textContent = t("Créer un compte");
  document.getElementById("confirmation").hidden = false;
  confirm.disabled = false;
  confirm.required = true;
  document.getElementById("oubli").hidden = true;
  document.getElementById("accord").hidden = false;
  password.minLength = 8;
  password.autocomplete = "new-password";
  document.getElementById("question").textContent = t("Déjà un compte ?");
  const bascule = document.getElementById("lien-mode");
  bascule.textContent = t("Se connecter");
}

const autreMode = [inscription ? "" : "mode=inscription", suite].filter(Boolean).join("&");
document.getElementById("lien-mode").href = `connexion.html${autreMode && `?${autreMode}`}`;

// 2. Les messages d'erreur en français
const ERREURS = {
  invalid_credentials: "Adresse e-mail ou mot de passe incorrect.",
  user_already_exists: "Un compte existe déjà avec cette adresse.",
  weak_password: "Choisis un mot de passe plus solide.",
  email_address_invalid: "Cette adresse e-mail n'est pas acceptée.",
  email_address_not_authorized: "L'envoi d'e-mails vers cette adresse n'est pas encore possible.",
  over_email_send_rate_limit: "Trop d'e-mails envoyés. Réessaie plus tard.",
  over_request_rate_limit: "Trop de tentatives. Patiente quelques minutes.",
  signup_disabled: "Les inscriptions sont fermées pour le moment.",
};
const afficher = (texte) => { message.textContent = t(texte); };

// 3. Déjà connecté : on va directement au dépôt
if (!client) {
  afficher("Le service de connexion ne répond pas. Vérifie ta connexion et recharge la page.");
  bouton.disabled = true;
} else {
  client.auth.getSession().then(({ data }) => {
    if (data.session) location.replace(retour);
  });
}

// 4. Après l'inscription : un écran qui invite à consulter sa boîte mail
// Le lien de l'e-mail ouvre une page de confirmation : l'appareil d'origine continue de son côté
const redirection = new URL(`confirme.html?${suite || "depuis=mail"}`, location.href).href;
const ecran = document.getElementById("verifier");
const renvoyer = document.getElementById("renvoyer");
let adresse = "";

// L'appareil d'origine vérifie de temps en temps si l'adresse est confirmée,
// où que le lien ait été ouvert. Le mot de passe reste en mémoire, jamais enregistré.
let sondage;
function surveillerConfirmation(identifiants) {
  clearInterval(sondage);
  let enCours = false;
  let dernier = 0;
  const debut = Date.now();
  const verifier = async () => {
    if (enCours || document.hidden || Date.now() - dernier < 5000) return;
    if (Date.now() - debut > 30 * 60 * 1000) return clearInterval(sondage);
    enCours = true;
    dernier = Date.now();
    const { data, error } = await client.auth.signInWithPassword(identifiants);
    enCours = false;
    if (data?.session) {
      clearInterval(sondage);
      location.assign(retour);
    } else if (error && error.code !== "email_not_confirmed") {
      clearInterval(sondage);
    }
  };
  sondage = setInterval(verifier, 12000);
  document.addEventListener("visibilitychange", verifier);
}

function attendreConfirmation(destinataire, motDePasse) {
  adresse = destinataire;
  if (motDePasse) surveillerConfirmation({ email: destinataire, password: motDePasse });
  document.title = t("Consulte ta boîte mail | Tubbish");
  document.getElementById("destinataire").textContent = adresse;
  document.getElementById("retour-connexion").href = `connexion.html${suite && `?${suite}`}`;
  document.getElementById("saisie").hidden = true;
  ecran.hidden = false;
  ecran.querySelector("h1").focus();
}

renvoyer.addEventListener("click", async () => {
  const info = ecran.querySelector(".message");
  renvoyer.disabled = true;
  info.textContent = t("Un instant…");
  const { error } = await client.auth.resend({ type: "signup", email: adresse, options: { emailRedirectTo: redirection } });
  renvoyer.disabled = false;
  info.textContent = error
    ? t(ERREURS[error.code] || "L'e-mail n'a pas pu être envoyé. Réessaie plus tard.")
    : t("C'est renvoyé. Patiente un instant.");
});

// 5. Envoi du formulaire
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
    ? await client.auth.signUp({ ...identifiants, options: { emailRedirectTo: redirection } })
    : await client.auth.signInWithPassword(identifiants);
  bouton.disabled = false;

  if (error?.code === "email_not_confirmed") attendreConfirmation(identifiants.email, identifiants.password);
  else if (error) afficher(ERREURS[error.code] || "Une erreur est survenue. Réessaie dans un instant.");
  else if (data.session) location.assign(retour);
  else attendreConfirmation(identifiants.email, identifiants.password);
});
