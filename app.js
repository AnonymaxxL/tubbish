// Rend Tubbish installable : c'est le navigateur qui propose l'installation
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
