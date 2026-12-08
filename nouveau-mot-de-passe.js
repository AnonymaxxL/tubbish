// Étape 2 : page ouverte depuis l'e-mail, qui connecte la personne temporairement
const formulaire = document.getElementById("formulaire");
const message = document.getElementById("message");
const bouton = formulaire.querySelector("button");
const { password, confirm } = formulaire.elements;

document.getElementById("voir").addEventListener("change", (event) => {
  password.type = confirm.type = event.target.checked ? "text" : "password";
});

async function verifier() {
  if (!client) {
    message.textContent = t("Le service ne répond pas. Recharge la page.");
    return;
  }
  // Le lien de l'e-mail pointe vers ce site : on valide le jeton ici
  const jeton = new URLSearchParams(location.search).get("token_hash");
  if (jeton) {
    await client.auth.verifyOtp({ token_hash: jeton, type: "recovery" });
    history.replaceState(null, "", location.pathname);
  }
  const { data } = await client.auth.getSession();
  if (data.session) {
    formulaire.hidden = false;
    message.textContent = t("Compte : {email}", { email: data.session.user.email });
  } else {
    message.textContent = t("Ce lien n'est plus valable.");
    document.getElementById("expire").hidden = false;
  }
}

formulaire.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (password.value !== confirm.value) {
    message.textContent = t("Les deux mots de passe sont différents.");
    return;
  }
  bouton.disabled = true;
  const { error } = await client.auth.updateUser({ password: password.value });
  bouton.disabled = false;
  if (!error) location.assign("depot.html");
  else if (error.code === "same_password") message.textContent = t("Choisis un mot de passe différent de l'ancien.");
  else if (error.code === "weak_password") message.textContent = t("Choisis un mot de passe plus solide.");
  else message.textContent = t("Le mot de passe n'a pas pu être changé. Demande un nouveau lien.");
});

verifier();
