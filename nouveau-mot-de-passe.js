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
    message.textContent = "Le service ne répond pas. Recharge la page.";
    return;
  }
  const { data } = await client.auth.getSession();
  if (data.session) {
    formulaire.hidden = false;
    message.textContent = `Compte : ${data.session.user.email}`;
  } else {
    message.textContent = "Ce lien n'est plus valable.";
    document.getElementById("expire").hidden = false;
  }
}

formulaire.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (password.value !== confirm.value) {
    message.textContent = "Les deux mots de passe sont différents.";
    return;
  }
  bouton.disabled = true;
  const { error } = await client.auth.updateUser({ password: password.value });
  bouton.disabled = false;
  if (!error) location.assign("depot.html");
  else if (error.code === "same_password") message.textContent = "Choisis un mot de passe différent de l'ancien.";
  else if (error.code === "weak_password") message.textContent = "Choisis un mot de passe plus solide.";
  else message.textContent = "Le mot de passe n'a pas pu être changé. Demande un nouveau lien.";
});

verifier();
