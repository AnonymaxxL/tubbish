// Langues de l'application : le français sert de clé, traductions-en.js donne l'anglais.
// Un texte sans traduction reste en français ; ajouter une langue = ajouter un fichier traductions-xx.js.
const LANGUES = { fr: "Français", en: "English" };
const LOCALES = { fr: "fr-FR", en: "en-GB" };
const CLE_LANGUE = "tubbish-langue";

function detecterLangue() {
  try {
    const choisie = localStorage.getItem(CLE_LANGUE);
    if (LANGUES[choisie]) return choisie;
  } catch { /* stockage indisponible */ }
  for (const l of navigator.languages || [navigator.language]) {
    const code = String(l || "").slice(0, 2).toLowerCase();
    if (LANGUES[code]) return code;
  }
  return "fr";
}

const langue = detecterLangue();
const locale = LOCALES[langue];
document.documentElement.lang = langue;

const DICTIONNAIRE = langue === "en" && typeof TRADUCTIONS_EN !== "undefined" ? TRADUCTIONS_EN : {};
// Les clés qui commencent par « @ » sont des modèles pour les textes venus du serveur
const MODELES = Object.keys(DICTIONNAIRE).filter((cle) => cle.startsWith("@")).map((cle) => {
  const noms = [];
  const motif = cle.slice(1).replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, (_, nom) => (noms.push(nom), "(.+?)"));
  return { regex: new RegExp(`^${motif}$`), noms, anglais: DICTIONNAIRE[cle] };
});

// Singulier ou pluriel : « un fichier|{n} fichiers » (le français met 0 au singulier)
function choisirForme(modele, n) {
  if (!modele.includes("|") || typeof n !== "number") return modele;
  const [un, plusieurs] = modele.split("|");
  const pluriel = langue === "fr" ? n > 1 : n !== 1;
  return pluriel ? plusieurs : un;
}

function remplir(modele, variables) {
  const forme = choisirForme(modele, variables?.n);
  return variables ? forme.replace(/\{(\w+)\}/g, (m, nom) => (nom in variables ? variables[nom] : m)) : forme;
}

// t("Texte en français {nom}", { nom }) : renvoie le texte dans la langue choisie
function t(texte, variables) {
  return remplir(DICTIONNAIRE[texte] ?? texte, variables);
}

// Pour un texte venu du serveur, dont les nombres changent (« dépasse la limite de 100 Mo »)
function traduireTexte(texte) {
  if (langue === "fr" || typeof texte !== "string") return texte;
  if (DICTIONNAIRE[texte] !== undefined) return DICTIONNAIRE[texte];
  for (const { regex, noms, anglais } of MODELES) {
    const trouve = texte.match(regex);
    if (trouve) return remplir(anglais, Object.fromEntries(noms.map((nom, i) => [nom, trouve[i + 1]])));
  }
  return texte;
}

// Traduit ce qui est déjà écrit dans la page
const ATTRIBUTS = ["placeholder", "aria-label", "title", "alt"];
function traduirePage(racine = document) {
  if (langue === "fr") return;
  const marcheur = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
  for (let noeud = marcheur.nextNode(); noeud; noeud = marcheur.nextNode()) {
    if (["SCRIPT", "STYLE"].includes(noeud.parentElement?.tagName)) continue;
    const brut = noeud.nodeValue;
    const propre = brut.replace(/\s+/g, " ").trim();
    if (!propre) continue;
    const anglais = traduireTexte(propre);
    if (anglais !== propre) noeud.nodeValue = brut.replace(propre, anglais);
  }
  for (const element of racine.querySelectorAll("[placeholder], [aria-label], [title], img[alt]")) {
    for (const attribut of ATTRIBUTS) {
      const valeur = element.getAttribute(attribut);
      if (valeur) element.setAttribute(attribut, traduireTexte(valeur));
    }
  }
  if (document.title) document.title = traduireTexte(document.title);
}

function changerLangue(code) {
  if (!LANGUES[code]) return;
  try { localStorage.setItem(CLE_LANGUE, code); } catch { /* ignore */ }
  const suite = typeof prevenirDuChangementDeLangue === "function" ? prevenirDuChangementDeLangue(code) : Promise.resolve();
  suite.catch(() => {}).finally(() => location.reload());
}

// Les liens « English » / « Français » de la page
for (const lien of document.querySelectorAll("[data-langue]")) {
  const autre = langue === "fr" ? "en" : "fr";
  lien.textContent = LANGUES[autre];
  lien.lang = autre;
  lien.addEventListener("click", (e) => { e.preventDefault(); changerLangue(autre); });
}

traduirePage();
