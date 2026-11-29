"""Serveur de Tubbish : il vérifie les droits et délivre des adresses temporaires.

Les fichiers vont directement du navigateur vers Backblaze, sans passer par ici.
"""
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
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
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
def base(method, params=None, json=None):
    """Lit ou modifie la table "files" avec la clé secrète."""
    reponse = httpx.request(
        method,
        f"{SUPABASE_URL}/rest/v1/files",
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


@app.get("/health")
def sante(taches: BackgroundTasks):
    taches.add_task(nettoyer)  # exécuté après la réponse
    return {"ok": True, **etat}


@app.post("/uploads")
def preparer_envoi(fichier: NouveauFichier, user_id: str = Depends(utilisateur)):
    actifs = base("GET", params={"select": "owner,size", "expires_at": f"gt.{maintenant()}"})
    if sum(f["size"] for f in actifs if f["owner"] == user_id) + fichier.size > MAX_PAR_PERSONNE:
        raise HTTPException(413, "Ton dépôt est plein (3 Go maximum).")
    if sum(f["size"] for f in actifs) + fichier.size > MAX_TOTAL:
        raise HTTPException(507, "Tubbish n'a plus assez de place pour le moment.")

    mime = fichier.mime or "application/octet-stream"
    cle = f"{user_id}/{uuid.uuid4()}"
    ligne = base("POST", json={
        "owner": user_id, "name": fichier.name, "size": fichier.size,
        "mime": mime, "storage_key": cle,
    })[0]
    adresse = s3.generate_presigned_url(
        "put_object",
        Params={"Bucket": B2_BUCKET, "Key": cle, "ContentType": mime, "ContentLength": fichier.size},
        ExpiresIn=6 * 3600,
    )
    return {"id": ligne["id"], "upload_url": adresse, "content_type": mime}


@app.post("/files/{fichier_id}/complete")
def confirmer_envoi(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    try:
        recu = s3.head_object(Bucket=B2_BUCKET, Key=fichier["storage_key"])
    except s3.exceptions.ClientError:
        raise HTTPException(409, "Le fichier n'est pas arrivé.")
    if recu["ContentLength"] != fichier["size"]:
        effacer(fichier)
        raise HTTPException(409, "Le fichier reçu est incomplet.")
    base("PATCH", params={"id": f"eq.{fichier['id']}"}, json={"uploaded": True})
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


# 4. Partage par lien
def fichier_partage(lien: uuid.UUID):
    lignes = base("GET", params={
        "share_token": f"eq.{lien}",
        "uploaded": "eq.true",
        "expires_at": f"gt.{maintenant()}",
    })
    if not lignes:
        raise HTTPException(404, "Ce lien n'est plus valable.")
    return lignes[0]


@app.post("/files/{fichier_id}/share")
def creer_lien(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    if not fichier["uploaded"]:
        raise HTTPException(409, "L'envoi de ce fichier n'est pas terminé.")
    lien = fichier.get("share_token")
    if not lien:
        lien = str(uuid.uuid4())
        base("PATCH", params={"id": f"eq.{fichier['id']}"}, json={"share_token": lien})
    return {"token": lien}


@app.delete("/files/{fichier_id}/share")
def arreter_partage(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    fichier = mon_fichier(fichier_id, user_id)
    base("PATCH", params={"id": f"eq.{fichier['id']}"}, json={"share_token": None})
    return {"ok": True}


@app.get("/shared/{lien}")
def voir_lien(lien: uuid.UUID):
    """Sans compte : seulement le nom, la taille et la date d'expiration."""
    fichier = fichier_partage(lien)
    return {champ: fichier[champ] for champ in ("name", "size", "expires_at")}


@app.get("/shared/{lien}/download")
def telecharger_lien(lien: uuid.UUID, user_id: str = Depends(utilisateur)):
    """Avec un compte : toute personne qui a le lien peut télécharger."""
    return {"url": adresse_de_telechargement(fichier_partage(lien))}


@app.delete("/files/{fichier_id}")
def supprimer(fichier_id: uuid.UUID, user_id: str = Depends(utilisateur)):
    effacer(mon_fichier(fichier_id, user_id))
    return {"ok": True}
