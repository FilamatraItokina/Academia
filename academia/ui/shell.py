"""Coquille principale de navigation (sidebar persistante sombre, top bar, routing RBAC des 15 vues)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.core.session import ActorContext, load_ui_preferences, save_ui_preferences
from academia.services.academic_year_service import get_active_year_and_term
from academia.services.auth_service import log_logout, refresh_actor_context
from academia.services.settings_service import get_school_settings
from academia.ui.components.command_palette import CommandPaletteModal
from academia.ui.components.dialogs import ToastManager


@dataclass(frozen=True)
class NavItem:
    key: str
    label: str
    section: str
    permission: str | None = None


NAV_ITEMS: list[NavItem] = [
    NavItem("dashboard", "Tableau de bord", "Pilotage", None),
    NavItem("academic_years", "Années & Périodes", "Pilotage", "academic_years:read"),
    NavItem("classes", "Classes & Salles", "Scolarité", "classes:read"),
    NavItem("students", "Élèves & Inscriptions", "Scolarité", "students:read"),
    NavItem("teachers", "Enseignants", "Scolarité", "teachers:read"),
    NavItem("guardians", "Parents & Tuteurs", "Scolarité", "guardians:read"),
    NavItem("subjects", "Matières & Programmes", "Pédagogie", "subjects:read"),
    NavItem("timetable", "Emploi du temps", "Pédagogie", "timetables:read"),
    NavItem("grades", "Notes & Évaluations", "Pédagogie", "grades:read"),
    NavItem("report_cards", "Bulletins PDF / Word", "Pédagogie", "report_cards:read"),
    NavItem("users", "Utilisateurs", "Administration", "users:read"),
    NavItem("roles", "Rôles & Permissions", "Administration", "roles:read"),
    NavItem("audit", "Journal d'audit", "Administration", "audit:read"),
    NavItem("settings", "Paramètres & Sauvegarde", "Administration", "settings:read"),
    NavItem("profile", "Mon profil", "Compte", None),
]


class AppShellFrame(ctk.CTkFrame):
    """Coquille applicative avec barre latérale sombre persistante et zone de contenu dynamique."""

    def __init__(
        self,
        parent: Any,
        actor: ActorContext,
        toast: ToastManager,
        on_logout: Callable[[], None],
        on_toggle_theme: Callable[[], None],
    ) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.actor = actor
        self.toast = toast
        self.on_logout = on_logout
        self.on_toggle_theme = on_toggle_theme

        prefs = load_ui_preferences()
        self.sidebar_collapsed = bool(prefs.get("sidebar_collapsed", False))
        self.current_route = "dashboard"
        self.current_view: Any = None
        self._nav_buttons: dict[str, ctk.CTkButton] = {}

        self.grid_columnconfigure(1, weight=1)
        self.grid_rowconfigure(1, weight=1)

        # Sidebar sombre persistante
        self.sidebar = ctk.CTkFrame(
            self,
            width=68 if self.sidebar_collapsed else 242,
            fg_color=pair("sidebar_bg"),
            corner_radius=0,
        )
        self.sidebar.grid(row=0, column=0, rowspan=2, sticky="nsw")
        self.sidebar.grid_propagate(False)

        # Top header bar
        self.topbar = ctk.CTkFrame(
            self,
            height=58,
            fg_color=pair("bg_header"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=0,
        )
        self.topbar.grid(row=0, column=1, sticky="new")
        self.topbar.grid_propagate(False)

        # Content container
        self.content_area = ctk.CTkFrame(self, fg_color=pair("bg_canvas"), corner_radius=0)
        self.content_area.grid(row=1, column=1, sticky="nsew")

        self._build_sidebar()
        self._build_topbar()
        self.refresh_context_badges()

        top = self.winfo_toplevel()
        top.bind("<Control-k>", self._open_command_palette)
        top.bind("<Command-k>", self._open_command_palette)

        self.navigate("dashboard")

    def visible_nav_items(self) -> list[NavItem]:
        return [
            item
            for item in NAV_ITEMS
            if item.permission is None or self.actor.has_permission(item.permission)
        ]

    def _build_sidebar(self) -> None:
        for w in self.sidebar.winfo_children():
            w.destroy()
        self._nav_buttons.clear()

        self.sidebar.configure(width=68 if self.sidebar_collapsed else 242)

        brand_row = ctk.CTkFrame(self.sidebar, fg_color="transparent")
        brand_row.pack(fill="x", padx=12, pady=(14, 8))
        if not self.sidebar_collapsed:
            ctk.CTkLabel(
                brand_row,
                text="Académia",
                font=font_display(18, "bold"),
                text_color="#FFFFFF",
            ).pack(side="left", padx=(4, 0))
        ctk.CTkButton(
            brand_row,
            text="☰",
            width=32,
            height=30,
            fg_color=pair("sidebar_card"),
            hover_color=pair("sidebar_hover"),
            text_color=pair("sidebar_text_active"),
            command=self._toggle_sidebar,
        ).pack(side="right")

        ctk.CTkFrame(self.sidebar, height=1, fg_color=pair("sidebar_border")).pack(fill="x", padx=10, pady=(2, 6))

        nav_scroll = ctk.CTkScrollableFrame(self.sidebar, fg_color="transparent")
        nav_scroll.pack(fill="both", expand=True, padx=8, pady=4)

        last_section: str | None = None
        for item in self.visible_nav_items():
            if item.section != last_section and not self.sidebar_collapsed:
                ctk.CTkLabel(
                    nav_scroll,
                    text=item.section.upper(),
                    font=font_body(10, "bold"),
                    text_color=pair("sidebar_muted"),
                ).pack(anchor="w", padx=10, pady=(10, 4))
            last_section = item.section

            short = item.label[:2].upper() if self.sidebar_collapsed else f"  {item.label}"
            btn = ctk.CTkButton(
                nav_scroll,
                text=short,
                anchor="center" if self.sidebar_collapsed else "w",
                height=34,
                corner_radius=7,
                fg_color="transparent",
                hover_color=pair("sidebar_hover"),
                text_color=pair("sidebar_text"),
                font=font_body(12, "bold"),
                command=lambda k=item.key: self.navigate(k),
            )
            btn.pack(fill="x", pady=1.5)
            self._nav_buttons[item.key] = btn

        # Pied utilisateur dans la sidebar
        ctk.CTkFrame(self.sidebar, height=1, fg_color=pair("sidebar_border")).pack(fill="x", padx=10, pady=(4, 6))
        user_box = ctk.CTkFrame(self.sidebar, fg_color=pair("sidebar_card"), corner_radius=8)
        user_box.pack(fill="x", padx=10, pady=(0, 12))

        if not self.sidebar_collapsed:
            self.sidebar_user_lbl = ctk.CTkLabel(
                user_box,
                text=self.actor.full_name,
                font=font_body(12, "bold"),
                text_color="#FFFFFF",
                anchor="w",
            )
            self.sidebar_user_lbl.pack(fill="x", padx=10, pady=(8, 0))
            ctk.CTkLabel(
                user_box,
                text=self.actor.primary_role_name,
                font=font_body(11),
                text_color=pair("sidebar_text"),
                anchor="w",
            ).pack(fill="x", padx=10, pady=(0, 6))
            ctk.CTkButton(
                user_box,
                text="Déconnexion",
                height=28,
                fg_color="transparent",
                border_width=1,
                border_color=pair("sidebar_border"),
                hover_color=pair("sidebar_hover"),
                text_color=pair("sidebar_text"),
                font=font_body(11),
                command=self._handle_logout,
            ).pack(fill="x", padx=8, pady=(0, 8))
        else:
            ctk.CTkButton(
                user_box,
                text="⎋",
                height=34,
                fg_color="transparent",
                hover_color=pair("sidebar_hover"),
                text_color="#FFFFFF",
                command=self._handle_logout,
            ).pack(fill="x", padx=4, pady=4)

        self._highlight_active_nav()

    def _build_topbar(self) -> None:
        self.route_title_lbl = ctk.CTkLabel(
            self.topbar,
            text="Tableau de bord",
            font=font_display(15, "bold"),
            text_color=pair("text_primary"),
        )
        self.route_title_lbl.pack(side="left", padx=(20, 12))

        self.school_context_lbl = ctk.CTkLabel(
            self.topbar,
            text="",
            font=font_body(12),
            text_color=pair("text_secondary"),
        )
        self.school_context_lbl.pack(side="left", padx=6)

        right = ctk.CTkFrame(self.topbar, fg_color="transparent")
        right.pack(side="right", padx=16)

        ctk.CTkButton(
            right,
            text="Rechercher (Ctrl+K)",
            width=160,
            height=32,
            fg_color=pair("bg_input"),
            border_width=1,
            border_color=pair("border_strong"),
            hover_color=pair("bg_hover"),
            text_color=pair("text_secondary"),
            font=font_body(12),
            command=self._open_command_palette,
        ).pack(side="left", padx=(0, 8))

        self.theme_btn = ctk.CTkButton(
            right,
            text=self._theme_button_label(),
            width=118,
            height=32,
            fg_color=pair("bg_card"),
            border_width=1,
            border_color=pair("border_strong"),
            hover_color=pair("bg_hover"),
            text_color=pair("text_primary"),
            font=font_body(12),
            command=self._toggle_theme_and_sync,
        )
        self.theme_btn.pack(side="left")

    def _theme_button_label(self) -> str:
        return "Mode Clair" if ctk.get_appearance_mode().lower() == "dark" else "Mode Sombre"

    def _toggle_theme_and_sync(self) -> None:
        self.on_toggle_theme()
        self.theme_btn.configure(text=self._theme_button_label())
        if self.current_view is not None and hasattr(self.current_view, "on_theme_changed"):
            self.current_view.on_theme_changed()

    def _toggle_sidebar(self) -> None:
        self.sidebar_collapsed = not self.sidebar_collapsed
        save_ui_preferences({"sidebar_collapsed": self.sidebar_collapsed})
        self._build_sidebar()

    def _highlight_active_nav(self) -> None:
        for key, btn in self._nav_buttons.items():
            if key == self.current_route:
                btn.configure(
                    fg_color=pair("sidebar_active"),
                    text_color=pair("sidebar_text_active"),
                )
            else:
                btn.configure(
                    fg_color="transparent",
                    text_color=pair("sidebar_text"),
                )

    def refresh_context_badges(self) -> None:
        settings = get_school_settings()
        active_y, current_t = get_active_year_and_term()
        y_str = active_y["name"] if active_y else "Aucune année active"
        t_str = f" · {current_t['name']}" if current_t else ""
        self.school_context_lbl.configure(
            text=f"{settings['school_name']}  |  {y_str}{t_str}"
        )

    def reload_actor(self) -> None:
        refreshed = refresh_actor_context(self.actor.id)
        if refreshed:
            self.actor = refreshed
            self._build_sidebar()

    def _open_command_palette(self, _event: Any = None) -> str | None:
        items_payload = [
            {"key": i.key, "label": i.label, "section": i.section}
            for i in self.visible_nav_items()
        ]
        CommandPaletteModal(self, items_payload, self.navigate)
        return "break"

    def _handle_logout(self) -> None:
        try:
            log_logout(self.actor)
        except Exception:
            pass
        top = self.winfo_toplevel()
        top.unbind("<Control-k>")
        top.unbind("<Command-k>")
        self.on_logout()

    def navigate(self, route_key: str, context: dict[str, Any] | None = None) -> None:
        nav_item = next((i for i in self.visible_nav_items() if i.key == route_key), None)
        if nav_item is None:
            route_key = "dashboard"
            nav_item = NAV_ITEMS[0]

        self.current_route = route_key
        self._highlight_active_nav()
        self.route_title_lbl.configure(text=nav_item.label)
        self.refresh_context_badges()

        for w in self.content_area.winfo_children():
            w.destroy()

        view_cls = self._resolve_view_class(route_key)
        self.current_view = view_cls(self.content_area, self, context=context)
        self.current_view.pack(fill="both", expand=True)

    @staticmethod
    def _resolve_view_class(route_key: str) -> Any:
        from academia.ui.views.academic_years_view import AcademicYearsView
        from academia.ui.views.audit_view import AuditView
        from academia.ui.views.classes_view import ClassesView
        from academia.ui.views.dashboard_view import DashboardView
        from academia.ui.views.grades_view import GradesView
        from academia.ui.views.guardians_view import GuardiansView
        from academia.ui.views.profile_view import ProfileView
        from academia.ui.views.report_cards_view import ReportCardsView
        from academia.ui.views.roles_view import RolesView
        from academia.ui.views.settings_view import SettingsView
        from academia.ui.views.students_view import StudentsView
        from academia.ui.views.subjects_view import SubjectsView
        from academia.ui.views.teachers_view import TeachersView
        from academia.ui.views.timetable_view import TimetableView
        from academia.ui.views.users_view import UsersView

        mapping = {
            "dashboard": DashboardView,
            "academic_years": AcademicYearsView,
            "classes": ClassesView,
            "students": StudentsView,
            "teachers": TeachersView,
            "guardians": GuardiansView,
            "subjects": SubjectsView,
            "timetable": TimetableView,
            "grades": GradesView,
            "report_cards": ReportCardsView,
            "users": UsersView,
            "roles": RolesView,
            "audit": AuditView,
            "settings": SettingsView,
            "profile": ProfileView,
        }
        return mapping.get(route_key, DashboardView)
