"""Serveur de Tubbish : il vérifie les droits et délivre des adresses temporaires.

Les fichiers vont directement du navigateur vers Backblaze, sans passer par ici.
"""
import base64
import hashlib
import hmac
import json as jsonlib
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import boto3
import httpx
from botocore.config import Config
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Request
from cryptography.hazmat.primitives import serialization
from fastapi.middleware.cors import CORSMiddleware
from py_vapid import Vapid01
from pywebpush import WebPushException, webpush
from pydantic import BaseModel, Field

# 1. Réglages : les secrets viennent de l'hébergeur, jamais du code
SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_PUBLISHABLE_KEY = os.environ["SUPABASE_PUBLISHABLE_KEY"]
SUPABASE_SECRET_KEY = os.environ["SUPABASE_SECRET_KEY"]
B2_ENDPOINT = os.environ["B2_ENDPOINT"]  # https://s3.<région>.backblazeb2.com
B2_BUCKET = os.environ["B2_BUCKET"]
B2_KEY_ID = os.environ["B2_KEY_ID"]
B2_APPLICATION_KEY = os.environ["B2_APPLICATION_KEY"]
SITE_ORIGIN = os.environ.get("SITE_ORIGIN", "https://anonymaxxl.github.io")

GO = 1024**3
MAX_FICHIER = 2 * GO
MAX_PAR_PERSONNE = 3 * GO
MAX_TOTAL = 9 * GO  # marge sous les 10 Go gratuits

s3 = boto3.client(
    "s3",
    endpoint_url=B2_ENDPOINT,
    region_name=B2_ENDPOINT.split("//s3.")[1].split(".")[0],
    aws_access_key_id=B2_KEY_ID,
    aws_secret_access_key=B2_APPLICATION_KEY,
    config=Config(
        signature_version="s3v4",
        request_checksum_calculation="when_required",
        response_checksum_validation="when_required",
    ),
)

etat = {"cors": "non configuré", "base": "non testée"}


def verifier_la_base():
    """Vérifie au démarrage que la clé secrète permet de lire la table."""
    try:
        reponse = httpx.get(
            f"{SUPABASE_URL}/rest/v1/files?select=id&limit=1",
            headers={"apikey": SUPABASE_SECRET_KEY},
            timeout=20,
        )
        etat["base"] = "ok" if reponse.status_code == 200 else f"erreur {reponse.status_code}"
        if reponse.is_error:
            logging.error("Base de données : %s %s", reponse.status_code, reponse.text)
    except Exception as erreur:  # le serveur démarre quand même
        logging.exception("Base de données injoignable")
        etat["base"] = type(erreur).__name__


def autoriser_le_site():
    """Autorise le site à envoyer des fichiers directement chez Backblaze (CORS)."""
    try:
        s3.put_bucket_cors(Bucket=B2_BUCKET, CORSConfiguration={"CORSRules": [{
            "AllowedOrigins": [SITE_ORIGIN],
            "AllowedMethods": ["GET", "HEAD", "PUT"],
            "AllowedHeaders": ["*"],
            "ExposeHeaders": ["ETag"],
            "MaxAgeSeconds": 3600,
        }]})
        etat["cors"] = "ok"
    except Exception as erreur:  # le serveur démarre quand même
        logging.exception("Configuration CORS impossible")
        reponse = getattr(erreur, "response", {})
        etat["cors"] = reponse.get("Error", {}).get("Code") or type(erreur).__name__


@asynccontextmanager
async def demarrage(app):
    autoriser_le_site()
    verifier_la_base()
    yield


app = FastAPI(title="Tubbish", lifespan=demarrage)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[SITE_ORIGIN],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


# 2. Outils pour parler à Supabase
def base(method, params=None, json=None, table="files"):
    """Lit ou modifie une table ("files" par défaut) avec la clé secrète."""
    reponse = httpx.request(
        method,
        f"{SUPABASE_URL}/rest/v1/{table}",
        params=params,
        json=json,
        headers={"apikey": SUPABASE_SECRET_KEY, "Prefer": "return=representation"},
        timeout=20,
    )
    if reponse.is_error:
        logging.error("Base de données : %s %s", reponse.status_code, reponse.text)
        raise HTTPException(502, "La base de données ne répond pas correctement.")
    return reponse.json()


def utilisateur(authorization: str = Header(default="")):
    """Demande à Supabase qui est la personne connectée."""
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Connexion requise.")
    reponse = httpx.get(
        f"{SUPABASE_URL}/auth/v1/user",
        headers={"apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": authorization},
        timeout=20,
    )
    if reponse.status_code != 200:
        raise HTTPException(401, "Session expirée, reconnecte-toi.")
    return reponse.json()["id"]


def maintenant():
    return datetime.now(timezone.utc).isoformat()


def mon_fichier(fichier_id: uuid.UUID, user_id: str):
    lignes = base("GET", params={
        "id": f"eq.{fichier_id}",
        "owner": f"eq.{user_id}",
        "expires_at": f"gt.{maintenant()}",
    })
    if not lignes:
        raise HTTPException(404, "Fichier introuvable.")
    return lignes[0]


