"""Hachage scrypt compatible, validation CSV et gestion sécurisée des photos locales."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import shutil
from pathlib import Path

from academia.config.paths import get_photos_dir
from academia.core.errors import ValidationError

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 64
ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024


def hash_local_password(password: str) -> str:
    """Génère un hash scrypt$salt$hex compatible avec Node crypto.scryptSync."""
    if not password or len(password) < 6:
        raise ValidationError("Le mot de passe doit contenir au moins 6 caractères.")
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        maxmem=64 * 1024 * 1024,
        dklen=SCRYPT_DKLEN,
    ).hex()
    return f"scrypt${salt}${derived}"


def verify_local_password(password: str, stored_hash: str) -> bool:
    """Vérifie un mot de passe en temps constant contre un hash scrypt$salt$hex."""
    if not stored_hash:
        return False
    parts = stored_hash.split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    _, salt, expected_hex = parts
    if not salt or not expected_hex:
        return False
    try:
        expected_bytes = bytes.fromhex(expected_hex)
        actual_bytes = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt.encode("utf-8"),
            n=SCRYPT_N,
            r=SCRYPT_R,
            p=SCRYPT_P,
            maxmem=64 * 1024 * 1024,
            dklen=len(expected_bytes),
        )
        if len(actual_bytes) != len(expected_bytes):
            return False
        return hmac.compare_digest(actual_bytes, expected_bytes)
    except Exception:
        return False


def sanitize_csv_cell(value: object) -> str:
    """Neutralise l'injection de formules tableur et les retours à la ligne."""
    raw = "" if value is None else str(value)
    raw = raw.replace("\r\n", " ").replace("\n", " ").replace("\r", " ")
    if raw and raw[0] in ("=", "+", "-", "@", "\t"):
        raw = "'" + raw
    return raw


def quote_csv_cell(value: object) -> str:
    """Sanitize et entoure la cellule de guillemets CSV échappés."""
    return '"' + sanitize_csv_cell(value).replace('"', '""') + '"'


def is_valid_email(email: str) -> bool:
    return bool(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email.strip()))


def is_valid_iso_date(value: str) -> bool:
    return bool(re.match(r"^\d{4}-\d{2}-\d{2}$", value.strip()))


def import_student_photo(source_path: str | Path, matricule: str) -> str:
    """Copie une photo locale validée dans AppData/photos et retourne le nom de fichier sécurisé."""
    src = Path(source_path).expanduser().resolve()
    if not src.exists() or not src.is_file():
        raise ValidationError("Le fichier image sélectionné est introuvable.")
    ext = src.suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise ValidationError("Format d'image non supporté (PNG, JPG, WEBP ou GIF uniquement).")
    if src.stat().st_size > MAX_IMAGE_BYTES:
        raise ValidationError("L'image ne doit pas dépasser 5 Mo.")

    safe_mat = re.sub(r"[^A-Za-z0-9_-]", "", matricule) or "student"
    token = secrets.token_hex(4)
    dest_name = f"{safe_mat}_{token}{ext}"
    dest = get_photos_dir() / dest_name
    shutil.copy2(src, dest)
    return dest_name


def save_student_photo_bytes(raw_bytes: bytes, ext: str, matricule: str) -> str:
    """Valide et enregistre des octets d'image envoyés depuis l'interface HTML vers AppData/photos."""
    ext_norm = ext.lower() if ext.startswith(".") else f".{ext.lower()}"
    if ext_norm not in ALLOWED_IMAGE_EXTS:
        raise ValidationError("Format d'image non supporté (PNG, JPG, WEBP ou GIF uniquement).")
    if not raw_bytes or len(raw_bytes) > MAX_IMAGE_BYTES:
        raise ValidationError("L'image doit être non vide et ne pas dépasser 5 Mo.")
    safe_mat = re.sub(r"[^A-Za-z0-9_-]", "", matricule) or "student"
    token = secrets.token_hex(4)
    dest_name = f"{safe_mat}_{token}{ext_norm}"
    dest = get_photos_dir() / dest_name
    dest.write_bytes(raw_bytes)
    return dest_name


def resolve_local_photo_path(photo_ref: str | None) -> Path | None:
    """Résout de façon confinée une référence photo stockée en base vers AppData/photos."""
    if not photo_ref:
        return None
    ref = photo_ref.strip()
    if not ref or ref.startswith(("http://", "https://", "data:")):
        return None
    photos_dir = get_photos_dir().resolve()
    candidate = (photos_dir / Path(ref).name).resolve()
    if candidate.parent != photos_dir or not candidate.exists():
        return None
    return candidate
