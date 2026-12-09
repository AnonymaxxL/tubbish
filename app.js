// Rend Tubbish installable : c'est le navigateur qui propose l'installation
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// Les pages publiques sont écrites en français ou en anglais : l'application s'ouvre ensuite dans la même langue
try {
  const page = document.documentElement.lang || "";
  if (!document.querySelector('script[src="i18n.js"]') && /^(fr|en)/.test(page)) localStorage.setItem("tubbish-langue", page.slice(0, 2));
} catch { /* sans importance */ }

// Choix de la langue : un globe qui ouvre la liste des langues
for (const zone of document.querySelectorAll("[data-langues]")) {
  const actuelle = typeof langue !== "undefined" ? langue : (document.documentElement.lang || "fr").slice(0, 2);
  const noms = { fr: "Français", en: "English" };
  const bouton = document.createElement("button");
  bouton.type = "button"; bouton.className = "icone";
  bouton.setAttribute("aria-haspopup", "true"); bouton.setAttribute("aria-expanded", "false");
  bouton.setAttribute("aria-label", actuelle === "en" ? "Language" : "Langue");
  bouton.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9s-1.3 6.3-3.9 9c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3z"/></svg>';
  const liste = document.createElement("div");
  liste.className = "menu"; liste.hidden = true; liste.setAttribute("role", "menu");
  for (const code of ["fr", "en"]) {
    const choix = document.createElement("a");
    choix.href = zone.dataset[code] || "#"; choix.lang = code; choix.textContent = noms[code]; choix.setAttribute("role", "menuitem");
    if (code === actuelle) { choix.setAttribute("aria-current", "true"); choix.className = "langue-actuelle"; }
    choix.addEventListener("click", (e) => {
      if (code === actuelle) { e.preventDefault(); return; }
      if (typeof changerLangue === "function") { e.preventDefault(); changerLangue(code); }
    });
    liste.append(choix);
  }
  const fermer = () => { liste.hidden = true; bouton.setAttribute("aria-expanded", "false"); };
  bouton.addEventListener("click", (e) => { e.stopPropagation(); liste.hidden = !liste.hidden; bouton.setAttribute("aria-expanded", String(!liste.hidden)); });
  document.addEventListener("click", (e) => { if (!zone.contains(e.target)) fermer(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fermer(); });
  zone.append(bouton, liste);
}

// Page d'accueil : les éléments se dévoilent peu à peu quand on descend
if (document.querySelector("main .hero") && "IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const cibles = document.querySelectorAll("main section > *:not(ul):not(ol), main section li, main details");
  const observateur = new IntersectionObserver((entrees) => {
    for (const entree of entrees) {
      if (!entree.isIntersecting) continue;
      entree.target.classList.add("visible");
      observateur.unobserve(entree.target);
    }
  }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
  cibles.forEach((cible, i) => {
    cible.classList.add("devoile");
    cible.style.transitionDelay = `${(i % 4) * 70}ms`;
    observateur.observe(cible);
  });
}