def effacer(fichier):
    """Efface toutes les versions chez Backblaze, puis la ligne dans la base."""
    cle = fichier["storage_key"]
    versions = s3.list_object_versions(Bucket=B2_BUCKET, Prefix=cle)
    for version in versions.get("Versions", []) + versions.get("DeleteMarkers", []):
        if version["Key"] == cle:
            s3.delete_object(Bucket=B2_BUCKET, Key=cle, VersionId=version["VersionId"])
    # Un envoi par morceaux resté inachevé occupe de la place chez Backblaze : on l'annule
    try:
        for envoi in s3.list_multipart_uploads(Bucket=B2_BUCKET, Prefix=cle).get("Uploads", []):
            if envoi["Key"] == cle:
                s3.abort_multipart_upload(Bucket=B2_BUCKET, Key=cle, UploadId=envoi["UploadId"])
    except Exception:
        logging.exception("Envoi par morceaux non annulé")
    base("DELETE", params={"id": f"eq.{fichier['id']}"})


dernier_nettoyage = None


def nettoyer():
    """Efface les fichiers expirés et les envois abandonnés (une fois par heure au plus)."""
    global dernier_nettoyage
    if dernier_nettoyage is not None and time.monotonic() - dernier_nettoyage < 3600:
        return
    dernier_nettoyage = time.monotonic()
    hier = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    try:
        a_effacer = base("GET", params={"expires_at": f"lte.{maintenant()}", "limit": "100"})
        a_effacer += base("GET", params={"uploaded": "eq.false", "created_at": f"lt.{hier}", "limit": "100"})
    except Exception:
        logging.exception("Nettoyage impossible")
        return
    for fichier in {f["id"]: f for f in a_effacer}.values():
        try:
            effacer(fichier)
        except Exception:  # on réessaiera au prochain passage
            logging.exception("Impossible d'effacer le fichier %s", fichier["id"])


# 3. Les actions proposées au site
class NouveauFichier(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    size: int = Field(ge=1, le=MAX_FICHIER)
    mime: str = Field(default="application/octet-stream", max_length=150)
    from_device: uuid.UUID | None = None  # l'appareil qui envoie
    to_device: uuid.UUID | None = None  # l'appareil qui doit le recevoir
    folder_id: uuid.UUID | None = None  # le dossier où ranger le fichier


@app.get("/health")
def sante(taches: BackgroundTasks):
    taches.add_task(nettoyer)  # exécuté après la réponse
    return {"ok": True, **etat}


def journal(user_id, genre, nom=None, taille=None, detail=None):
    """Note un événement dans l'historique. Ne bloque jamais l'action en cours."""
    try:
        base("POST", json={"owner": user_id, "kind": genre, "name": nom, "size": taille, "detail": detail}, table="events")
    except Exception:
        logging.warning("Historique indisponible (activite.sql pas lancé ?)")


def verifier_place(user_id: str, taille: int, plein: str = "Ton dépôt est plein (3 Go maximum)."):
    actifs = base("GET", params={"select": "owner,size", "expires_at": f"gt.{maintenant()}"})
    if sum(f["size"] for f in actifs if f["owner"] == user_id) + taille > MAX_PAR_PERSONNE:
        raise HTTPException(413, plein)
    if sum(f["size"] for f in actifs) + taille > MAX_TOTAL:
        raise HTTPException(507, "Tubbish n'a plus assez de place pour le moment.")


@app.post("/uploads")
def preparer_envoi(fichier: NouveauFichier, user_id: str = Depends(utilisateur)):
    verifier_place(user_id, fichier.size)

    mime = fichier.mime or "application/octet-stream"
    cle = f"{user_id}/{uuid.uuid4()}"
    nouveau = {
        "owner": user_id, "name": fichier.name, "size": fichier.size,
        "mime": mime, "storage_key": cle,
    }
    for champ in ("from_device", "to_device"):
        appareil = getattr(fichier, champ)
        if appareil:
            if str(appareil) not in {a["id"] for a in mes_appareils(user_id)}:
                raise HTTPException(404, "Appareil introuvable.")
            nouveau[champ] = str(appareil)
    if fichier.folder_id:
        if str(fichier.folder_id) not in {d["id"] for d in mes_dossiers(user_id)}:
            raise HTTPException(404, "Dossier introuvable.")
        nouveau["folder_id"] = str(fichier.folder_id)
    ligne = base("POST", json=nouveau)[0]
    adresse = s3.generate_presigned_url(
        "put_object",
        Params={"Bucket": B2_BUCKET, "Key": cle, "ContentType": mime, "ContentLength": fichier.size},
        ExpiresIn=6 * 3600,
    )
    return {"id": ligne["id"], "upload_url": adresse, "content_type": mime}


# Appareils : chaque navigateur ou téléphone connecté à ton compte
class Appareil(BaseModel):
    id: uuid.UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=40)


def mes_appareils(user_id: str):
    return base("GET", params={"owner": f"eq.{user_id}"}, table="devices")


@app.post("/devices")
def enregistrer_appareil(appareil: Appareil, user_id: str = Depends(utilisateur)):
    """Crée l'appareil s'il est inconnu, sinon le renomme (si un nom est donné) et note sa visite."""
    mes = mes_appareils(user_id)
    connu = next((a for a in mes if appareil.id and a["id"] == str(appareil.id)), None)
    if connu:
        changements = {"last_seen": maintenant()}
        if appareil.name:
            changements["name"] = appareil.name
        ligne = base("PATCH", params={"id": f"eq.{connu['id']}"}, json=changements, table="devices")[0]
    else:
        if len(mes) >= 10:
            raise HTTPException(409, "Tu as déjà 10 appareils. Supprime-en un d'abord.")
        ligne = base("POST", json={"owner": user_id, "name": appareil.name or "Appareil"}, table="devices")[0]
    return {"id": ligne["id"], "name": ligne["name"]}


