// Étape 1 : demander l'e-mail qui permet de choisir un nouveau mot de passe
const formulaire = document.getElementById("formulaire");
const message = formulaire.querySelector(".message");
const bouton = formulaire.querySelector("button");

formulaire.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) {
    message.textContent = "Le service ne répond pas. Recharge la page.";
    return;
  }
  bouton.disabled = true;
  message.textContent = "Un instant…";
  const { error } = await client.auth.resetPasswordForEmail(formulaire.elements.email.value.trim(), {
    redirectTo: new URL("nouveau-mot-de-passe.html", location.href).href,
  });
  bouton.disabled = false;
  if (!error) {
    // Même message que le compte existe ou non, pour ne rien révéler
    message.textContent = "Si un compte existe avec cette adresse, un e-mail vient de partir. Regarde aussi dans les indésirables.";
  } else if (["over_email_send_rate_limit", "over_request_rate_limit"].includes(error.code)) {
    message.textContent = "Trop de demandes. Réessaie plus tard.";
  } else {
    message.textContent = "L'e-mail n'a pas pu être envoyé. Réessaie plus tard.";
  }
});
