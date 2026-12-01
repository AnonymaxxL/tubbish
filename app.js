// Rend Tubbish installable comme une application
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// Tout est enfermé ici pour ne pas gêner les scripts des autres pages
(() => {
  const bouton = document.getElementById("installer");
  let invitation;
  window.addEventListener("beforeinstallprompt", (event) => {
    if (!bouton) return;
    event.preventDefault();
    invitation = event;
    bouton.hidden = false;
  });
  bouton?.addEventListener("click", async () => {
    bouton.hidden = true;
    await invitation.prompt();
  });
  window.addEventListener("appinstalled", () => { if (bouton) bouton.hidden = true; });
})();