@app.delete("/devices/{appareil_id}")
def supprimer_appareil(appareil_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    if str(appareil_id) not in {a["id"] for a in mes_appareils(user_id)}:
        raise HTTPException(404, "Appareil introuvable.")
    base("DELETE", params={"id": f"eq.{appareil_id}"}, table="devices")
    return {"ok": True}


# Dossiers : ranger ses fichiers
class Dossier(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class Rangement(BaseModel):
    folder_id: uuid.UUID | None = None


def mes_dossiers(user_id: str):
    return base("GET", params={"owner": f"eq.{user_id}"}, table="folders")


def nom_de_dossier(nom: str, dossiers, sauf: str | None = None) -> str:
    nom = " ".join(nom.split())
    if not nom:
        raise HTTPException(422, "Le nom du dossier est vide.")
    if any(d["name"].casefold() == nom.casefold() and d["id"] != sauf for d in dossiers):
        raise HTTPException(409, "Tu as déjà un dossier avec ce nom.")
    return nom


@app.post("/folders")
def creer_dossier(dossier: Dossier, user_id: str = Depends(utilisateur)):
    mes = mes_dossiers(user_id)
    if len(mes) >= 30:
        raise HTTPException(409, "Tu as déjà 30 dossiers. Supprime-en un d'abord.")
    ligne = base("POST", json={"owner": user_id, "name": nom_de_dossier(dossier.name, mes)}, table="folders")[0]
    return {"id": ligne["id"], "name": ligne["name"]}


@app.post("/folders/{dossier_id}/rename")
def renommer_dossier(dossier_id: uuid.UUID, dossier: Dossier, user_id: str = Depends(utilisateur)):
    mes = mes_dossiers(user_id)
    if str(dossier_id) not in {d["id"] for d in mes}:
        raise HTTPException(404, "Dossier introuvable.")
    nom = nom_de_dossier(dossier.name, mes, sauf=str(dossier_id))
    base("PATCH", params={"id": f"eq.{dossier_id}"}, json={"name": nom}, table="folders")
    return {"id": str(dossier_id), "name": nom}


@app.delete("/folders/{dossier_id}")
def supprimer_dossier(dossier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    """Les fichiers du dossier ne sont pas supprimés : ils retournent dans « Tout »."""
    if str(dossier_id) not in {d["id"] for d in mes_dossiers(user_id)}:
        raise HTTPException(404, "Dossier introuvable.")
    base("DELETE", params={"id": f"eq.{dossier_id}"}, table="folders")
    return {"ok": True}


@app.post("/files/{fichier_id}/folder")
def ranger_fichier(fichier_id: uuid.UUID, rangement: Rangement, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    if rangement.folder_id and str(rangement.folder_id) not in {d["id"] for d in mes_dossiers(user_id)}:
        raise HTTPException(404, "Dossier introuvable.")
    base("PATCH", params={"id": f"eq.{fichier['id']}"},
         json={"folder_id": str(rangement.folder_id) if rangement.folder_id else None})
    return {"ok": True}


# Notifications du téléphone (Web Push) : les clés sont créées une fois et gardées dans la base
cles_push = {}
CONTACT_PUSH = "mailto:rolandagbolan04@gmail.com"


def charger_cles_push():
    if cles_push:
        return cles_push
    try:
        lignes = base("GET", params={"id": "eq.1"}, table="push_keys")
        if not lignes:
            cle = Vapid01()
            cle.generate_keys()
            publique = cle.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
            lignes = base("POST", json={
                "id": 1,
                "public_key": base64.urlsafe_b64encode(publique).rstrip(b"=").decode(),
                "private_key": cle.private_pem().decode(),
            }, table="push_keys")
        cles_push.update(public=lignes[0]["public_key"], private=lignes[0]["private_key"])
    except HTTPException:
        raise HTTPException(503, "Les notifications ne sont pas encore prêtes.")
    return cles_push


NOMS_APPAREILS_EN = {
    "Téléphone Android": "Android phone", "Tablette Android": "Android tablet", "PC Windows": "Windows computer",
    "Ordinateur Linux": "Linux computer", "Ordinateur Windows": "Windows computer", "Mon appareil": "My device", "Appareil": "Device",
}


def prevenir_de_l_arrivee(fichier):
    """Envoie une notification aux autres appareils concernés (après la réponse au site)."""
    try:
        cles = charger_cles_push()
        abonnements = base("GET", params={"owner": f"eq.{fichier['owner']}"}, table="push_subscriptions")
        appareils = {a["id"]: a["name"] for a in mes_appareils(fichier["owner"])}
    except Exception:
        logging.exception("Notifications impossibles")
        return
    de = appareils.get(fichier.get("from_device")) or fichier.get("sender_name")
    drop = bool(fichier.get("drop_id"))

    def message_pour(langue):
        quoi = fichier.get("name")
        qui = de or (("a visitor" if langue == "en" else "un visiteur") if drop else None)
        if langue == "en" and qui in NOMS_APPAREILS_EN:
            qui = NOMS_APPAREILS_EN[qui]
        if langue == "en":
            texte = "A text just arrived" if fichier.get("texte") else f"\u201c{quoi}\u201d just arrived"
            texte += f" from {qui}." if qui else "."
        else:
            texte = "Un texte vient d'arriver" if fichier.get("texte") else f"« {quoi} » vient d'arriver"
            texte += f" de {qui}." if qui else "."
        return jsonlib.dumps({"title": "Tubbish", "body": texte, "url": "depot.html"})

    vapid = Vapid01.from_pem(cles["private"].encode())
    for abonnement in abonnements:
        appareil = abonnement.get("device")
        if not appareil or appareil == fichier.get("from_device"):
            continue
        if fichier.get("to_device") and appareil != fichier["to_device"]:
            continue
        try:
            webpush(
                subscription_info={"endpoint": abonnement["endpoint"], "keys": {"p256dh": abonnement["p256dh"], "auth": abonnement["auth"]}},
                data=message_pour(abonnement.get("lang") or "fr"), vapid_private_key=vapid, vapid_claims={"sub": CONTACT_PUSH}, ttl=3600,
            )
        except WebPushException as erreur:
            statut = getattr(erreur.response, "status_code", None)
            if statut in (404, 410):  # l'appareil s'est désabonné
                base("DELETE", params={"id": f"eq.{abonnement['id']}"}, table="push_subscriptions")
            else:
                logging.warning("Notification refusée (%s)", statut)
        except Exception:
            logging.exception("Notification impossible")


# 7. Statistiques et historique
CONSERVATION_HISTORIQUE = 90  # jours


@app.get("/activity")
def activite(user_id: str = Depends(utilisateur)):
    maintenant_d = datetime.now(timezone.utc)
    try:
        base("DELETE", params={"owner": f"eq.{user_id}",
                               "created_at": f"lt.{(maintenant_d - timedelta(days=CONSERVATION_HISTORIQUE)).isoformat()}"}, table="events")
        evenements = base("GET", params={"owner": f"eq.{user_id}", "order": "created_at.desc", "limit": "500"}, table="events")
        actif = True
    except HTTPException:
        evenements, actif = [], False  # activite.sql pas encore lancé
    fichiers = [f for f in base("GET", params={"owner": f"eq.{user_id}", "expires_at": f"gt.{maintenant()}"}) if f["uploaded"]]
    depuis = maintenant_d - timedelta(days=30)
    recents = [e for e in evenements if date_de(e["created_at"]) >= depuis]
    jours = {}
    for e in evenements:
        jour = date_de(e["created_at"]).astimezone(timezone.utc).date()
        if (maintenant_d.date() - jour).days < 7 and e["kind"] in ("envoi", "telechargement", "depot"):
            jours.setdefault(str(jour), {"envoi": 0, "telechargement": 0, "depot": 0})[e["kind"]] += 1
    populaires = sorted((f for f in fichiers if f.get("share_downloads")), key=lambda f: -f["share_downloads"])[:5]
    return {
        "actif": actif,
        "espace": {"utilise": sum(f["size"] for f in fichiers), "maximum": MAX_PAR_PERSONNE, "fichiers": len(fichiers)},
        "mois": {
            "envois": sum(1 for e in recents if e["kind"] == "envoi"),
            "octets": sum(e["size"] or 0 for e in recents if e["kind"] == "envoi"),
            "telechargements": sum(1 for e in recents if e["kind"] == "telechargement"),
            "depots": sum(1 for e in recents if e["kind"] == "depot"),
            "textes": sum(1 for e in recents if e["kind"] == "texte"),
        },
        "jours": jours,
        "populaires": [{"name": f["name"], "downloads": f["share_downloads"]} for f in populaires],
        "historique": [{k: e[k] for k in ("kind", "name", "size", "detail", "created_at")} for e in evenements[:100]],
    }


@app.delete("/activity")
def effacer_l_historique(user_id: str = Depends(utilisateur)):
    base("DELETE", params={"owner": f"eq.{user_id}"}, table="events")
    return {"ok": True}


# 6. Dépôt public : recevoir des fichiers de personnes sans compte
MAX_PAR_LIEN = 30  # fichiers encore présents reçus par un même lien
ESSAIS_DEPOT = {}  # adresse -> heures des envois récents
MAX_DEPOTS_PAR_HEURE = 15


class Reglages(BaseModel):
    active: bool = True
    title: str = Field(default="", max_length=60)
    max_file_mb: int = Field(default=100, ge=1, le=500)
    duree_heures: int | None = Field(default=None, ge=1, le=720)
    nouveau_lien: bool = False


class DepotFichier(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    size: int = Field(ge=1, le=500 * 1024**2)
    mime: str = Field(default="application/octet-stream", max_length=150)
    sender: str = Field(default="", max_length=40)


def etat_du_depot(depot):
    if not depot:
        return {"exists": False}
    recus = base("GET", params={"drop_id": f"eq.{depot['id']}", "uploaded": "eq.true",
                                "expires_at": f"gt.{maintenant()}", "select": "id"})
    return {
        "exists": True, "token": depot["token"], "title": depot["title"], "active": depot["active"],
        "max_file_mb": depot["max_file_mb"], "expires_at": depot.get("expires_at"), "received": len(recus),
    }


def mon_depot(user_id: str):
    lignes = base("GET", params={"owner": f"eq.{user_id}"}, table="drops")
    return lignes[0] if lignes else None


@app.get("/drop")
def lire_depot(user_id: str = Depends(utilisateur)):
    return etat_du_depot(mon_depot(user_id))


@app.post("/drop")
def regler_depot(reglages: Reglages, user_id: str = Depends(utilisateur)):
    modif = {
        "active": reglages.active, "title": " ".join(reglages.title.split()),
        "max_file_mb": reglages.max_file_mb,
        "expires_at": (datetime.now(timezone.utc) + timedelta(hours=reglages.duree_heures)).isoformat()
        if reglages.duree_heures else None,
    }
    if "duree_heures" not in reglages.model_fields_set:
        modif.pop("expires_at")
    depot = mon_depot(user_id)
    if not depot:
        depot = base("POST", json={"owner": user_id, **modif}, table="drops")[0]
    else:
        if reglages.nouveau_lien:
            modif["token"] = str(uuid.uuid4())
        depot = base("PATCH", params={"id": f"eq.{depot['id']}"}, json=modif, table="drops")[0]
    return etat_du_depot(depot)


def depot_ouvert(token: uuid.UUID):
    lignes = base("GET", params={"token": f"eq.{token}"}, table="drops")
    if not lignes:
        raise HTTPException(404, "Ce lien de dépôt n'existe pas.")
    depot = lignes[0]
    if not depot["active"]:
        raise HTTPException(404, "Ce lien de dépôt est désactivé.")
    if depot.get("expires_at") and date_de(depot["expires_at"]) <= datetime.now(timezone.utc):
        raise HTTPException(404, "Ce lien de dépôt a expiré.")
    return depot


def adresse_du_visiteur(requete: Request):
    transmise = requete.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return transmise or (requete.client.host if requete.client else "?")


def limiter_les_depots(adresse: str):
    maintenant_s = time.time()
    recents = [t for t in ESSAIS_DEPOT.get(adresse, []) if maintenant_s - t < 3600]
    if len(recents) >= MAX_DEPOTS_PAR_HEURE:
        raise HTTPException(429, "Trop d'envois depuis ta connexion. Réessaie dans une heure.")
    recents.append(maintenant_s)
    ESSAIS_DEPOT[adresse] = recents
    if len(ESSAIS_DEPOT) > 5000:  # on évite que la mémoire grossisse indéfiniment
        for cle in [c for c, v in ESSAIS_DEPOT.items() if not v or maintenant_s - v[-1] > 3600]:
            ESSAIS_DEPOT.pop(cle, None)


@app.get("/drops/{token}")
def voir_depot(token: uuid.UUID):
    """Sans compte : seulement le titre choisi et les limites."""
    depot = depot_ouvert(token)
    return {"title": depot["title"], "max_file": depot["max_file_mb"] * 1024**2, "expires_at": depot.get("expires_at")}


@app.post("/drops/{token}/uploads")
def deposer(token: uuid.UUID, fichier: DepotFichier, requete: Request):
    depot = depot_ouvert(token)
    if fichier.size > depot["max_file_mb"] * 1024**2:
        raise HTTPException(413, f"Ce fichier dépasse la limite de {depot['max_file_mb']} Mo.")
    limiter_les_depots(adresse_du_visiteur(requete))
    presents = base("GET", params={"drop_id": f"eq.{depot['id']}", "expires_at": f"gt.{maintenant()}", "select": "id"})
    if len(presents) >= MAX_PAR_LIEN:
        raise HTTPException(429, "Ce lien a reçu trop de fichiers pour le moment. Réessaie plus tard.")
    verifier_place(depot["owner"], fichier.size, "Le dépôt de cette personne est plein.")
    mime = fichier.mime or "application/octet-stream"
    cle = f"{depot['owner']}/{uuid.uuid4()}"
    expediteur = " ".join(fichier.sender.split())
    ligne = base("POST", json={
        "owner": depot["owner"], "name": fichier.name, "size": fichier.size, "mime": mime,
        "storage_key": cle, "drop_id": depot["id"], "sender_name": expediteur or None,
    })[0]
    adresse = s3.generate_presigned_url(
        "put_object",
        Params={"Bucket": B2_BUCKET, "Key": cle, "ContentType": mime, "ContentLength": fichier.size},
        ExpiresIn=3 * 3600,
    )
    return {"id": ligne["id"], "upload_url": adresse, "content_type": mime}


@app.post("/drops/{token}/files/{fichier_id}/complete")
def finir_le_depot(token: uuid.UUID, fichier_id: uuid.UUID, taches: BackgroundTasks):
    depot = depot_ouvert(token)
    lignes = base("GET", params={"id": f"eq.{fichier_id}", "drop_id": f"eq.{depot['id']}"})
    if not lignes:
        raise HTTPException(404, "Fichier introuvable.")
    fichier = lignes[0]
    try:
        recu = s3.head_object(Bucket=B2_BUCKET, Key=fichier["storage_key"])
    except s3.exceptions.ClientError:
        raise HTTPException(409, "Le fichier n'est pas arrivé.")
    if recu["ContentLength"] != fichier["size"]:
        effacer(fichier)
        raise HTTPException(409, "Le fichier reçu est incomplet.")
    if not fichier["uploaded"]:
        base("PATCH", params={"id": f"eq.{fichier['id']}"}, json={"uploaded": True})
        taches.add_task(prevenir_de_l_arrivee, fichier)
        taches.add_task(journal, depot["owner"], "depot", fichier["name"], fichier["size"], fichier.get("sender_name") or "un visiteur")
    return {"ok": True}


# 5. Textes et liens entre ses appareils
class NouveauTexte(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    from_device: uuid.UUID | None = None
    to_device: uuid.UUID | None = None


MAX_TEXTES = 200


@app.post("/texts")
def envoyer_texte(texte: NouveauTexte, taches: BackgroundTasks, user_id: str = Depends(utilisateur)):
    corps = texte.body.strip()
    if not corps:
        raise HTTPException(422, "Le texte est vide.")
    mes_ids = {a["id"] for a in mes_appareils(user_id)}
    for appareil in (texte.from_device, texte.to_device):
        if appareil and str(appareil) not in mes_ids:
            raise HTTPException(404, "Appareil inconnu.")
    # On fait le ménage : textes expirés, et jamais plus de MAX_TEXTES au total
    base("DELETE", params={"owner": f"eq.{user_id}", "expires_at": f"lt.{maintenant()}"}, table="texts")
    existants = base("GET", params={"owner": f"eq.{user_id}", "select": "id", "order": "created_at.desc"}, table="texts")
    if len(existants) >= MAX_TEXTES:
        raise HTTPException(409, "Tu as déjà 200 textes. Supprime-en quelques-uns d'abord.")
    ligne = base("POST", json={
        "owner": user_id, "body": corps,
        "from_device": str(texte.from_device) if texte.from_device else None,
        "to_device": str(texte.to_device) if texte.to_device else None,
    }, table="texts")[0]
    taches.add_task(prevenir_de_l_arrivee, {
        "owner": user_id, "texte": True, "name": "texte",
        "from_device": ligne.get("from_device"), "to_device": ligne.get("to_device"),
    })
    taches.add_task(journal, user_id, "texte", None, len(corps),
                    "vers un appareil" if texte.to_device else "pour tous tes appareils")
    return {"id": ligne["id"]}


@app.delete("/texts/{texte_id}")
def supprimer_texte(texte_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    base("DELETE", params={"id": f"eq.{texte_id}", "owner": f"eq.{user_id}"}, table="texts")
    return {"ok": True}


class Abonnement(BaseModel):
    device_id: uuid.UUID
    endpoint: str = Field(min_length=10, max_length=2000)
    p256dh: str = Field(min_length=10, max_length=200)
    auth: str = Field(min_length=5, max_length=100)
    lang: str = Field(default="fr", max_length=5)


class Desabonnement(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)


@app.get("/push/key")
def cle_publique_push():
    return {"key": charger_cles_push()["public"]}


@app.post("/push/subscribe")
def abonner(abonnement: Abonnement, user_id: str = Depends(utilisateur)):
    if str(abonnement.device_id) not in {a["id"] for a in mes_appareils(user_id)}:
        raise HTTPException(404, "Appareil introuvable.")
    base("DELETE", params={"endpoint": f"eq.{abonnement.endpoint}"}, table="push_subscriptions")
    ligne = {
        "owner": user_id, "device": str(abonnement.device_id), "endpoint": abonnement.endpoint,
        "p256dh": abonnement.p256dh, "auth": abonnement.auth,
    }
    try:
        base("POST", json={**ligne, "lang": "en" if abonnement.lang.startswith("en") else "fr"}, table="push_subscriptions")
    except HTTPException:
        # langue.sql pas encore lancé : on enregistre sans la langue
        base("POST", json=ligne, table="push_subscriptions")
    return {"ok": True}


@app.post("/push/unsubscribe")
def desabonner(demande: Desabonnement, user_id: str = Depends(utilisateur)):
    base("DELETE", params={"endpoint": f"eq.{demande.endpoint}", "owner": f"eq.{user_id}"}, table="push_subscriptions")
    return {"ok": True}


# Gros fichiers : envoyés par morceaux de 16 Mo. Si la connexion coupe, seul le morceau en cours
# est renvoyé, pas tout le fichier.
TAILLE_MORCEAU = 16 * 1024**2


class Morceaux(BaseModel):
    upload_id: str = Field(min_length=5, max_length=600)
    numeros: list[int] = Field(min_length=1, max_length=16)


class Termine(BaseModel):
    upload_id: str | None = Field(default=None, max_length=600)


def nombre_de_morceaux(fichier) -> int:
    return -(-fichier["size"] // TAILLE_MORCEAU)


@app.post("/files/{fichier_id}/multipart")
def commencer_par_morceaux(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    if fichier["uploaded"]:
        raise HTTPException(409, "Ce fichier est déjà envoyé.")
    try:
        envoi = s3.create_multipart_upload(Bucket=B2_BUCKET, Key=fichier["storage_key"], ContentType=fichier["mime"])
    except s3.exceptions.ClientError:
        raise HTTPException(502, "Le stockage ne répond pas. Réessaie dans un instant.")
    return {"upload_id": envoi["UploadId"], "part_size": TAILLE_MORCEAU, "parts": nombre_de_morceaux(fichier)}


@app.post("/files/{fichier_id}/parts")
def adresses_des_morceaux(fichier_id: uuid.UUID, demande: Morceaux, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    total = nombre_de_morceaux(fichier)
    if fichier["uploaded"] or any(not 1 <= n <= total for n in demande.numeros):
        raise HTTPException(422, "Morceau invalide.")
    return {"urls": {
        str(n): s3.generate_presigned_url(
            "upload_part",
            Params={"Bucket": B2_BUCKET, "Key": fichier["storage_key"], "UploadId": demande.upload_id, "PartNumber": n},
            ExpiresIn=6 * 3600,
        ) for n in demande.numeros
    }}


def assembler_les_morceaux(fichier, upload_id: str):
    """Colle les morceaux reçus en un seul fichier chez Backblaze."""
    morceaux, suite = [], None
    try:
        while True:
            page = s3.list_parts(
                Bucket=B2_BUCKET, Key=fichier["storage_key"], UploadId=upload_id,
                **({"PartNumberMarker": suite} if suite else {}),
            )
            morceaux += [{"PartNumber": p["PartNumber"], "ETag": p["ETag"]} for p in page.get("Parts", [])]
            suite = page.get("NextPartNumberMarker")
            if not page.get("IsTruncated"):
                break
        if len(morceaux) != nombre_de_morceaux(fichier):
            raise HTTPException(409, "Il manque des morceaux du fichier.")
        s3.complete_multipart_upload(
            Bucket=B2_BUCKET, Key=fichier["storage_key"], UploadId=upload_id, MultipartUpload={"Parts": morceaux},
        )
    except s3.exceptions.ClientError:
        raise HTTPException(409, "Le fichier n'est pas arrivé.")


@app.post("/files/{fichier_id}/complete")
def confirmer_envoi(
    fichier_id: uuid.UUID, taches: BackgroundTasks, termine: Termine | None = None,
    user_id: str = Depends(utilisateur),
):
    fichier = mon_fichier(fichier_id, user_id)
    if termine and termine.upload_id and not fichier["uploaded"]:
        assembler_les_morceaux(fichier, termine.upload_id)
    try:
        recu = s3.head_object(Bucket=B2_BUCKET, Key=fichier["storage_key"])
    except s3.exceptions.ClientError:
        raise HTTPException(409, "Le fichier n'est pas arrivé.")
    if recu["ContentLength"] != fichier["size"]:
        effacer(fichier)
        raise HTTPException(409, "Le fichier reçu est incomplet.")
    if not fichier["uploaded"]:  # une seule notification, même si la confirmation arrive deux fois
        base("PATCH", params={"id": f"eq.{fichier['id']}"}, json={"uploaded": True})
        taches.add_task(prevenir_de_l_arrivee, fichier)
        taches.add_task(journal, user_id, "envoi", fichier["name"], fichier["size"])
    return {"ok": True}


@app.get("/files/{fichier_id}/download")
def telecharger(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    return {"url": adresse_de_telechargement(mon_fichier(fichier_id, user_id))}


def adresse_de_telechargement(fichier):
    """Adresse temporaire (1 heure) pour récupérer le fichier chez Backblaze."""
    if not fichier["uploaded"]:
        raise HTTPException(409, "L'envoi de ce fichier n'est pas terminé.")
    return s3.generate_presigned_url(
        "get_object",
        Params={
            "Bucket": B2_BUCKET,
            "Key": fichier["storage_key"],
            "ResponseContentDisposition": f"attachment; filename*=UTF-8''{quote(fichier['name'], safe='')}",
        },
        ExpiresIn=3600,
    )


# Aperçu : images, vidéos, sons et PDF s'affichent sans téléchargement
MAX_VIGNETTE = 15 * 1024**2


def apercu_possible(mime: str) -> bool:
    mime = (mime or "").lower()
    if mime == "image/svg+xml":
        return False  # un SVG peut contenir du code
    return mime.startswith(("image/", "video/", "audio/")) or mime == "application/pdf"


def adresse_d_apercu(fichier):
    return s3.generate_presigned_url(
        "get_object",
        Params={
            "Bucket": B2_BUCKET,
            "Key": fichier["storage_key"],
            "ResponseContentType": fichier["mime"],
            "ResponseContentDisposition": "inline",
        },
        ExpiresIn=3600,
    )


@app.get("/files/{fichier_id}/preview")
def apercu(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    if not fichier["uploaded"]:
        raise HTTPException(409, "L'envoi de ce fichier n'est pas terminé.")
    if not apercu_possible(fichier["mime"]):
        raise HTTPException(415, "Ce type de fichier n'a pas d'aperçu.")
    return {"url": adresse_d_apercu(fichier), "mime": fichier["mime"]}


@app.get("/previews")
def vignettes(user_id: str = Depends(utilisateur)):
    """Adresses des petites images et vidéos de la liste, en un seul appel."""
    lignes = base("GET", params={
        "owner": f"eq.{user_id}", "uploaded": "eq.true", "expires_at": f"gt.{maintenant()}",
        "select": "id,mime,size,storage_key",
    })
    return {
        f["id"]: adresse_d_apercu(f) for f in lignes
        if (f["mime"].startswith("image/") and apercu_possible(f["mime"]) and f["size"] <= MAX_VIGNETTE)
        or f["mime"].startswith("video/")
    }


# 4. Partage par lien
class OptionsLien(BaseModel):
    """Tout ce qui est absent reste inchangé ; null retire la limite."""
    duree_heures: int | None = Field(default=None, ge=1, le=168)
    max_telechargements: int | None = Field(default=None, ge=1, le=1000)
    mot_de_passe: str | None = Field(default=None, max_length=100)  # "" = retirer


class Connexion(BaseModel):
    mot_de_passe: str = Field(default="", max_length=100)


def brouiller(mot_de_passe: str, sel: bytes | None = None) -> str:
    sel = sel or os.urandom(16)
    h = hashlib.scrypt(mot_de_passe.encode(), salt=sel, n=2**14, r=8, p=1, dklen=32)
    return f"{sel.hex()}${h.hex()}"


def mot_de_passe_correct(mot_de_passe: str, stocke: str) -> bool:
    try:
        sel, _ = stocke.split("$")
        return hmac.compare_digest(brouiller(mot_de_passe, bytes.fromhex(sel)), stocke)
    except ValueError:
        return False


ESSAIS = {}  # lien -> (échecs, début de la fenêtre) : freine les essais de mots de passe
MAX_ESSAIS = 8
FENETRE_ESSAIS = 900


def verifier_essais(lien):
    echecs, debut = ESSAIS.get(str(lien), (0, 0))
    if time.time() - debut > FENETRE_ESSAIS:
        ESSAIS.pop(str(lien), None)
    elif echecs >= MAX_ESSAIS:
        raise HTTPException(429, "Trop d'essais. Réessaie dans quelques minutes.")


def noter_echec(lien):
    echecs, debut = ESSAIS.get(str(lien), (0, time.time()))
    ESSAIS[str(lien)] = (echecs + 1, debut)


def date_de(valeur):
    return datetime.fromisoformat(valeur.replace("Z", "+00:00"))


def etat_du_lien(fichier):
    return {
        "token": fichier["share_token"],
        "expires_at": fichier.get("share_expires_at"),
        "max_downloads": fichier.get("share_max_downloads"),
        "downloads": fichier.get("share_downloads") or 0,
        "protected": bool(fichier.get("share_protected")),
    }


def fichier_partage(lien: uuid.UUID):
    lignes = base("GET", params={
        "share_token": f"eq.{lien}",
        "uploaded": "eq.true",
        "expires_at": f"gt.{maintenant()}",
    })
    if not lignes:
        raise HTTPException(404, "Ce lien n'est plus valable.")
    fichier = lignes[0]
    fin = fichier.get("share_expires_at")
    if fin and date_de(fin) <= datetime.now(timezone.utc):
        raise HTTPException(404, "Ce lien a expiré.")
    limite = fichier.get("share_max_downloads")
    if limite and (fichier.get("share_downloads") or 0) >= limite:
        raise HTTPException(410, "Ce lien a atteint sa limite de téléchargements.")
    return fichier


@app.post("/files/{fichier_id}/share")
def creer_lien(fichier_id: uuid.UUID, options: OptionsLien | None = None, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    if not fichier["uploaded"]:
        raise HTTPException(409, "L'envoi de ce fichier n'est pas terminé.")
    modif = {}
    if not fichier.get("share_token"):
        modif["share_token"] = str(uuid.uuid4())
    if options is not None:
        envoyes = options.model_fields_set
        if "duree_heures" in envoyes:
            modif["share_expires_at"] = (
                (datetime.now(timezone.utc) + timedelta(hours=options.duree_heures)).isoformat()
                if options.duree_heures else None
            )
        if "max_telechargements" in envoyes:
            modif["share_max_downloads"] = options.max_telechargements
            if options.max_telechargements != fichier.get("share_max_downloads"):
                modif["share_downloads"] = 0
        if "mot_de_passe" in envoyes:
            mdp = (options.mot_de_passe or "").strip()
            modif["share_password"] = brouiller(mdp) if mdp else None
            modif["share_protected"] = bool(mdp)
    if modif:
        nouveau_lien = "share_token" in modif
        try:
            fichier = base("PATCH", params={"id": f"eq.{fichier['id']}"}, json=modif)[0]
        except HTTPException:
            raise HTTPException(503, "Les options de lien ne sont pas encore activées (liens.sql).")
        if nouveau_lien:
            journal(user_id, "partage", fichier["name"], fichier["size"])
    return etat_du_lien(fichier)


@app.delete("/files/{fichier_id}/share")
def arreter_partage(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    base("PATCH", params={"id": f"eq.{fichier['id']}"}, json={"share_token": None})
    return {"ok": True}


@app.get("/shared/{lien}")
def voir_lien(lien: uuid.UUID):
    """Sans compte : seulement le nom, la taille, l'expiration et si un mot de passe est demandé."""
    fichier = fichier_partage(lien)
    fin = min(date_de(fichier["expires_at"]), date_de(fichier["share_expires_at"])) \
        if fichier.get("share_expires_at") else date_de(fichier["expires_at"])
    limite = fichier.get("share_max_downloads")
    return {
        "name": fichier["name"], "size": fichier["size"], "expires_at": fin.isoformat(),
        "protected": bool(fichier.get("share_protected")),
        "remaining": (limite - (fichier.get("share_downloads") or 0)) if limite else None,
    }


def delivrer(lien, mot_de_passe):
    fichier = fichier_partage(lien)
    if fichier.get("share_protected"):
        verifier_essais(lien)
        if not mot_de_passe_correct(mot_de_passe, fichier.get("share_password") or ""):
            noter_echec(lien)
            raise HTTPException(403, "Mot de passe incorrect.")
    limite = fichier.get("share_max_downloads")
    if limite:
        # Le compteur n'augmente que si personne d'autre n'a pris la dernière place entre-temps
        deja = fichier.get("share_downloads") or 0
        pris = base("PATCH", params={"id": f"eq.{fichier['id']}", "share_downloads": f"eq.{deja}"},
                    json={"share_downloads": deja + 1})
        if not pris:
            return delivrer(lien, mot_de_passe)
    elif "share_downloads" in fichier:
        base("PATCH", params={"id": f"eq.{fichier['id']}"}, json={"share_downloads": (fichier["share_downloads"] or 0) + 1})
    journal(fichier["owner"], "telechargement", fichier["name"], fichier["size"], "par un utilisateur Tubbish")
    return {"url": adresse_de_telechargement(fichier)}


@app.get("/shared/{lien}/download")
def telecharger_lien(lien: uuid.UUID, user_id: str = Depends(utilisateur)):
    """Ancienne adresse, pour les liens sans mot de passe."""
    return delivrer(lien, "")


@app.post("/shared/{lien}/download")
def telecharger_lien_protege(lien: uuid.UUID, connexion: Connexion, user_id: str = Depends(utilisateur)):
    """Avec un compte : toute personne qui a le lien (et le mot de passe s'il y en a un) peut télécharger."""
    return delivrer(lien, connexion.mot_de_passe)


@app.delete("/files/{fichier_id}")
def supprimer(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    effacer(mon_fichier(fichier_id, user_id))
    return {"ok": True}
