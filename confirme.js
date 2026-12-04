// Page ouverte depuis le lien de l'e-mail de confirmation
const lienPartage = new URLSearchParams(location.search).get("lien") || "";
const suite = /^[0-9a-f-]{36}$/i.test(lienPartage) ? `partage.html?lien=${lienPartage}` : "depot.html";
document.getElementById("continuer").href = suite;
if (suite !== "depot.html") document.getElementById("connexion").href = `connexion.html?lien=${lienPartage}`;

async function verifier() {
  const refus = /error/i.test(location.hash + location.search);
  const { data } = client && !refus ? await client.auth.getSession() : { data: {} };
  document.getElementById("chargement").hidden = true;
  document.getElementById(data.session ? "reussi" : "echec").hidden = false;
}
verifier();
