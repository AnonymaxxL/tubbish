// Prendre une photo ou filmer sans quitter Tubbish : sur beaucoup de téléphones,
// ouvrir l'application appareil photo recharge la page et le fichier est perdu.
(() => {
  const ouvrirBouton = el("photo");
  if (!navigator.mediaDevices?.getUserMedia) { ouvrirBouton.hidden = true; return; }

  const ecran = el("camera");
  const apercu = el("apercu");
  const info = el("camera-info");
  const declencheur = el("camera-declencheur");
  const modePhoto = el("mode-photo");
  const modeVideo = el("mode-video");
  const tourner = el("camera-tourner");
  const MIN = 15;
  const MAX = 30 * 60;
  let flux = null;
  let cote = "environment";
  let mode = "photo";
  let enregistreur = null;
  let morceaux = [];
  let octets = 0;
  let depart = 0;
  let minuteur = null;

  const nom = (extension) => {
    const d = new Date();
    const deux = (n) => String(n).padStart(2, "0");
    return `tubbish-${d.getFullYear()}${deux(d.getMonth() + 1)}${deux(d.getDate())}-${deux(d.getHours())}${deux(d.getMinutes())}${deux(d.getSeconds())}.${extension}`;
  };

  async function demarrer() {
    arreter();
    const reglages = { facingMode: { ideal: cote } };
    try {
      flux = await navigator.mediaDevices.getUserMedia({ video: reglages, audio: true });
    } catch {
      try { flux = await navigator.mediaDevices.getUserMedia({ video: reglages }); }
      catch { info.textContent = t("Impossible d'ouvrir la caméra. Autorise-la dans les réglages du navigateur."); return false; }
    }
    apercu.srcObject = flux;
    modeVideo.disabled = !window.MediaRecorder;
    return true;
  }

  function arreter() {
    clearInterval(minuteur);
    flux?.getTracks().forEach((piste) => piste.stop());
    flux = null;
    apercu.srcObject = null;
  }

  async function ouvrir() {
    ecran.hidden = false;
    document.body.classList.add("camera-ouverte");
    reinitialiser();
    await demarrer();
  }

  // Remet l'écran dans son état de départ : mode photo, tout est cliquable
  function reinitialiser() {
    clearInterval(minuteur);
    enregistreur = null;
    info.textContent = "";
    tourner.disabled = false;
    modePhoto.disabled = false;
    modeVideo.disabled = !window.MediaRecorder;
    choisirMode("photo");
  }

  function choisirMode(nouveau) {
    mode = nouveau;
    modePhoto.setAttribute("aria-pressed", String(mode === "photo"));
    modeVideo.setAttribute("aria-pressed", String(mode === "video"));
    declencheur.disabled = false;
    declencheur.textContent = mode === "photo" ? t("Prendre la photo") : t("Démarrer");
    info.textContent = mode === "video" ? t("Minimum {min} secondes, maximum 30 minutes.", { min: MIN }) : "";
  }

  function fermer() {
    if (enregistreur?.state === "recording") { enregistreur.onstop = null; enregistreur.stop(); }
    enregistreur = null;
    arreter();
    reinitialiser();
    ecran.hidden = true;
    document.body.classList.remove("camera-ouverte");
  }

  function envoyerFichier(fichier) {
    fermer();
    lancer([fichier]);
  }

  function prendrePhoto() {
    if (!flux || !apercu.videoWidth) return;
    const toile = document.createElement("canvas");
    toile.width = apercu.videoWidth;
    toile.height = apercu.videoHeight;
    toile.getContext("2d").drawImage(apercu, 0, 0);
    toile.toBlob((blob) => {
      if (!blob) { info.textContent = t("La photo n'a pas pu être prise. Réessaie."); return; }
      envoyerFichier(new File([blob], nom("jpg"), { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  }

  function formatVideo() {
    return ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      .find((type) => MediaRecorder.isTypeSupported(type)) || "";
  }

  function finirEnregistrement() {
    clearInterval(minuteur);
    const type = (enregistreur.mimeType || "video/webm").split(";")[0];
    const fichier = new File(morceaux, nom(type === "video/mp4" ? "mp4" : "webm"), { type });
    enregistreur = null;
    envoyerFichier(fichier);
  }

  function demarrerOuArreter() {
    if (enregistreur?.state === "recording") {
      if ((Date.now() - depart) / 1000 < MIN) return;
      enregistreur.stop();
      return;
    }
    if (!flux || !window.MediaRecorder) { info.textContent = t("Ce navigateur ne sait pas filmer ici. Utilise la photo ou la galerie."); return; }
    morceaux = [];
    octets = 0;
    try { enregistreur = new MediaRecorder(flux, formatVideo() ? { mimeType: formatVideo() } : undefined); }
    catch { info.textContent = t("Impossible de filmer avec ce navigateur."); return; }
    enregistreur.ondataavailable = (event) => {
      if (!event.data.size) return;
      morceaux.push(event.data);
      octets += event.data.size;
      if (octets > 1.9 * GO && enregistreur?.state === "recording") enregistreur.stop();
    };
    enregistreur.onstop = finirEnregistrement;
    enregistreur.start(1000);
    depart = Date.now();
    modePhoto.disabled = modeVideo.disabled = tourner.disabled = true;
    minuteur = setInterval(() => {
      const s = Math.floor((Date.now() - depart) / 1000);
      const duree = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      info.textContent = s < MIN ? t("Enregistrement {duree}. Minimum {min} secondes.", { duree, min: MIN }) : t("Enregistrement {duree}. Appuie sur Arrêter pour envoyer.", { duree });
      declencheur.textContent = s < MIN ? t("Arrêter ({n} s)", { n: MIN - s }) : t("Arrêter");
      if (s >= MAX && enregistreur?.state === "recording") enregistreur.stop();
    }, 500);
    declencheur.textContent = t("Arrêter ({n} s)", { n: MIN });
  }

  declencheur.addEventListener("click", () => (mode === "photo" ? prendrePhoto() : demarrerOuArreter()));
  modePhoto.addEventListener("click", () => choisirMode("photo"));
  modeVideo.addEventListener("click", () => choisirMode("video"));


  tourner.addEventListener("click", async () => {
    cote = cote === "environment" ? "user" : "environment";
    await demarrer();
  });
  el("camera-fermer").addEventListener("click", fermer);
  ouvrirBouton.addEventListener("click", async () => { if (await demanderDestination()) ouvrir(); });
  // Si on quitte la page, la caméra est coupée
  document.addEventListener("visibilitychange", () => { if (document.hidden && !ecran.hidden && enregistreur?.state !== "recording") fermer(); });
})();
