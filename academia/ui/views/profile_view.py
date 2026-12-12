"""Vue 15 : Profil utilisateur, thème Clair/Sombre et changement de mot de passe."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.services.auth_service import change_own_password, update_own_profile
from academia.ui.components.dialogs import PageHeader, execute_with_feedback


class ProfileView(ctk.CTkFrame):
    """Espace personnel : informations, thème d'affichage, mot de passe et droits actifs."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast

        scroll = ctk.CTkScrollableFrame(self, fg_color="transparent")
        scroll.pack(fill="both", expand=True, padx=22, pady=18)

        PageHeader(scroll, "Mon profil & Préférences", f"Compte connecté : {self.actor.email}").pack(fill="x", pady=(0, 14))

        grid = ctk.CTkFrame(scroll, fg_color="transparent")
        grid.pack(fill="both", expand=True)
        grid.grid_columnconfigure((0, 1), weight=1)

        # Informations personnelles + thème
        c1 = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        c1.grid(row=0, column=0, sticky="nsew", padx=(0, 10))
        b1 = ctk.CTkFrame(c1, fg_color="transparent")
        b1.pack(fill="both", expand=True, padx=18, pady=16)

        ctk.CTkLabel(b1, text="Informations personnelles", font=font_display(15, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(0, 10))
        self.fn_v = ctk.StringVar(value=self.actor.first_name)
        self.ln_v = ctk.StringVar(value=self.actor.last_name)
        self.ph_v = ctk.StringVar(value=self.actor.phone or "")

        for lbl, var in [("Prénom *", self.fn_v), ("Nom *", self.ln_v), ("Téléphone", self.ph_v)]:
            ctk.CTkLabel(b1, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(b1, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))

        ctk.CTkButton(b1, text="Mettre à jour le profil", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._save_profile).pack(anchor="e", pady=(4, 14))

        ctk.CTkFrame(b1, height=1, fg_color=pair("border")).pack(fill="x", pady=10)
        ctk.CTkLabel(b1, text="Apparence du logiciel", font=font_display(14, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(4, 6))
        ctk.CTkButton(b1, text="Basculer Clair / Sombre", height=34, fg_color=pair("bg_card_alt"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=self.shell._toggle_theme_and_sync).pack(anchor="w")

        # Mot de passe + Rôles
        c2 = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        c2.grid(row=0, column=1, sticky="nsew")
        b2 = ctk.CTkFrame(c2, fg_color="transparent")
        b2.pack(fill="both", expand=True, padx=18, pady=16)

        ctk.CTkLabel(b2, text="Sécurité du compte", font=font_display(15, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(0, 10))
        self.cur_pw = ctk.StringVar()
        self.new_pw = ctk.StringVar()
        self.cnf_pw = ctk.StringVar()

        for lbl, var in [("Mot de passe actuel *", self.cur_pw), ("Nouveau mot de passe *", self.new_pw), ("Confirmer le nouveau *", self.cnf_pw)]:
            ctk.CTkLabel(b2, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(b2, textvariable=var, show="•", fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))

        ctk.CTkButton(b2, text="Changer le mot de passe", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._save_password).pack(anchor="e", pady=(4, 14))

        ctk.CTkFrame(b2, height=1, fg_color=pair("border")).pack(fill="x", pady=10)
        ctk.CTkLabel(b2, text=f"Rôles actifs : {', '.join(self.actor.role_names) or 'Aucun'}", font=font_body(12, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(4, 4))
        ctk.CTkLabel(
            b2,
            text=f"{len(self.actor.permissions)} permission(s) accordée(s) : {', '.join(self.actor.permissions[:12])}{'...' if len(self.actor.permissions) > 12 else ''}",
            font=font_body(11),
            text_color=pair("text_secondary"),
            wraplength=360,
            justify="left",
        ).pack(anchor="w")

    def on_theme_changed(self) -> None:
        pass

    def _save_profile(self) -> None:
        ok, updated = execute_with_feedback(
            self,
            self.toast,
            lambda: update_own_profile(self.actor, first_name=self.fn_v.get(), last_name=self.ln_v.get(), phone=self.ph_v.get()),
            success_message="Profil mis à jour.",
        )
        if ok and updated:
            self.actor = updated
            self.shell.actor = updated
            self.shell._build_sidebar()

    def _save_password(self) -> None:
        if self.new_pw.get() != self.cnf_pw.get():
            self.toast.show("La confirmation du nouveau mot de passe ne correspond pas.", kind="error")
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: change_own_password(self.actor, current_password=self.cur_pw.get(), new_password=self.new_pw.get()),
            success_message="Mot de passe modifié.",
        )
        if ok:
            self.cur_pw.set("")
            self.new_pw.set("")
            self.cnf_pw.set("")
