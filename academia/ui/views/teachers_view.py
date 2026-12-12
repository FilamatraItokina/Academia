"""Vue 4 : Répertoire des enseignants."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, pair
from academia.services.teacher_service import create_teacher, delete_teacher, list_teachers, update_teacher
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import ConfirmDialog, ModalWindow, PageHeader, execute_with_feedback


class TeachersView(ctk.CTkFrame):
    """Gestion des enseignants, spécialités et affectations."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_write = self.actor.has_permission("teachers:write")

        self.search_var = ctk.StringVar()

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Corps enseignant", "Consultez et administrez les fiches professeurs et leurs affectations.")
        hdr.pack(fill="x", pady=(0, 12))
        if self.can_write:
            ctk.CTkButton(hdr.actions, text="+ Nouvel enseignant", height=36, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_modal(None)).pack(side="left")

        toolbar = ctk.CTkFrame(outer, fg_color="transparent")
        toolbar.pack(fill="x", pady=(0, 10))
        entry = ctk.CTkEntry(toolbar, textvariable=self.search_var, placeholder_text="Rechercher par nom, matricule, spécialité...", width=320, height=34, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary"))
        entry.pack(side="left")
        entry.bind("<KeyRelease>", lambda _e: self.refresh())

        self.table = DataTable(
            outer,
            columns=[
                TableColumn("employee_code", "Matricule", 110, "center", False),
                TableColumn("full_name", "Nom complet", 170),
                TableColumn("specialty", "Spécialité", 150),
                TableColumn("email", "E-mail", 190),
                TableColumn("phone", "Téléphone", 120),
                TableColumn("assignments_preview", "Affectations", 220),
                TableColumn("active_str", "Statut", 80, "center", False),
            ],
            on_double_click=lambda r: self._open_modal(r) if self.can_write else None,
            height=15,
        )
        self.table.pack(fill="both", expand=True, pady=(0, 10))

        if self.can_write:
            bar = ctk.CTkFrame(outer, fg_color="transparent")
            bar.pack(fill="x")
            ctk.CTkButton(bar, text="Modifier", width=110, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=self._edit_selected).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=110, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected).pack(side="left")

        self.refresh()

    def on_theme_changed(self) -> None:
        self.table.refresh_theme()

    def refresh(self) -> None:
        items = list_teachers(search=self.search_var.get())
        for item in items:
            item["full_name"] = f"{item['last_name']} {item['first_name']}"
            item["active_str"] = "Actif" if item["is_active"] else "Inactif"
        self.table.set_rows(items)

    def _edit_selected(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un enseignant.", kind="warning")
            return
        self._open_modal(row)

    def _open_modal(self, existing: dict[str, Any] | None) -> None:
        modal = ModalWindow(self, "Modifier l’enseignant" if existing else "Nouvel enseignant", width=480, height=520)
        code_v = ctk.StringVar(value=existing["employee_code"] if existing else "")
        fn_v = ctk.StringVar(value=existing["first_name"] if existing else "")
        ln_v = ctk.StringVar(value=existing["last_name"] if existing else "")
        mail_v = ctk.StringVar(value=existing["email"] if existing else "")
        phone_v = ctk.StringVar(value=existing["phone"] if existing else "")
        spec_v = ctk.StringVar(value=existing["specialty"] if existing else "")
        qual_v = ctk.StringVar(value=existing["qualification"] if existing else "")
        contract_v = ctk.StringVar(value=existing["contract_type"] if existing else "PERMANENT")
        active_v = ctk.BooleanVar(value=bool(existing["is_active"]) if existing else True)

        for lbl, var in [
            ("Matricule (auto si vide)", code_v),
            ("Prénom *", fn_v),
            ("Nom *", ln_v),
            ("E-mail *", mail_v),
            ("Téléphone", phone_v),
            ("Spécialité *", spec_v),
            ("Diplôme / Qualification", qual_v),
        ]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Contrat", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=contract_v, values=["PERMANENT", "VACATAIRE", "CONTRACTUEL"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))
        ctk.CTkCheckBox(modal.body, text="Enseignant actif", variable=active_v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w")

        def save() -> None:
            payload = {
                "employee_code": code_v.get(),
                "first_name": fn_v.get(),
                "last_name": ln_v.get(),
                "email": mail_v.get(),
                "phone": phone_v.get(),
                "specialty": spec_v.get(),
                "qualification": qual_v.get(),
                "contract_type": contract_v.get(),
                "is_active": active_v.get(),
            }
            fn = (lambda: update_teacher(existing["id"], payload, self.actor)) if existing else (lambda: create_teacher(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Enseignant enregistré.")
            if ok:
                modal.destroy()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_selected(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un enseignant.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Supprimer l’enseignant", f"Supprimer la fiche de {row['full_name']} ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_teacher(row["id"], self.actor), success_message="Enseignant supprimé.")
        if ok:
            self.refresh()
