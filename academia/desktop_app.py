"""Lanceur bureautique natif pywebview (+ pont de boîtes de dialogue OS et mode --browser)."""

from __future__ import annotations

import os
import sys
import time
import webbrowser
from pathlib import Path
from typing import Any

from academia.config.paths import get_asset_path
from academia.core.errors import AuthError
from academia.services.grade_service import export_class_term_summary_csv
from academia.services.report_card_service import (
    export_class_report_cards_batch,
    export_single_report_card,
)
from academia.services.settings_service import export_database_backup, import_database_restore
from academia.services.student_service import export_students_csv
from academia.web_server import AcademiaLocalServer


def _dialog_type(webview_mod: Any, kind: str) -> Any:
    fd = getattr(webview_mod, "FileDialog", None)
    if fd is not None and hasattr(fd, kind):
        return getattr(fd, kind)
    legacy = {"SAVE": "SAVE_DIALOG", "OPEN": "OPEN_DIALOG", "FOLDER": "FOLDER_DIALOG"}[kind]
    return getattr(webview_mod, legacy)


class DesktopBridge:
    """Méthodes Python exposées à l'interface HTML via window.pywebview.api."""

    def __init__(self, server: AcademiaLocalServer) -> None:
        self._server = server
        self._window: Any = None

    def attach_window(self, window: Any) -> None:
        self._window = window

    def _require_actor(self, token: str):
        actor = self._server.resolve_actor(token)
        if not actor:
            raise AuthError("Session expirée ou non authentifiée.")
        return actor

    def ping(self) -> dict[str, Any]:
        return {"native": True, "platform": sys.platform}

    def save_report_card(
        self,
        token: str,
        report_card_id: int,
        fmt: str,
        default_filename: str,
    ) -> dict[str, Any]:
        import webview

        actor = self._require_actor(token)
        ext = "docx" if fmt.lower() in {"docx", "word"} else "pdf"
        file_types = (
            ("Document Word (*.docx)",) if ext == "docx" else ("Document PDF (*.pdf)",)
        )
        result = self._window.create_file_dialog(
            _dialog_type(webview, "SAVE"),
            save_filename=default_filename,
            file_types=file_types,
        )
        if not result:
            return {"cancelled": True}
        dest = result[0] if isinstance(result, (list, tuple)) else result
        out = export_single_report_card(int(report_card_id), dest, ext, actor, self._server.db_path)
        return {"cancelled": False, "path": str(out)}

    def save_report_cards_batch(
        self,
        token: str,
        class_id: int,
        term_id: int,
        fmt: str,
    ) -> dict[str, Any]:
        import webview

        actor = self._require_actor(token)
        result = self._window.create_file_dialog(_dialog_type(webview, "FOLDER"))
        if not result:
            return {"cancelled": True}
        folder = result[0] if isinstance(result, (list, tuple)) else result
        paths = export_class_report_cards_batch(
            int(class_id), int(term_id), folder, fmt, actor, self._server.db_path
        )
        return {"cancelled": False, "count": len(paths), "dir": str(folder)}

    def save_students_csv(self, token: str, filters: dict[str, Any]) -> dict[str, Any]:
        import webview

        actor = self._require_actor(token)
        actor.require_permission("students:read")
        result = self._window.create_file_dialog(
            _dialog_type(webview, "SAVE"),
            save_filename="eleves_academia.csv",
            file_types=("Fichier CSV (*.csv)",),
        )
        if not result:
            return {"cancelled": True}
        dest = Path(result[0] if isinstance(result, (list, tuple)) else result)
        csv_text = export_students_csv(
            search=str(filters.get("search", "")),
            academic_year_id=filters.get("academic_year_id") or None,
            class_id=filters.get("class_id") or None,
            include_archived=bool(filters.get("include_archived", False)),
            db_path=self._server.db_path,
        )
        dest.write_text(csv_text, encoding="utf-8")
        return {"cancelled": False, "path": str(dest)}

    def save_grades_csv(self, token: str, class_id: int, term_id: int) -> dict[str, Any]:
        import webview

        actor = self._require_actor(token)
        actor.require_permission("grades:read")
        result = self._window.create_file_dialog(
            _dialog_type(webview, "SAVE"),
            save_filename=f"notes_classe_{class_id}_periode_{term_id}.csv",
            file_types=("Fichier CSV (*.csv)",),
        )
        if not result:
            return {"cancelled": True}
        dest = Path(result[0] if isinstance(result, (list, tuple)) else result)
        raw = export_class_term_summary_csv(int(class_id), int(term_id), self._server.db_path)
        dest.write_bytes(raw)
        return {"cancelled": False, "path": str(dest)}

    def save_database_backup(self, token: str) -> dict[str, Any]:
        import webview

        actor = self._require_actor(token)
        result = self._window.create_file_dialog(
            _dialog_type(webview, "SAVE"),
            save_filename="academia_sauvegarde.db",
            file_types=("Base SQLite (*.db)",),
        )
        if not result:
            return {"cancelled": True}
        dest = result[0] if isinstance(result, (list, tuple)) else result
        out = export_database_backup(dest, actor, self._server.db_path)
        return {"cancelled": False, "path": str(out)}

    def restore_database_backup(self, token: str) -> dict[str, Any]:
        import webview

        actor = self._require_actor(token)
        result = self._window.create_file_dialog(
            _dialog_type(webview, "OPEN"),
            allow_multiple=False,
            file_types=("Base SQLite (*.db)",),
        )
        if not result:
            return {"cancelled": True}
        src = result[0] if isinstance(result, (list, tuple)) else result
        import_database_restore(src, actor, self._server.db_path)
        return {"cancelled": False, "source": str(src)}


def run_desktop_app(use_browser: bool = False) -> int:
    """Démarre le serveur local et ouvre l'interface HTML/CSS dans pywebview (ou le navigateur)."""
    server = AcademiaLocalServer()
    url = server.start()

    if use_browser:
        print(f"Académia ouvert sur {url}")
        webbrowser.open(url)
        try:
            while True:
                time.sleep(0.5)
        except KeyboardInterrupt:
            server.stop()
            return 0

    try:
        import webview
    except ImportError as exc:
        print(
            "pywebview n'est pas installé (pip install -r requirements.txt). "
            f"Ouverture dans le navigateur local : {url} ({exc})"
        )
        webbrowser.open(url)
        try:
            while True:
                time.sleep(0.5)
        except KeyboardInterrupt:
            server.stop()
            return 0

    bridge = DesktopBridge(server)
    icon_path = get_asset_path("icons", "icon.png")
    window = webview.create_window(
        title="Académia — Gestion Scolaire",
        url=url,
        js_api=bridge,
        width=1380,
        height=840,
        min_size=(1120, 700),
        text_select=True,
    )
    bridge.attach_window(window)

    start_kwargs: dict[str, Any] = {"debug": bool(os.environ.get("ACADEMIA_DEBUG"))}
    if sys.platform.startswith("linux") and icon_path.exists():
        start_kwargs["icon"] = str(icon_path)

    try:
        webview.start(**start_kwargs)
    finally:
        server.stop()
    return 0
