// Page ouverte depuis le lien de l'e-mail de confirmation
const lienPartage = new URLSearchParams(location.search).get("lien") || "";
const suite = /^[0-9a-f-]{36}$/i.test(lienPartage) ? `partage.html?lien=${lienPartage}` : "depot.html";
document.getElementById("continuer").href = suite;
if (suite !== "depot.html") document.getElementById("connexion").href = `connexion.html?lien=${lienPartage}`;

// Le lien de l'e-mail pointe vers ce site (pas vers supabase.co) : on valide le jeton ici
async function validerLeJeton() {
  const params = new URLSearchParams(location.search);
  const jeton = params.get("token_hash");
  if (!jeton || !client) return;
  const { error } = await client.auth.verifyOtp({ token_hash: jeton, type: params.get("type") || "email" });
  params.delete("token_hash");
  params.delete("type");
  history.replaceState(null, "", `${location.pathname}${params.size ? `?${params}` : ""}`);
  if (error) location.hash = "error=lien";
}

async function verifier() {
  await validerLeJeton();
  const refus = /error/i.test(location.hash + location.search);
  const { data } = client && !refus ? await client.auth.getSession() : { data: {} };
  document.getElementById("chargement").hidden = true;
  document.getElementById(data.session ? "reussi" : "echec").hidden = false;
}
verifier();
