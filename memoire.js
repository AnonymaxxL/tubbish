// Petite mémoire partagée entre la page et le service worker (IndexedDB)
const memoire = (() => {
  const ouvrir = () => new Promise((ok, ko) => {
    const requete = indexedDB.open("tubbish", 1);
    requete.onupgradeneeded = () => requete.result.createObjectStore("kv");
    requete.onsuccess = () => ok(requete.result);
    requete.onerror = () => ko(requete.error);
  });
  const operation = async (mode, action) => {
    const base = await ouvrir();
    return new Promise((ok, ko) => {
      const transaction = base.transaction("kv", mode);
      const requete = action(transaction.objectStore("kv"));
      transaction.oncomplete = () => { base.close(); ok(requete.result); };
      transaction.onerror = transaction.onabort = () => ko(transaction.error);
    });
  };
  return {
    lire: (cle) => operation("readonly", (magasin) => magasin.get(cle)),
    ecrire: (cle, valeur) => operation("readwrite", (magasin) => magasin.put(valeur, cle)),
  };
})();
