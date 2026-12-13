"""Serveur HTTP local bouclé (127.0.0.1) exposant l'interface HTML/CSS/JS et l'API métier SQLite."""

from __future__ import annotations

import base64
import json
import mimetypes
import re
import secrets
import tempfile
import threading
from dataclasses import asdict
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from academia.config.paths import get_asset_path, get_webui_dir
from academia.core.errors import (
    AuthError,
    ConflictError,
    DomainError,
    ForbiddenError,
    NotFoundError,
    ValidationError,
)
from academia.core.security import resolve_local_photo_path
from academia.core.session import ActorContext, load_ui_preferences, save_ui_preferences
from academia.db.connection import init_database
from academia.db.seed_demo import seed_demo_data
from academia.services.academic_year_service import (
    activate_academic_year,
    add_term,
    close_academic_year,
    create_academic_year,
    delete_academic_year,
    delete_term,
    duplicate_academic_year,
    list_academic_years,
    reopen_academic_year,
    set_current_term,
    update_academic_year,
    update_term,
)
from academia.services.attendance_service import (
    delete_attendance_record,
    get_class_attendance_analytics,
    get_class_roll_for_date,
    get_daily_attendance_summary,
    save_class_roll_bulk,
    update_attendance_record,
)
from academia.services.audit_service import list_audit_logs
from academia.services.auth_service import (
    change_own_password,
    log_logout,
    login_local,
    needs_initial_setup,
    refresh_actor_context,
    setup_initial_admin,
    update_own_profile,
)
from academia.services.class_service import (
    create_class,
    create_classroom,
    create_level,
    create_series,
    delete_class,
    delete_classroom,
    delete_level,
    delete_series,
    initialize_default_levels,
    initialize_default_series,
    list_classes,
    list_classrooms,
    list_levels,
    list_series,
    update_class,
    update_classroom,
    update_level,
    update_series,
)
from academia.services.event_service import create_event, delete_event, list_events, update_event
from academia.services.grade_service import (
    create_assessment,
    delete_assessment,
    export_class_term_summary_csv,
    get_assessment_grade_sheet,
    get_class_term_summary,
    get_grades_analytics,
    get_my_published_grades,
    list_assessments,
    save_grades_bulk,
    update_assessment,
)
from academia.services.guardian_service import (
    create_guardian,
    delete_guardian,
    link_student_to_guardian,
    list_guardians,
    unlink_student_from_guardian,
    update_guardian,
)
from academia.services.report_card_service import (
    delete_report_card,
    export_class_report_cards_zip,
    export_single_report_card,
    generate_class_report_cards,
    get_report_card_detail,
    list_class_report_cards,
    list_my_validated_report_cards,
    reopen_report_card,
    update_report_card_remarks,
    validate_all_class_report_cards,
    validate_report_card,
)
from academia.services.search_service import get_dashboard_overview, global_quick_search
from academia.services.settings_service import (
    export_database_backup,
    get_database_stats,
    get_school_settings,
    import_database_restore,
    update_school_settings,
)
from academia.services.student_service import (
    create_student,
    delete_enrollment,
    delete_student,
    enroll_student,
    export_students_csv,
    get_student_dossier,
    import_students_from_csv,
    list_students,
    update_enrollment,
    update_student,
)
from academia.services.subject_service import (
    assign_subject_to_class,
    copy_curriculum_from_class,
    create_subject,
    delete_subject,
    get_class_curriculum,
    list_subjects,
    remove_class_subject,
    update_class_subject,
    update_subject,
)
from academia.services.teacher_service import create_teacher, delete_teacher, list_teachers, update_teacher
from academia.services.timetable_service import (
    clear_class_timetable,
    copy_class_timetable,
    create_timetable_slot,
    delete_timetable_slot,
    get_class_timetable,
    get_classroom_timetable,
    get_my_timetable,
    get_teacher_timetable,
    update_timetable_slot,
)
from academia.services.user_service import (
    create_user,
    delete_user,
    list_permissions,
    list_roles,
    list_users,
    set_user_password,
    update_role_permissions,
    update_user,
)


def _actor_to_dict(actor: ActorContext) -> dict[str, Any]:
    d = asdict(actor)
    d["full_name"] = actor.full_name
    d["primary_role_name"] = actor.primary_role_name
    return d


def _parse_int(value: str | None, default: int | None = None) -> int | None:
    if value is None or str(value).strip() == "":
        return default
    try:
        return int(value)
    except ValueError as exc:
        raise ValidationError(f"Identifiant numérique invalide : {value}") from exc


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return str(value).strip().lower() in {"1", "true", "yes", "oui"}


class _ReusableHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


