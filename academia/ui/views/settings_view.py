"""Vue 14 : Paramètres de l'établissement, sauvegarde/restauration SQLite et données de démo."""

from __future__ import annotations

from tkinter import filedialog
from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, font_mono, pair
from academia.db.seed_demo import DEMO_DEFAULT_PASSWORD, seed_demo_data
from academia.services.settings_service import (
    export_database_backup,
    get_database_stats,
    get_school_settings,
    import_database_restore,
    update_school_settings,
)
from academia.ui.components.dialogs import ConfirmDialog, PageHeader, execute_with_feedback


class SettingsView(ctk.CTkFrame):
    """Configuration générale de l'école et maintenance SQLite locale."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_manage = self.actor.has_permission("settings:manage")

        scroll = ctk.CTkScrollableFrame(self, fg_color="transparent")
        scroll.pack(fill="both", expand=True, padx=22, pady=18)

        PageHeader(scroll, "Paramètres & Sauvegarde SQLite", "Identité de l’établissement, système académique et sauvegarde hors ligne.").pack(fill="x", pady=(0, 14))

        grid = ctk.CTkFrame(scroll, fg_color="transparent")
        grid.pack(fill="both", expand=True)
        grid.grid_columnconfigure(0, weight=3)
        grid.grid_columnconfigure(1, weight=2)

        # Carte gauche : Paramètres école
        left = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        left.grid(row=0, column=0, sticky="nsew", padx=(0, 10))
        lbox = ctk.CTkFrame(left, fg_color="transparent")
        lbox.pack(fill="both", expand=True, padx=18, pady=16)

        ctk.CTkLabel(lbox, text="Identité & Système scolaire", font=font_display(15, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(0, 10))

        self.name_v = ctk.StringVar()
        self.type_v = ctk.StringVar()
        self.sys_v = ctk.StringVar()
        self.scale_v = ctk.StringVar()
        self.curr_v = ctk.StringVar()
        self.addr_v = ctk.StringVar()
        self.phone_v = ctk.StringVar()
        self.email_v = ctk.StringVar()

        for lbl, var in [
            ("Nom de l’établissement *", self.name_v),
            ("Adresse", self.addr_v),
            ("Téléphone", self.phone_v),
            ("E-mail officiel", self.email_v),
            ("Devise", self.curr_v),
        ]:
            ctk.CTkLabel(lbox, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(lbox, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        for lbl, var, vals in [
            ("Type d’établissement", self.type_v, ["PRIMAIRE", "COLLEGE", "LYCEE", "LYCEE_COLLEGE", "COMPLEXE"]),
            ("Système académique", self.sys_v, ["TRIMESTER", "SEMESTER"]),
            ("Échelle de notation", self.scale_v, ["20", "10", "100"]),
        ]:
            ctk.CTkLabel(lbox, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkOptionMenu(lbox, variable=var, values=vals, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        if self.can_manage:
            ctk.CTkButton(lbox, text="Enregistrer les paramètres", height=36, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._save_settings).pack(anchor="e", pady=(10, 0))

        # Carte droite : Base SQLite & Maintenance
        right = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        right.grid(row=0, column=1, sticky="nsew")
        rbox = ctk.CTkFrame(right, fg_color="transparent")
        rbox.pack(fill="both", expand=True, padx=18, pady=16)

        ctk.CTkLabel(rbox, text="Base de données SQLite locale", font=font_display(15, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(0, 10))
        self.db_info_lbl = ctk.CTkLabel(rbox, text="", font=font_mono(11), text_color=pair("text_secondary"), justify="left", wraplength=340)
        self.db_info_lbl.pack(anchor="w", pady=(0, 14))

        if self.can_manage:
            ctk.CTkButton(rbox, text="Exporter une sauvegarde (.db)", height=36, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._backup_db).pack(fill="x", pady=4)
            ctk.CTkButton(rbox, text="Restaurer depuis un fichier .db", height=36, fg_color=pair("bg_card_alt"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=self._restore_db).pack(fill="x", pady=4)
            ctk.CTkFrame(rbox, height=1, fg_color=pair("border")).pack(fill="x", pady=14)
            ctk.CTkLabel(rbox, text="Données de démonstration", font=font_body(12, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(0, 4))
            ctk.CTkLabel(rbox, text="Remplit une base vierge avec un jeu complet d’élèves, classes, notes, bulletins et emplois du temps.", font=font_body(11), text_color=pair("text_secondary"), wraplength=340, justify="left").pack(anchor="w", pady=(0, 8))
            ctk.CTkButton(rbox, text="Charger les données de démonstration", height=34, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=self._run_seed).pack(fill="x")

        self.refresh()

    def on_theme_changed(self) -> None:
        pass

    def refresh(self) -> None:
        s = get_school_settings()
        self.name_v.set(s["school_name"])
        self.type_v.set(s["school_type"])
        self.sys_v.set(s["academic_system"])
        self.scale_v.set(str(s["grading_scale"]))
        self.curr_v.set(s["currency"])
        self.addr_v.set(s["address"])
        self.phone_v.set(s["phone"])
        self.email_v.set(s["email"])

        stats = get_database_stats()
        kb = stats["size_bytes"] / 1024.0
        c = stats["counts"]
        self.db_info_lbl.configure(
            text=(
                f"Fichier : {stats['db_path']}\n"
                f"Taille  : {kb:.1f} Ko\n\n"
                f"Utilisateurs : {c['users']}   |   Élèves : {c['students']}\n"
                f"Enseignants  : {c['teachers']}   |   Classes : {c['classes']}\n"
                f"Années       : {c['academic_years']}   |   Bulletins : {c['report_cards']}"
            )
        )

    def _save_settings(self) -> None:
        payload = {
            "school_name": self.name_v.get(),
            "school_type": self.type_v.get(),
            "academic_system": self.sys_v.get(),
            "grading_scale": int(self.scale_v.get()),
            "currency": self.curr_v.get(),
            "address": self.addr_v.get(),
            "phone": self.phone_v.get(),
            "email": self.email_v.get(),
        }
        ok, _ = execute_with_feedback(self, self.toast, lambda: update_school_settings(payload, self.actor), success_message="Paramètres enregistrés.")
        if ok:
            self.shell.refresh_context_badges()
            self.refresh()

    def _backup_db(self) -> None:
        dest = filedialog.asksaveasfilename(
            title="Exporter une sauvegarde SQLite",
            defaultextension=".db",
            initialfile="academia_backup.db",
            filetypes=[("Base SQLite", "*.db *.sqlite")],
        )
        if not dest:
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: export_database_backup(dest, self.actor), success_message="Sauvegarde SQLite créée.")

    def _restore_db(self) -> None:
        src = filedialog.askopenfilename(title="Restaurer une sauvegarde SQLite", filetypes=[("Base SQLite", "*.db *.sqlite")])
        if not src:
            return
        if not ConfirmDialog.ask(
            self,
            "Restaurer la base SQLite",
            "Attention : cette opération remplace toutes les données actuelles par celles du fichier sélectionné (une copie de secours automatique est conservée). Continuer ?",
            confirm_text="Restaurer",
            danger=True,
        ):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: import_database_restore(src, self.actor), success_message="Base restaurée avec succès.")
        if ok:
            self.shell.reload_actor()
            self.shell.refresh_context_badges()
            self.refresh()

    def _run_seed(self) -> None:
        ok, res = execute_with_feedback(self, self.toast, seed_demo_data)
        if ok and res:
            if res.get("seeded"):
                self.toast.show(f"Démo chargée ({res['students_count']} élèves). Mot de passe comptes démo : {DEMO_DEFAULT_PASSWORD}", kind="success", duration_ms=6500)
                self.shell.refresh_context_badges()
                self.refresh()
            else:
                self.toast.show(res.get("message", "Base déjà peuplée."), kind="warning")
