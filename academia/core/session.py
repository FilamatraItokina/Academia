"""Contexte de session active, contrôle RBAC et préférences UI persistées."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from academia.config.paths import get_preferences_path
from academia.core.errors import ForbiddenError


@dataclass
class ActorContext:
    id: int
    email: str
    first_name: str
    last_name: str
    phone: str | None
    avatar_url: str | None
    is_active: bool
    role_codes: list[str] = field(default_factory=list)
    role_names: list[str] = field(default_factory=list)
    permissions: list[str] = field(default_factory=list)

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()

    @property
    def primary_role_name(self) -> str:
        return self.role_names[0] if self.role_names else "Utilisateur"

    def has_permission(self, permission_code: str) -> bool:
        return permission_code in self.permissions

    def require_permission(self, permission_code: str, message: str | None = None) -> None:
        if not self.has_permission(permission_code):
            raise ForbiddenError(
                message or f"Permission requise manquante : {permission_code}"
            )


def load_ui_preferences() -> dict[str, Any]:
    path = get_preferences_path()
    defaults: dict[str, Any] = {
        "appearance_mode": "light",
        "sidebar_collapsed": False,
        "last_email": "",
    }
    if not path.exists():
        return defaults
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return defaults
        mode = str(data.get("appearance_mode", "light")).lower()
        defaults["appearance_mode"] = "dark" if mode == "dark" else "light"
        defaults["sidebar_collapsed"] = bool(data.get("sidebar_collapsed", False))
        defaults["last_email"] = str(data.get("last_email", ""))
        return defaults
    except Exception:
        return defaults


def save_ui_preferences(updates: dict[str, Any]) -> dict[str, Any]:
    prefs = load_ui_preferences()
    prefs.update(updates)
    path = get_preferences_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(prefs, indent=2, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    return prefs
