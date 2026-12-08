// Rend Tubbish installable : c'est le navigateur qui propose l'installation
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// Les pages publiques sont écrites en français ou en anglais : l'application s'ouvre ensuite dans la même langue
try {
  const page = document.documentElement.lang || "";
  if (!document.querySelector('script[src="i18n.js"]') && /^(fr|en)/.test(page)) localStorage.setItem("tubbish-langue", page.slice(0, 2));
} catch { /* sans importance */ }