class AcademiaLocalServer:
    """Serveur HTTP multithread local pour l'interface HTML/CSS/JS d'Académia."""

    def __init__(self, db_path: Path | str | None = None, port: int = 0, host: str = "127.0.0.1") -> None:
        self.db_path = db_path
        init_database(self.db_path)
        self.launch_token = secrets.token_urlsafe(24)
        self._sessions_lock = threading.Lock()
        self._sessions: dict[str, int] = {}
        self._httpd: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self._requested_port = port
        self._host = host

    @property
    def port(self) -> int:
        if not self._httpd:
            raise RuntimeError("Le serveur local n'est pas démarré.")
        return int(self._httpd.server_address[1])

    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def create_session(self, user_id: int) -> str:
        token = secrets.token_urlsafe(32)
        with self._sessions_lock:
            self._sessions[token] = user_id
        return token

    def invalidate_session(self, token: str) -> None:
        with self._sessions_lock:
            self._sessions.pop(token, None)

    def resolve_actor(self, token: str | None) -> ActorContext | None:
        if not token:
            return None
        with self._sessions_lock:
            uid = self._sessions.get(token)
        if uid is None:
            return None
        actor = refresh_actor_context(uid, self.db_path)
        if not actor or not actor.is_active:
            self.invalidate_session(token)
            return None
        return actor

    def switch_database(self, new_db_path: Path | str) -> Path:
        """Bascule le serveur local vers une autre base SQLite et invalide les sessions actives."""
        resolved = init_database(new_db_path)
        self.db_path = resolved
        with self._sessions_lock:
            self._sessions.clear()
        return resolved

    def start(self) -> str:
        if self._httpd is not None:
            return self.base_url

        server_ref = self

        class _RequestHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: Any) -> None:
                return  # Silencieux en production desktop

            def _drain_unread_body(self) -> None:
                if getattr(self, "_body_consumed", False):
                    return
                self._body_consumed = True
                try:
                    length = int(self.headers.get("Content-Length", "0") or "0")
                except ValueError:
                    length = 0
                if 0 < length <= 2 * 1024 * 1024:
                    self.rfile.read(length)
                elif length > 2 * 1024 * 1024:
                    self.close_connection = True

            def _send_bytes(
                self,
                status: int,
                body: bytes,
                content_type: str,
                extra_headers: dict[str, str] | None = None,
            ) -> None:
                self._drain_unread_body()
                self.send_response(status)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                if extra_headers:
                    for k, v in extra_headers.items():
                        self.send_header(k, v)
                self.end_headers()
                self.wfile.write(body)
                self.wfile.flush()

            def _send_json(self, status: int, payload: Any) -> None:
                raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
                self._send_bytes(status, raw, "application/json; charset=utf-8")

            def _read_json(self) -> dict[str, Any]:
                self._body_consumed = True
                length = int(self.headers.get("Content-Length", "0") or "0")
                if length <= 0:
                    return {}
                if length > 25 * 1024 * 1024:
                    self.close_connection = True
                    raise ValidationError("Charge utile trop volumineuse (max 25 Mo).")
                raw = self.rfile.read(length)
                try:
                    data = json.loads(raw.decode("utf-8"))
                except Exception as exc:
                    raise ValidationError("Corps JSON invalide.") from exc
                if not isinstance(data, dict):
                    raise ValidationError("Un objet JSON est attendu.")
                return data

            def _extract_tokens(self, qs: dict[str, list[str]]) -> tuple[str | None, str | None]:
                launch = self.headers.get("X-Academia-Launch") or (qs.get("launch", [None])[0])
                auth_header = self.headers.get("Authorization", "")
                bearer = None
                if auth_header.startswith("Bearer "):
                    bearer = auth_header[7:].strip()
                elif qs.get("token"):
                    bearer = qs["token"][0]
                return launch, bearer

            def _require_launch(self, qs: dict[str, list[str]]) -> None:
                launch, _ = self._extract_tokens(qs)
                if launch != server_ref.launch_token:
                    raise ForbiddenError("Jeton applicatif local manquant ou invalide.")

            def _require_actor(self, qs: dict[str, list[str]]) -> tuple[ActorContext, str]:
                self._require_launch(qs)
                _, bearer = self._extract_tokens(qs)
                actor = server_ref.resolve_actor(bearer)
                if not actor or not bearer:
                    raise AuthError("Session expirée ou non authentifiée.")
                return actor, bearer

            def _serve_static(self, raw_path: str) -> None:
                if raw_path in {"/", "/index.html"}:
                    idx_path = get_webui_dir() / "index.html"
                    if not idx_path.exists():
                        self._send_bytes(404, b"index.html introuvable", "text/plain; charset=utf-8")
                        return
                    html = idx_path.read_text(encoding="utf-8")
                    meta = f'<meta name="academia-launch" content="{server_ref.launch_token}" />'
                    html = html.replace("<!-- ACADEMIA_LAUNCH_META -->", meta)
                    self._send_bytes(200, html.encode("utf-8"), "text/html; charset=utf-8")
                    return

                if raw_path.startswith("/assets/"):
                    rel_parts = [p for p in unquote(raw_path[len("/assets/"):]).split("/") if p]
                    base = get_asset_path().resolve()
                    target = (base / Path(*rel_parts)).resolve()
                else:
                    rel_parts = [p for p in unquote(raw_path.lstrip("/")).split("/") if p]
                    base = get_webui_dir().resolve()
                    target = (base / Path(*rel_parts)).resolve()

                if target != base and base not in target.parents:
                    self._send_bytes(403, b"Forbidden", "text/plain")
                    return
                if not target.exists() or not target.is_file():
                    self._send_bytes(404, b"Not Found", "text/plain")
                    return
                ctype, _ = mimetypes.guess_type(str(target))
                if target.suffix == ".js":
                    ctype = "application/javascript; charset=utf-8"
                elif target.suffix == ".css":
                    ctype = "text/css; charset=utf-8"
                self._send_bytes(200, target.read_bytes(), ctype or "application/octet-stream")

            def _handle_api(self, method: str) -> None:
                self._body_consumed = False
                parsed = urlparse(self.path)
                path = parsed.path
                qs = parse_qs(parsed.query)

                def q1(key: str, default: str | None = None) -> str | None:
                    vals = qs.get(key)
                    return vals[0] if vals else default

                try:
                    # 1. Bootstrap & Préférences (protégés par launch_token)
                    if method == "GET" and path == "/api/bootstrap":
                        self._require_launch(qs)
                        _, bearer = self._extract_tokens(qs)
                        actor = server_ref.resolve_actor(bearer)
                        self._send_json(
                            200,
                            {
                                "needs_setup": needs_initial_setup(server_ref.db_path),
                                "school": get_school_settings(server_ref.db_path),
                                "preferences": load_ui_preferences(),
                                "actor": _actor_to_dict(actor) if actor else None,
                            },
                        )
                        return

                    if method == "POST" and path == "/api/preferences":
                        self._require_launch(qs)
                        body = self._read_json()
                        allowed = {
                            k: body[k]
                            for k in ("appearance_mode", "sidebar_collapsed", "last_email")
                            if k in body
                        }
                        self._send_json(200, save_ui_preferences(allowed))
                        return

                    # 2. Authentification & Setup initial
                    if method == "POST" and path == "/api/auth/setup":
                        self._require_launch(qs)
                        body = self._read_json()
                        actor = setup_initial_admin(
                            school_name=str(body.get("school_name", "")),
                            school_type=str(body.get("school_type", "LYCEE_COLLEGE")),
                            academic_system=str(body.get("academic_system", "TRIMESTER")),
                            grading_scale=int(body.get("grading_scale", 20)),
                            first_name=str(body.get("first_name", "")),
                            last_name=str(body.get("last_name", "")),
                            email=str(body.get("email", "")),
                            password=str(body.get("password", "")),
                            db_path=server_ref.db_path,
                        )
                        token = server_ref.create_session(actor.id)
                        save_ui_preferences({"last_email": actor.email})
                        self._send_json(201, {"token": token, "actor": _actor_to_dict(actor)})
                        return

                    if method == "POST" and path == "/api/auth/login":
                        self._require_launch(qs)
                        body = self._read_json()
                        actor = login_local(
                            str(body.get("email", "")),
                            str(body.get("password", "")),
                            db_path=server_ref.db_path,
                        )
                        token = server_ref.create_session(actor.id)
                        save_ui_preferences({"last_email": actor.email})
                        self._send_json(200, {"token": token, "actor": _actor_to_dict(actor)})
                        return

                    if method == "POST" and path == "/api/demo/seed":
                        self._require_launch(qs)
                        _, bearer = self._extract_tokens(qs)
                        actor = server_ref.resolve_actor(bearer)
                        if not needs_initial_setup(server_ref.db_path):
                            if not actor:
                                raise AuthError("Authentification requise.")
                            actor.require_permission("settings:manage")
                        res = seed_demo_data(server_ref.db_path)
                        self._send_json(200, res)
                        return

                    # Routes authentifiées
                    actor, bearer = self._require_actor(qs)

                    if method == "POST" and path == "/api/auth/logout":
                        log_logout(actor, server_ref.db_path)
                        server_ref.invalidate_session(bearer)
                        self._send_json(200, {"ok": True})
                        return

                    if method == "GET" and path == "/api/auth/me":
                        self._send_json(200, _actor_to_dict(actor))
                        return

                    if method == "PUT" and path == "/api/auth/profile":
                        body = self._read_json()
                        updated = update_own_profile(
                            actor,
                            first_name=str(body.get("first_name", "")),
                            last_name=str(body.get("last_name", "")),
                            phone=body.get("phone"),
                            db_path=server_ref.db_path,
                        )
                        self._send_json(200, _actor_to_dict(updated))
                        return

                    if method == "POST" and path == "/api/auth/password":
                        body = self._read_json()
                        change_own_password(
                            actor,
                            current_password=str(body.get("current_password", "")),
                            new_password=str(body.get("new_password", "")),
                            db_path=server_ref.db_path,
                        )
                        self._send_json(200, {"ok": True})
                        return

                    # 3. Dashboard & Recherche globale
                    if method == "GET" and path == "/api/dashboard":
                        att_date = q1("date")
                        class_id = _parse_int(q1("class_id"))
                        status_f = q1("status")
                        overview = get_dashboard_overview(server_ref.db_path)
                        daily = (
                            get_daily_attendance_summary(
                                att_date,
                                class_id=class_id,
                                status_filter=status_f,
                                db_path=server_ref.db_path,
                            )
                            if actor.has_permission("attendance:read")
                            else None
                        )
                        analytics = (
                            get_class_attendance_analytics(7, server_ref.db_path)
                            if actor.has_permission("attendance:read")
                            else []
                        )
                        events = list_events(
                            actor=actor,
                            include_past=_parse_bool(q1("include_past"), False),
                            limit=30,
                            db_path=server_ref.db_path,
                        )
                        classes = list_classes(db_path=server_ref.db_path)
                        self._send_json(
                            200,
                            {
                                "overview": overview,
                                "daily_attendance": daily,
                                "attendance_analytics": analytics,
                                "events": events,
                                "classes": classes,
                            },
                        )
                        return

                    if method == "GET" and path == "/api/search":
                        self._send_json(
                            200,
                            global_quick_search(q1("q", "") or "", db_path=server_ref.db_path),
                        )
                        return

                    # 4. Vie scolaire : Appel & Événements
                    if method == "GET" and path == "/api/attendance/daily":
                        actor.require_permission("attendance:read")
                        self._send_json(
                            200,
                            get_daily_attendance_summary(
                                q1("date"),
                                class_id=_parse_int(q1("class_id")),
                                status_filter=q1("status"),
                                db_path=server_ref.db_path,
                            ),
                        )
                        return

                    if method == "GET" and path == "/api/attendance/roll":
                        actor.require_permission("attendance:read")
                        cid = _parse_int(q1("class_id"))
                        if not cid:
                            raise ValidationError("Paramètre class_id requis.")
                        self._send_json(
                            200,
                            get_class_roll_for_date(cid, q1("date"), server_ref.db_path),
                        )
                        return

                    if method == "POST" and path == "/api/attendance/roll":
                        body = self._read_json()
                        res = save_class_roll_bulk(
                            int(body["class_id"]),
                            str(body.get("attendance_date", "")),
                            list(body.get("records", [])),
                            actor,
                            server_ref.db_path,
                        )
                        self._send_json(200, res)
                        return

                    m = re.fullmatch(r"/api/attendance/(\d+)", path)
                    if m:
                        aid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_attendance_record(aid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_attendance_record(aid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    if method == "GET" and path == "/api/events":
                        self._send_json(
                            200,
                            list_events(
                                actor=actor,
                                include_past=_parse_bool(q1("include_past"), False),
                                category=q1("category"),
                                db_path=server_ref.db_path,
                            ),
                        )
                        return

                    if method == "POST" and path == "/api/events":
                        self._send_json(201, create_event(self._read_json(), actor, server_ref.db_path))
                        return

                    m = re.fullmatch(r"/api/events/(\d+)", path)
                    if m:
                        eid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_event(eid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_event(eid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    # 5. Années scolaires & Périodes
                    if method == "GET" and path == "/api/academic-years":
                        actor.require_permission("academic_years:read")
                        self._send_json(200, list_academic_years(server_ref.db_path))
                        return

                    if method == "POST" and path == "/api/academic-years":
                        self._send_json(201, create_academic_year(self._read_json(), actor, server_ref.db_path))
                        return

                    m = re.fullmatch(r"/api/academic-years/(\d+)", path)
                    if m:
                        yid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_academic_year(yid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_academic_year(yid, _parse_bool(q1("force"), False), actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    m = re.fullmatch(r"/api/academic-years/(\d+)/(activate|close|reopen|duplicate|terms)", path)
                    if m and method == "POST":
                        yid, action_name = int(m.group(1)), m.group(2)
                        body = self._read_json()
                        if action_name == "activate":
                            self._send_json(200, activate_academic_year(yid, actor, server_ref.db_path))
                        elif action_name == "close":
                            self._send_json(200, close_academic_year(yid, actor, server_ref.db_path))
                        elif action_name == "reopen":
                            target_status = str(body.get("target_status", "DRAFT"))
                            self._send_json(200, reopen_academic_year(yid, target_status, actor, server_ref.db_path))
                        elif action_name == "duplicate":
                            self._send_json(201, duplicate_academic_year(yid, body, actor, server_ref.db_path))
                        elif action_name == "terms":
                            self._send_json(201, add_term(yid, body, actor, server_ref.db_path))
                        return

                    m = re.fullmatch(r"/api/terms/(\d+)", path)
                    if m:
                        tid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_term(tid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_term(tid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    m = re.fullmatch(r"/api/terms/(\d+)/set-current", path)
                    if m and method == "POST":
                        self._send_json(200, set_current_term(int(m.group(1)), actor, server_ref.db_path))
                        return

                    # 6. Classes, Niveaux, Séries & Salles
                    if path == "/api/levels":
                        if method == "GET":
                            actor.require_permission("classes:read")
                            self._send_json(200, list_levels(server_ref.db_path))
                            return
                        if method == "POST":
                            self._send_json(201, create_level(self._read_json(), actor, server_ref.db_path))
                            return
                    if method == "POST" and path == "/api/levels/init-defaults":
                        self._send_json(200, initialize_default_levels(actor, server_ref.db_path))
                        return
                    m = re.fullmatch(r"/api/levels/(\d+)", path)
                    if m:
                        lid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_level(lid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_level(lid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    if path == "/api/series":
                        if method == "GET":
                            actor.require_permission("classes:read")
                            self._send_json(200, list_series(server_ref.db_path))
                            return
                        if method == "POST":
                            self._send_json(201, create_series(self._read_json(), actor, server_ref.db_path))
                            return
                    if method == "POST" and path == "/api/series/init-defaults":
                        self._send_json(200, initialize_default_series(actor, server_ref.db_path))
                        return
                    m = re.fullmatch(r"/api/series/(\d+)", path)
                    if m:
                        sid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_series(sid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_series(sid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    if path == "/api/classrooms":
                        if method == "GET":
                            actor.require_permission("classes:read")
                            self._send_json(200, list_classrooms(server_ref.db_path))
                            return
                        if method == "POST":
                            self._send_json(201, create_classroom(self._read_json(), actor, server_ref.db_path))
                            return
                    m = re.fullmatch(r"/api/classrooms/(\d+)", path)
                    if m:
                        rid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_classroom(rid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_classroom(rid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    if path == "/api/classes":
                        if method == "GET":
                            actor.require_permission("classes:read")
                            self._send_json(
                                200,
                                list_classes(
                                    academic_year_id=_parse_int(q1("academic_year_id")),
                                    search=q1("search", "") or "",
                                    include_archived=_parse_bool(q1("include_archived"), False),
                                    db_path=server_ref.db_path,
                                ),
                            )
                            return
                        if method == "POST":
                            self._send_json(201, create_class(self._read_json(), actor, server_ref.db_path))
                            return
                    m = re.fullmatch(r"/api/classes/(\d+)", path)
                    if m:
                        cid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_class(cid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_class(cid, _parse_bool(q1("force"), False), actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    # 7. Enseignants
                    if path == "/api/teachers":
                        if method == "GET":
                            actor.require_permission("teachers:read")
                            self._send_json(
                                200,
                                list_teachers(
                                    search=q1("search", "") or "",
                                    specialty=q1("specialty", "") or "",
                                    active_only=_parse_bool(q1("active_only"), False),
                                    db_path=server_ref.db_path,
                                ),
                            )
                            return
                        if method == "POST":
                            self._send_json(201, create_teacher(self._read_json(), actor, server_ref.db_path))
                            return
                    m = re.fullmatch(r"/api/teachers/(\d+)", path)
                    if m:
                        tid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_teacher(tid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_teacher(tid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    # 8. Parents & Tuteurs
                    if path == "/api/guardians":
                        if method == "GET":
                            actor.require_permission("guardians:read")
                            self._send_json(
                                200,
                                list_guardians(search=q1("search", "") or "", db_path=server_ref.db_path),
                            )
                            return
                        if method == "POST":
                            self._send_json(201, create_guardian(self._read_json(), actor, server_ref.db_path))
                            return
                    m = re.fullmatch(r"/api/guardians/(\d+)", path)
                    if m:
                        gid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_guardian(gid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_guardian(gid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return
                    m = re.fullmatch(r"/api/guardians/(\d+)/links", path)
                    if m and method == "POST":
                        self._send_json(200, link_student_to_guardian(int(m.group(1)), self._read_json(), actor, server_ref.db_path))
                        return
                    m = re.fullmatch(r"/api/guardians/(\d+)/links/(\d+)", path)
                    if m and method == "DELETE":
                        self._send_json(200, unlink_student_from_guardian(int(m.group(1)), int(m.group(2)), actor, server_ref.db_path))
                        return

                    # 9. Élèves, Dossiers, Photos, Inscriptions & CSV
                    if path == "/api/students":
                        if method == "GET":
                            actor.require_permission("students:read")
                            self._send_json(
                                200,
                                list_students(
                                    search=q1("search", "") or "",
                                    academic_year_id=_parse_int(q1("academic_year_id")),
                                    class_id=_parse_int(q1("class_id")),
                                    include_archived=_parse_bool(q1("include_archived"), False),
                                    limit=_parse_int(q1("limit"), 50) or 50,
                                    offset=_parse_int(q1("offset"), 0) or 0,
                                    db_path=server_ref.db_path,
                                ),
                            )
                            return
                        if method == "POST":
                            body = self._read_json()
                            if body.get("photo_base64"):
                                body["photo_bytes"] = base64.b64decode(body.pop("photo_base64"))
                            self._send_json(201, create_student(body, actor, server_ref.db_path))
                            return

                    if method == "POST" and path == "/api/students/import-csv":
                        body = self._read_json()
                        res = import_students_from_csv(
                            str(body.get("csv_content", "")),
                            academic_year_id=_parse_int(str(body.get("academic_year_id") or "")),
                            class_id=_parse_int(str(body.get("class_id") or "")),
                            actor=actor,
                            db_path=server_ref.db_path,
                        )
                        self._send_json(200, res)
                        return

                    if method == "GET" and path == "/api/students/export-csv":
                        actor.require_permission("students:read")
                        csv_text = export_students_csv(
                            search=q1("search", "") or "",
                            academic_year_id=_parse_int(q1("academic_year_id")),
                            class_id=_parse_int(q1("class_id")),
                            include_archived=_parse_bool(q1("include_archived"), False),
                            db_path=server_ref.db_path,
                        )
                        self._send_bytes(
                            200,
                            csv_text.encode("utf-8"),
                            "text/csv; charset=utf-8",
                            {"Content-Disposition": 'attachment; filename="eleves_academia.csv"'},
                        )
                        return

                    m = re.fullmatch(r"/api/students/(\d+)", path)
                    if m:
                        sid = int(m.group(1))
                        if method == "GET":
                            actor.require_permission("students:read")
                            self._send_json(200, get_student_dossier(sid, server_ref.db_path))
                            return
                        if method == "PUT":
                            body = self._read_json()
                            if body.get("photo_base64"):
                                body["photo_bytes"] = base64.b64decode(body.pop("photo_base64"))
                            self._send_json(200, update_student(sid, body, actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_student(sid, _parse_bool(q1("force"), False), actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    m = re.fullmatch(r"/api/students/(\d+)/photo", path)
                    if m and method == "GET":
                        actor.require_permission("students:read")
                        dossier = get_student_dossier(int(m.group(1)), server_ref.db_path)
                        photo_path = resolve_local_photo_path(dossier.get("photo_url"))
                        if not photo_path or not photo_path.exists():
                            self._send_bytes(404, b"", "text/plain")
                            return
                        ctype, _ = mimetypes.guess_type(str(photo_path))
                        self._send_bytes(200, photo_path.read_bytes(), ctype or "image/png")
                        return

                    m = re.fullmatch(r"/api/students/(\d+)/enrollments", path)
                    if m and method == "POST":
                        self._send_json(201, enroll_student(int(m.group(1)), self._read_json(), actor, server_ref.db_path))
                        return

                    m = re.fullmatch(r"/api/enrollments/(\d+)", path)
                    if m:
                        eid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_enrollment(eid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_enrollment(eid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    # 10. Matières & Programmes par classe
                    if path == "/api/subjects":
                        if method == "GET":
                            actor.require_permission("subjects:read")
                            self._send_json(
                                200,
                                list_subjects(
                                    search=q1("search", "") or "",
                                    active_only=_parse_bool(q1("active_only"), False),
                                    db_path=server_ref.db_path,
                                ),
                            )
                            return
                        if method == "POST":
                            self._send_json(201, create_subject(self._read_json(), actor, server_ref.db_path))
                            return
                    m = re.fullmatch(r"/api/subjects/(\d+)", path)
                    if m:
                        sub_id = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_subject(sub_id, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_subject(sub_id, _parse_bool(q1("force"), False), actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    m = re.fullmatch(r"/api/classes/(\d+)/curriculum", path)
                    if m:
                        cid = int(m.group(1))
                        if method == "GET":
                            actor.require_permission("subjects:read")
                            self._send_json(200, get_class_curriculum(cid, server_ref.db_path))
                            return
                        if method == "POST":
                            self._send_json(201, assign_subject_to_class(cid, self._read_json(), actor, server_ref.db_path))
                            return

                    m = re.fullmatch(r"/api/classes/(\d+)/curriculum/copy", path)
                    if m and method == "POST":
                        body = self._read_json()
                        self._send_json(
                            200,
                            copy_curriculum_from_class(
                                int(m.group(1)),
                                int(body["source_class_id"]),
                                include_teachers=bool(body.get("include_teachers", True)),
                                actor=actor,
                                db_path=server_ref.db_path,
                            ),
                        )
                        return

                    m = re.fullmatch(r"/api/class-subjects/(\d+)", path)
                    if m:
                        cs_id = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_class_subject(cs_id, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            remove_class_subject(cs_id, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    # 11. Emplois du temps
                    if method == "GET" and path == "/api/timetables/my":
                        actor.require_permission("timetables:read")
                        self._send_json(200, get_my_timetable(actor, server_ref.db_path))
                        return
                    m = re.fullmatch(r"/api/timetables/class/(\d+)", path)
                    if m and method == "GET":
                        actor.require_permission("timetables:read")
                        self._send_json(200, get_class_timetable(int(m.group(1)), server_ref.db_path))
                        return
                    m = re.fullmatch(r"/api/timetables/teacher/(\d+)", path)
                    if m and method == "GET":
                        actor.require_permission("timetables:read")
                        self._send_json(
                            200,
                            get_teacher_timetable(int(m.group(1)), _parse_int(q1("academic_year_id")), server_ref.db_path),
                        )
                        return
                    m = re.fullmatch(r"/api/timetables/classroom/(\d+)", path)
                    if m and method == "GET":
                        actor.require_permission("timetables:read")
                        self._send_json(
                            200,
                            get_classroom_timetable(int(m.group(1)), _parse_int(q1("academic_year_id")), server_ref.db_path),
                        )
                        return
                    if method == "POST" and path == "/api/timetables/slots":
                        self._send_json(201, create_timetable_slot(self._read_json(), actor, server_ref.db_path))
                        return
                    m = re.fullmatch(r"/api/timetables/slots/(\d+)", path)
                    if m:
                        slot_id = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_timetable_slot(slot_id, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_timetable_slot(slot_id, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return
                    m = re.fullmatch(r"/api/timetables/class/(\d+)/copy", path)
                    if m and method == "POST":
                        body = self._read_json()
                        self._send_json(
                            200,
                            copy_class_timetable(int(m.group(1)), int(body["source_class_id"]), actor, server_ref.db_path),
                        )
                        return
                    m = re.fullmatch(r"/api/timetables/class/(\d+)/clear", path)
                    if m and method == "POST":
                        cnt = clear_class_timetable(int(m.group(1)), actor, server_ref.db_path)
                        self._send_json(200, {"deleted_count": cnt})
                        return

                    # 12. Évaluations & Notes
                    if path == "/api/assessments":
                        if method == "GET":
                            actor.require_permission("grades:read")
                            self._send_json(
                                200,
                                list_assessments(
                                    class_id=_parse_int(q1("class_id")),
                                    term_id=_parse_int(q1("term_id")),
                                    class_subject_id=_parse_int(q1("class_subject_id")),
                                    actor=actor,
                                    db_path=server_ref.db_path,
                                ),
                            )
                            return
                        if method == "POST":
                            self._send_json(201, create_assessment(self._read_json(), actor, server_ref.db_path))
                            return
                    m = re.fullmatch(r"/api/assessments/(\d+)", path)
                    if m:
                        aid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_assessment(aid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_assessment(aid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return
                    m = re.fullmatch(r"/api/assessments/(\d+)/sheet", path)
                    if m and method == "GET":
                        actor.require_permission("grades:read")
                        self._send_json(200, get_assessment_grade_sheet(int(m.group(1)), server_ref.db_path))
                        return
                    m = re.fullmatch(r"/api/assessments/(\d+)/grades", path)
                    if m and method == "POST":
                        body = self._read_json()
                        self._send_json(
                            200,
                            save_grades_bulk(int(m.group(1)), list(body.get("entries", [])), actor, server_ref.db_path),
                        )
                        return

                    if method == "GET" and path == "/api/grades/summary":
                        actor.require_permission("grades:read")
                        cid = _parse_int(q1("class_id"))
                        tid = _parse_int(q1("term_id"))
                        if not cid or not tid:
                            raise ValidationError("class_id et term_id requis.")
                        self._send_json(200, get_class_term_summary(cid, tid, server_ref.db_path))
                        return

                    if method == "GET" and path == "/api/grades/summary/csv":
                        actor.require_permission("grades:read")
                        cid = _parse_int(q1("class_id"))
                        tid = _parse_int(q1("term_id"))
                        if not cid or not tid:
                            raise ValidationError("class_id et term_id requis.")
                        raw_csv = export_class_term_summary_csv(cid, tid, server_ref.db_path)
                        self._send_bytes(
                            200,
                            raw_csv,
                            "text/csv; charset=utf-8",
                            {"Content-Disposition": f'attachment; filename="notes_classe_{cid}_periode_{tid}.csv"'},
                        )
                        return

                    if method == "GET" and path == "/api/grades/my":
                        actor.require_permission("grades:read")
                        self._send_json(
                            200,
                            get_my_published_grades(actor, _parse_int(q1("term_id")), server_ref.db_path),
                        )
                        return

                    if method == "GET" and path == "/api/grades/analytics":
                        actor.require_permission("grades:read")
                        self._send_json(
                            200,
                            get_grades_analytics(_parse_int(q1("term_id")), server_ref.db_path),
                        )
                        return

                    # 13. Bulletins PDF / Word
                    if method == "GET" and path == "/api/report-cards":
                        actor.require_permission("report_cards:read")
                        cid = _parse_int(q1("class_id"))
                        tid = _parse_int(q1("term_id"))
                        if not cid or not tid:
                            raise ValidationError("class_id et term_id requis.")
                        self._send_json(200, list_class_report_cards(cid, tid, server_ref.db_path))
                        return

                    if method == "GET" and path == "/api/report-cards/my":
                        actor.require_permission("report_cards:read")
                        self._send_json(200, list_my_validated_report_cards(actor, server_ref.db_path))
                        return

                    if method == "POST" and path == "/api/report-cards/generate":
                        body = self._read_json()
                        self._send_json(
                            200,
                            generate_class_report_cards(
                                int(body["class_id"]), int(body["term_id"]), actor, server_ref.db_path
                            ),
                        )
                        return

                    if method == "POST" and path == "/api/report-cards/validate-all":
                        body = self._read_json()
                        cnt = validate_all_class_report_cards(
                            int(body["class_id"]), int(body["term_id"]), actor, server_ref.db_path
                        )
                        self._send_json(200, {"validated_count": cnt})
                        return

                    m = re.fullmatch(r"/api/report-cards/(\d+)", path)
                    if m:
                        rc_id = int(m.group(1))
                        if method == "GET":
                            actor.require_permission("report_cards:read")
                            self._send_json(200, get_report_card_detail(rc_id, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_report_card(rc_id, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return

                    m = re.fullmatch(r"/api/report-cards/(\d+)/(remarks|validate|reopen)", path)
                    if m and method == "POST":
                        rc_id, act = int(m.group(1)), m.group(2)
                        if act == "remarks":
                            self._send_json(200, update_report_card_remarks(rc_id, self._read_json(), actor, server_ref.db_path))
                        elif act == "validate":
                            self._send_json(200, validate_report_card(rc_id, actor, server_ref.db_path))
                        elif act == "reopen":
                            self._send_json(200, reopen_report_card(rc_id, actor, server_ref.db_path))
                        return

                    if method == "GET" and path == "/api/report-cards/export-batch":
                        actor.require_permission("report_cards:read")
                        cid = _parse_int(q1("class_id"))
                        tid = _parse_int(q1("term_id"))
                        if not cid or not tid:
                            raise ValidationError("class_id et term_id requis.")
                        fmt = (q1("fmt", "pdf") or "pdf").lower()
                        zip_bytes, archive_name, exported_count = export_class_report_cards_zip(
                            cid, tid, fmt, actor, server_ref.db_path
                        )
                        self._send_bytes(
                            200,
                            zip_bytes,
                            "application/zip",
                            {
                                "Content-Disposition": f'attachment; filename="{archive_name}"',
                                "X-Export-Count": str(exported_count),
                            },
                        )
                        return

                    m = re.fullmatch(r"/api/report-cards/(\d+)/export", path)
                    if m and method == "GET":
                        rc_id = int(m.group(1))
                        fmt = (q1("fmt", "pdf") or "pdf").lower()
                        ext = "docx" if fmt in {"docx", "word"} else "pdf"
                        with tempfile.TemporaryDirectory() as tmpdir:
                            tmp_file = Path(tmpdir) / f"bulletin_{rc_id}.{ext}"
                            out_path = export_single_report_card(rc_id, tmp_file, ext, actor, server_ref.db_path)
                            raw_bytes = out_path.read_bytes()
                        ctype = (
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                            if ext == "docx"
                            else "application/pdf"
                        )
                        self._send_bytes(
                            200,
                            raw_bytes,
                            ctype,
                            {"Content-Disposition": f'attachment; filename="bulletin_{rc_id}.{ext}"'},
                        )
                        return

                    # 14. Utilisateurs, Rôles & Audit
                    if path == "/api/users":
                        if method == "GET":
                            actor.require_permission("users:read")
                            is_act = None
                            if q1("is_active") in {"1", "true", "0", "false"}:
                                is_act = _parse_bool(q1("is_active"))
                            self._send_json(
                                200,
                                list_users(
                                    search=q1("search", "") or "",
                                    role_code=q1("role_code", "") or "",
                                    is_active=is_act,
                                    db_path=server_ref.db_path,
                                ),
                            )
                            return
                        if method == "POST":
                            self._send_json(201, create_user(self._read_json(), actor, server_ref.db_path))
                            return
                    m = re.fullmatch(r"/api/users/(\d+)", path)
                    if m:
                        uid = int(m.group(1))
                        if method == "PUT":
                            self._send_json(200, update_user(uid, self._read_json(), actor, server_ref.db_path))
                            return
                        if method == "DELETE":
                            delete_user(uid, actor, server_ref.db_path)
                            self._send_json(200, {"ok": True})
                            return
                    m = re.fullmatch(r"/api/users/(\d+)/password", path)
                    if m and method == "POST":
                        body = self._read_json()
                        set_user_password(int(m.group(1)), str(body.get("new_password", "")), actor, server_ref.db_path)
                        self._send_json(200, {"ok": True})
                        return

                    if method == "GET" and path == "/api/roles":
                        actor.require_permission("roles:read")
                        self._send_json(
                            200,
                            {
                                "roles": list_roles(server_ref.db_path),
                                "permissions": list_permissions(server_ref.db_path),
                            },
                        )
                        return
                    m = re.fullmatch(r"/api/roles/(\d+)/permissions", path)
                    if m and method == "PUT":
                        body = self._read_json()
                        updated_perms = update_role_permissions(
                            int(m.group(1)),
                            list(body.get("permission_codes", [])),
                            actor,
                            server_ref.db_path,
                        )
                        self._send_json(200, {"permissions": updated_perms})
                        return

                    if method == "GET" and path == "/api/audit-logs":
                        actor.require_permission("audit:read")
                        self._send_json(
                            200,
                            list_audit_logs(
                                search=q1("search", "") or "",
                                action=q1("action", "") or "",
                                entity_type=q1("entity_type", "") or "",
                                limit=_parse_int(q1("limit"), 100) or 100,
                                offset=_parse_int(q1("offset"), 0) or 0,
                                db_path=server_ref.db_path,
                            ),
                        )
                        return

                    # 15. Paramètres & Sauvegarde SQLite
                    if path == "/api/settings":
                        if method == "GET":
                            actor.require_permission("settings:read")
                            self._send_json(
                                200,
                                {
                                    "settings": get_school_settings(server_ref.db_path),
                                    "stats": get_database_stats(server_ref.db_path),
                                },
                            )
                            return
                        if method == "PUT":
                            self._send_json(200, update_school_settings(self._read_json(), actor, server_ref.db_path))
                            return

                    if method == "GET" and path == "/api/settings/backup":
                        actor.require_permission("settings:manage")
                        with tempfile.TemporaryDirectory() as tmpdir:
                            bk_path = Path(tmpdir) / "academia_backup.db"
                            export_database_backup(bk_path, actor, server_ref.db_path)
                            raw_db = bk_path.read_bytes()
                        self._send_bytes(
                            200,
                            raw_db,
                            "application/x-sqlite3",
                            {"Content-Disposition": 'attachment; filename="academia_backup.db"'},
                        )
                        return

                    if method == "POST" and path == "/api/settings/restore":
                        actor.require_permission("settings:manage")
                        body = self._read_json()
                        raw_b64 = str(body.get("file_base64", ""))
                        if not raw_b64:
                            raise ValidationError("Aucun fichier SQLite fourni.")
                        raw_bytes = base64.b64decode(raw_b64)
                        with tempfile.TemporaryDirectory() as tmpdir:
                            tmp_src = Path(tmpdir) / "restore_upload.db"
                            tmp_src.write_bytes(raw_bytes)
                            import_database_restore(tmp_src, actor, server_ref.db_path)
                        self._send_json(200, {"ok": True, "stats": get_database_stats(server_ref.db_path)})
                        return

                    self._send_json(404, {"error": f"Route API inconnue : {method} {path}"})
                except AuthError as exc:
                    self._send_json(401, {"error": str(exc)})
                except ForbiddenError as exc:
                    self._send_json(403, {"error": str(exc)})
                except NotFoundError as exc:
                    self._send_json(404, {"error": str(exc)})
                except ConflictError as exc:
                    self._send_json(409, {"error": str(exc)})
                except ValidationError as exc:
                    self._send_json(400, {"error": str(exc)})
                except DomainError as exc:
                    self._send_json(400, {"error": str(exc)})
                except (KeyError, ValueError, TypeError) as exc:
                    self._send_json(400, {"error": f"Paramètres invalides : {exc}"})
                except Exception as exc:
                    self._send_json(500, {"error": f"Erreur interne du serveur local : {exc}"})

            def do_GET(self) -> None:
                path = urlparse(self.path).path
                if path == "/healthz":
                    self._send_json(200, {"status": "ok", "database": "sqlite"})
                    return
                if path.startswith("/api/"):
                    self._handle_api("GET")
                else:
                    self._serve_static(path)

            def do_POST(self) -> None:
                self._handle_api("POST")

            def do_PUT(self) -> None:
                self._handle_api("PUT")

            def do_DELETE(self) -> None:
                self._handle_api("DELETE")

        self._httpd = _ReusableHTTPServer((self._host, self._requested_port), _RequestHandler)
        self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
        self._thread.start()
        return self.base_url

    def stop(self) -> None:
        if self._httpd is not None:
            self._httpd.shutdown()
            self._httpd.server_close()
            self._httpd = None
        self._thread = None
