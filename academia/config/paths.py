"""Résolution multiplateforme des chemins utilisateur (AppData) et des ressources PyInstaller."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def is_frozen() -> bool:
    """Indique si l'application tourne depuis un binaire PyInstaller."""
    return bool(getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"))


def get_resource_dir() -> Path:
    """Retourne le répertoire contenant les ressources embarquées (icônes, assets)."""
    if is_frozen():
        return Path(getattr(sys, "_MEIPASS"))
    return Path(__file__).resolve().parent.parent.parent


def get_asset_path(*parts: str) -> Path:
    """Retourne le chemin absolu vers une ressource dans assets/."""
    return get_resource_dir() / "assets" / Path(*parts)


def get_webui_dir() -> Path:
    """Retourne le dossier contenant l'interface Web (HTML/CSS/JS)."""
    candidate = get_resource_dir() / "academia" / "webui"
    if candidate.exists():
        return candidate
    return Path(__file__).resolve().parent.parent / "webui"


def get_user_data_dir() -> Path:
    """Retourne le dossier persistant spécifique à l'OS pour stocker la base SQLite et les photos."""
    override = os.environ.get("ACADEMIA_DATA_DIR", "").strip()
    if override:
        path = Path(override).expanduser().resolve()
        path.mkdir(parents=True, exist_ok=True)
        return path

    # En mode développement depuis le dépôt, utilise ./data si présent ou créé
    if not is_frozen() and (Path.cwd() / "pyproject.toml").exists():
        dev_data = Path.cwd() / "data"
        dev_data.mkdir(parents=True, exist_ok=True)
        return dev_data

    if sys.platform == "win32":
        base = Path(os.environ.get("APPDATA") or (Path.home() / "AppData" / "Roaming"))
        data_dir = base / "Academia"
    elif sys.platform == "darwin":
        data_dir = Path.home() / "Library" / "Application Support" / "Academia"
    else:
        xdg = os.environ.get("XDG_DATA_HOME", "").strip()
        base = Path(xdg) if xdg else (Path.home() / ".local" / "share")
        data_dir = base / "academia"

    data_dir.mkdir(parents=True, exist_ok=True)
    return data_dir


def get_database_path() -> Path:
    """Retourne le chemin du fichier SQLite actif."""
    override = os.environ.get("ACADEMIA_DB_PATH", "").strip()
    if override:
        p = Path(override).expanduser().resolve()
        p.parent.mkdir(parents=True, exist_ok=True)
        return p
    return get_user_data_dir() / "academia.db"


def get_photos_dir() -> Path:
    """Retourne le dossier de stockage local des photos élèves."""
    photos = get_user_data_dir() / "photos"
    photos.mkdir(parents=True, exist_ok=True)
    return photos


def get_backups_dir() -> Path:
    """Retourne le dossier par défaut des sauvegardes locales."""
    backups = get_user_data_dir() / "backups"
    backups.mkdir(parents=True, exist_ok=True)
    return backups


def get_preferences_path() -> Path:
    """Retourne le chemin du fichier de préférences UI (thème, barre latérale)."""
    return get_user_data_dir() / "preferences.json"
