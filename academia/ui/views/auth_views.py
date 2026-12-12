"""Vues d'authentification locale et d'assistant de premier lancement."""

from __future__ import annotations

from typing import Any, Callable

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.core.errors import DomainError
from academia.core.session import ActorContext, load_ui_preferences, save_ui_preferences
from academia.db.seed_demo import seed_demo_data
from academia.services.auth_service import login_local, setup_initial_admin
from academia.services.settings_service import get_school_settings


class FirstRunSetupFrame(ctk.CTkFrame):
    """Assistant de premier lancement : établissement, premier administrateur et démo optionnelle."""

    def __init__(
        self,
        parent: Any,
        on_authenticated: Callable[[ActorContext], None],
        on_toggle_theme: Callable[[], None],
    ) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.on_authenticated = on_authenticated
        self.on_toggle_theme = on_toggle_theme

        top_bar = ctk.CTkFrame(self, fg_color="transparent")
        top_bar.pack(fill="x", padx=28, pady=18)
        ctk.CTkButton(
            top_bar,
            text="Clair / Sombre",
            width=120,
            height=32,
            fg_color=pair("bg_card"),
            border_width=1,
            border_color=pair("border"),
            text_color=pair("text_primary"),
            hover_color=pair("bg_hover"),
            command=self.on_toggle_theme,
        ).pack(side="right")

        card = ctk.CTkFrame(
            self,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=12,
            width=600,
        )
        card.place(relx=0.5, rely=0.52, anchor="center")

        scroll = ctk.CTkScrollableFrame(card, fg_color="transparent", width=550, height=520)
        scroll.pack(fill="both", expand=True, padx=24, pady=20)

        ctk.CTkLabel(
            scroll,
            text="Bienvenue dans Académia",
            font=font_display(22, "bold"),
            text_color=pair("text_primary"),
        ).pack(anchor="w")
        ctk.CTkLabel(
            scroll,
            text="Configuration initiale de votre établissement et création du compte Administrateur.",
            font=font_body(12),
            text_color=pair("text_secondary"),
        ).pack(anchor="w", pady=(4, 16))

        self.school_name_var = ctk.StringVar(value="Lycée & Collège Académia")
        self.school_type_var = ctk.StringVar(value="LYCEE_COLLEGE")
        self.academic_system_var = ctk.StringVar(value="TRIMESTER")
        self.scale_var = ctk.StringVar(value="20")
        self.first_name_var = ctk.StringVar()
        self.last_name_var = ctk.StringVar()
        self.email_var = ctk.StringVar(value="admin@academia.local")
        self.password_var = ctk.StringVar()
        self.confirm_var = ctk.StringVar()
        self.seed_demo_var = ctk.BooleanVar(value=False)

        self._field(scroll, "Nom de l’établissement *", self.school_name_var)

        row_sys = ctk.CTkFrame(scroll, fg_color="transparent")
        row_sys.pack(fill="x", pady=6)
        row_sys.grid_columnconfigure((0, 1, 2), weight=1)

        f1 = ctk.CTkFrame(row_sys, fg_color="transparent")
        f1.grid(row=0, column=0, sticky="ew", padx=(0, 6))
        ctk.CTkLabel(f1, text="Type d’établissement", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w")
        ctk.CTkOptionMenu(
            f1,
            variable=self.school_type_var,
            values=["PRIMAIRE", "COLLEGE", "LYCEE", "LYCEE_COLLEGE", "COMPLEXE"],
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
        ).pack(fill="x", pady=(4, 0))

        f2 = ctk.CTkFrame(row_sys, fg_color="transparent")
        f2.grid(row=0, column=1, sticky="ew", padx=3)
        ctk.CTkLabel(f2, text="Système académique", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w")
        ctk.CTkOptionMenu(
            f2,
            variable=self.academic_system_var,
            values=["TRIMESTER", "SEMESTER"],
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
        ).pack(fill="x", pady=(4, 0))

        f3 = ctk.CTkFrame(row_sys, fg_color="transparent")
        f3.grid(row=0, column=2, sticky="ew", padx=(6, 0))
        ctk.CTkLabel(f3, text="Barème général", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w")
        ctk.CTkOptionMenu(
            f3,
            variable=self.scale_var,
            values=["20", "10", "100"],
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
        ).pack(fill="x", pady=(4, 0))

        ctk.CTkFrame(scroll, height=1, fg_color=pair("border")).pack(fill="x", pady=12)

        row_name = ctk.CTkFrame(scroll, fg_color="transparent")
        row_name.pack(fill="x")
        row_name.grid_columnconfigure((0, 1), weight=1)
        left_n = ctk.CTkFrame(row_name, fg_color="transparent")
        left_n.grid(row=0, column=0, sticky="ew", padx=(0, 6))
        right_n = ctk.CTkFrame(row_name, fg_color="transparent")
        right_n.grid(row=0, column=1, sticky="ew", padx=(6, 0))
        self._field(left_n, "Prénom de l’administrateur *", self.first_name_var)
        self._field(right_n, "Nom de l’administrateur *", self.last_name_var)

        self._field(scroll, "E-mail de connexion *", self.email_var)

        row_pw = ctk.CTkFrame(scroll, fg_color="transparent")
        row_pw.pack(fill="x")
        row_pw.grid_columnconfigure((0, 1), weight=1)
        lp = ctk.CTkFrame(row_pw, fg_color="transparent")
        lp.grid(row=0, column=0, sticky="ew", padx=(0, 6))
        rp = ctk.CTkFrame(row_pw, fg_color="transparent")
        rp.grid(row=0, column=1, sticky="ew", padx=(6, 0))
        self._field(lp, "Mot de passe (min. 8 car.) *", self.password_var, show="•")
        self._field(rp, "Confirmer le mot de passe *", self.confirm_var, show="•")

        ctk.CTkCheckBox(
            scroll,
            text="Charger un établissement de démonstration complet (élèves, notes, bulletins, emplois du temps)",
            variable=self.seed_demo_var,
            font=font_body(12),
            text_color=pair("text_primary"),
            fg_color=pair("accent"),
        ).pack(anchor="w", pady=(12, 6))

        self.error_lbl = ctk.CTkLabel(
            scroll,
            text="",
            font=font_body(12, "bold"),
            text_color=pair("danger"),
            wraplength=510,
            justify="left",
        )
        self.error_lbl.pack(anchor="w", pady=(4, 6))

        ctk.CTkButton(
            scroll,
            text="Initialiser l’établissement et ouvrir la session",
            height=40,
            fg_color=pair("accent"),
            hover_color=pair("accent_hover"),
            text_color="#FFFFFF",
            font=font_body(13, "bold"),
            command=self._submit,
        ).pack(fill="x", pady=(6, 4))

    def _field(self, parent: Any, label: str, var: ctk.StringVar, show: str | None = None) -> None:
        ctk.CTkLabel(
            parent,
            text=label,
            font=font_body(11, "bold"),
            text_color=pair("text_secondary"),
        ).pack(anchor="w", pady=(6, 2))
        kw: dict[str, Any] = {
            "textvariable": var,
            "height": 36,
            "fg_color": pair("bg_input"),
            "border_color": pair("border_strong"),
            "text_color": pair("text_primary"),
        }
        if show:
            kw["show"] = show
        ctk.CTkEntry(parent, **kw).pack(fill="x", pady=(0, 4))

    def _submit(self) -> None:
        if self.password_var.get() != self.confirm_var.get():
            self.error_lbl.configure(text="Les deux mots de passe ne correspondent pas.")
            return
        try:
            actor = setup_initial_admin(
                school_name=self.school_name_var.get(),
                school_type=self.school_type_var.get(),
                academic_system=self.academic_system_var.get(),
                grading_scale=int(self.scale_var.get()),
                first_name=self.first_name_var.get(),
                last_name=self.last_name_var.get(),
                email=self.email_var.get(),
                password=self.password_var.get(),
            )
            if self.seed_demo_var.get():
                seed_demo_data()
            save_ui_preferences({"last_email": actor.email})
            self.on_authenticated(actor)
        except DomainError as exc:
            self.error_lbl.configure(text=str(exc))


class LoginFrame(ctk.CTkFrame):
    """Écran de connexion locale sécurisée."""

    def __init__(
        self,
        parent: Any,
        on_authenticated: Callable[[ActorContext], None],
        on_toggle_theme: Callable[[], None],
    ) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.on_authenticated = on_authenticated
        self.on_toggle_theme = on_toggle_theme

        settings = get_school_settings()
        prefs = load_ui_preferences()

        top_bar = ctk.CTkFrame(self, fg_color="transparent")
        top_bar.pack(fill="x", padx=28, pady=18)
        ctk.CTkButton(
            top_bar,
            text="Clair / Sombre",
            width=120,
            height=32,
            fg_color=pair("bg_card"),
            border_width=1,
            border_color=pair("border"),
            text_color=pair("text_primary"),
            hover_color=pair("bg_hover"),
            command=self.on_toggle_theme,
        ).pack(side="right")

        card = ctk.CTkFrame(
            self,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=12,
            width=440,
        )
        card.place(relx=0.5, rely=0.49, anchor="center")

        box = ctk.CTkFrame(card, fg_color="transparent")
        box.pack(fill="both", expand=True, padx=30, pady=28)

        ctk.CTkLabel(
            box,
            text="Académia",
            font=font_display(24, "bold"),
            text_color=pair("accent"),
        ).pack(anchor="w")
        ctk.CTkLabel(
            box,
            text=settings.get("school_name") or "Gestion Scolaire",
            font=font_display(15, "bold"),
            text_color=pair("text_primary"),
        ).pack(anchor="w", pady=(2, 2))
        ctk.CTkLabel(
            box,
            text="Connectez-vous à votre espace de gestion hors ligne.",
            font=font_body(12),
            text_color=pair("text_secondary"),
        ).pack(anchor="w", pady=(0, 18))

        self.email_var = ctk.StringVar(value=prefs.get("last_email", ""))
        self.password_var = ctk.StringVar()

        ctk.CTkLabel(box, text="Adresse e-mail", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        self.email_entry = ctk.CTkEntry(
            box,
            textvariable=self.email_var,
            height=38,
            width=360,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
            placeholder_text="prenom.nom@academia.local",
        )
        self.email_entry.pack(fill="x", pady=(0, 10))

        ctk.CTkLabel(box, text="Mot de passe", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        self.pw_entry = ctk.CTkEntry(
            box,
            textvariable=self.password_var,
            show="•",
            height=38,
            width=360,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
        )
        self.pw_entry.pack(fill="x", pady=(0, 8))
        self.pw_entry.bind("<Return>", lambda _e: self._submit())
        self.email_entry.bind("<Return>", lambda _e: self.pw_entry.focus_set())

        self.error_lbl = ctk.CTkLabel(
            box,
            text="",
            font=font_body(12, "bold"),
            text_color=pair("danger"),
            wraplength=360,
            justify="left",
        )
        self.error_lbl.pack(anchor="w", pady=(2, 8))

        ctk.CTkButton(
            box,
            text="Se connecter",
            height=40,
            fg_color=pair("accent"),
            hover_color=pair("accent_hover"),
            text_color="#FFFFFF",
            font=font_body(13, "bold"),
            command=self._submit,
        ).pack(fill="x", pady=(4, 0))

        self.after(80, lambda: self.pw_entry.focus_set() if self.email_var.get() else self.email_entry.focus_set())

    def _submit(self) -> None:
        try:
            actor = login_local(self.email_var.get(), self.password_var.get())
            save_ui_preferences({"last_email": actor.email})
            self.on_authenticated(actor)
        except DomainError as exc:
            self.error_lbl.configure(text=str(exc))
