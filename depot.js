// Cette page est réservée aux personnes connectées
async function ouvrirDepot() {
  const chargement = document.getElementById("chargement");
  if (!client) {
    chargement.textContent = "Le service ne répond pas. Vérifie ta connexion et recharge la page.";
    return;
  }
  const { data } = await client.auth.getSession();
  if (!data.session) {
    location.replace("connexion.html");
    return;
  }
  document.getElementById("email").textContent = data.session.user.email;
  chargement.hidden = true;
  document.getElementById("contenu").hidden = false;
}

document.getElementById("deconnexion").addEventListener("click", async () => {
  await client?.auth.signOut({ scope: "local" });
  location.replace("index.html");
});

ouvrirDepot();
