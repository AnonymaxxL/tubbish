// Étape 1 : demander l'e-mail qui permet de choisir un nouveau mot de passe
const formulaire = document.getElementById("formulaire");
const message = formulaire.querySelector(".message");
const bouton = formulaire.querySelector("button");

formulaire.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) {
    message.textContent = t("Le service ne répond pas. Recharge la page.");
    return;
  }
  bouton.disabled = true;
  message.textContent = t("Un instant…");
  const { error } = await client.auth.resetPasswordForEmail(formulaire.elements.email.value.trim(), {
    redirectTo: new URL("nouveau-mot-de-passe.html", location.href).href,
  });
  bouton.disabled = false;
  if (!error) {
    // Même message que le compte existe ou non, pour ne rien révéler
    message.textContent = t("Si un compte existe avec cette adresse, un e-mail vient de partir. Regarde aussi dans les indésirables.");
  } else if (["over_email_send_rate_limit", "over_request_rate_limit"].includes(error.code)) {
    message.textContent = t("Trop de demandes. Réessaie plus tard.");
  } else {
    message.textContent = t("L'e-mail n'a pas pu être envoyé. Réessaie plus tard.");
  }
});
