"""Vue 11 : Gestion des utilisateurs, rôles attribués et mots de passe locaux."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, pair
from academia.services.user_service import (
    create_user,
    delete_user,
    list_roles,
    list_users,
    set_user_password,
    update_user,
)
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import ConfirmDialog, ModalWindow, PageHeader, execute_with_feedback


class UsersView(ctk.CTkFrame):
    """Administration des comptes utilisateurs locaux et de leurs rôles."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_write = self.actor.has_permission("users:write")

        self.search_var = ctk.StringVar()
        self.role_var = ctk.StringVar(value="Tous les rôles")
        self._role_map: dict[str, str] = {}
        self._all_roles: list[dict[str, Any]] = []

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Utilisateurs & Comptes", "Administrez les accès locaux, les rôles attribués et la réinitialisation des mots de passe.")
        hdr.pack(fill="x", pady=(0, 12))
        if self.can_write:
            ctk.CTkButton(hdr.actions, text="+ Nouvel utilisateur", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_user_modal(None)).pack(side="left")

        fbar = ctk.CTkFrame(outer, fg_color="transparent")
        fbar.pack(fill="x", pady=(0, 10))
        e_search = ctk.CTkEntry(fbar, textvariable=self.search_var, placeholder_text="Rechercher nom ou e-mail...", width=260, height=34, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary"))
        e_search.pack(side="left", padx=(0, 8))
        e_search.bind("<KeyRelease>", lambda _e: self.refresh())

        self.role_menu = ctk.CTkOptionMenu(fbar, variable=self.role_var, values=["Tous les rôles"], width=190, height=34, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh())
        self.role_menu.pack(side="left")

        self.table = DataTable(
            outer,
            columns=[
                TableColumn("full_name", "Nom complet", 180),
                TableColumn("email", "E-mail", 210),
                TableColumn("roles_str", "Rôles", 180),
                TableColumn("pw_str", "Mot de passe", 100, "center", False),
                TableColumn("status_str", "Statut", 90, "center", False),
            ],
            on_double_click=lambda r: self._open_user_modal(r) if self.can_write else None,
            height=15,
        )
        self.table.pack(fill="both", expand=True, pady=(0, 10))

        if self.can_write:
            bar = ctk.CTkFrame(outer, fg_color="transparent")
            bar.pack(fill="x")
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=self._edit_selected).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Définir mot de passe", width=150, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=self._open_pw_modal).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Activer / Désactiver", width=140, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=self._toggle_active).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected).pack(side="left")

        self._load_roles()
        self.refresh()

    def on_theme_changed(self) -> None:
        self.table.refresh_theme()

    def _load_roles(self) -> None:
        self._all_roles = list_roles()
        self._role_map = {r["name"]: r["code"] for r in self._all_roles}
        self.role_menu.configure(values=["Tous les rôles", *self._role_map.keys()])

    def refresh(self) -> None:
        rc = self._role_map.get(self.role_var.get(), "")
        users = list_users(search=self.search_var.get(), role_code=rc)
        for u in users:
            u["full_name"] = f"{u['last_name']} {u['first_name']}"
            u["roles_str"] = ", ".join(r["name"] for r in u["roles"])
            u["pw_str"] = "Configuré" if u["has_local_password"] else "Aucun"
            u["status_str"] = "Actif" if u["is_active"] else "Désactivé"
        self.table.set_rows(users)

    def _edit_selected(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un utilisateur.", kind="warning")
            return
        self._open_user_modal(row)

    def _open_user_modal(self, existing: dict[str, Any] | None) -> None:
        modal = ModalWindow(self, "Modifier l’utilisateur" if existing else "Nouvel utilisateur", width=480, height=560)
        fn_v = ctk.StringVar(value=existing["first_name"] if existing else "")
        ln_v = ctk.StringVar(value=existing["last_name"] if existing else "")
        em_v = ctk.StringVar(value=existing["email"] if existing else "")
        ph_v = ctk.StringVar(value=existing["phone"] if existing else "")
        pw_v = ctk.StringVar()
        act_v = ctk.BooleanVar(value=bool(existing["is_active"]) if existing else True)

        for lbl, var in [("Prénom *", fn_v), ("Nom *", ln_v), ("E-mail *", em_v), ("Téléphone", ph_v)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            state = "disabled" if (existing and lbl.startswith("E-mail")) else "normal"
            ctk.CTkEntry(modal.body, textvariable=var, state=state, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Mot de passe initial" if not existing else "Nouveau mot de passe (optionnel)", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=pw_v, show="•", fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))

        ctk.CTkLabel(modal.body, text="Rôles attribués *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 4))
        existing_codes = {r["code"] for r in existing["roles"]} if existing else set()
        role_vars: dict[str, ctk.BooleanVar] = {}
        for r in self._all_roles:
            v = ctk.BooleanVar(value=r["code"] in existing_codes)
            role_vars[r["code"]] = v
            ctk.CTkCheckBox(modal.body, text=f"{r['name']} ({r['code']})", variable=v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w", pady=2)

        ctk.CTkCheckBox(modal.body, text="Compte actif", variable=act_v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w", pady=(10, 4))

        def save() -> None:
            selected_codes = [code for code, var in role_vars.items() if var.get()]
            payload: dict[str, Any] = {
                "first_name": fn_v.get(),
                "last_name": ln_v.get(),
                "email": em_v.get(),
                "phone": ph_v.get(),
                "is_active": act_v.get(),
                "role_codes": selected_codes,
            }
            if pw_v.get().strip():
                payload["local_password"] = pw_v.get()
            fn = (lambda: update_user(existing["id"], payload, self.actor)) if existing else (lambda: create_user(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Utilisateur enregistré.")
            if ok:
                modal.destroy()
                self.shell.reload_actor()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _open_pw_modal(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un utilisateur.", kind="warning")
            return
        modal = ModalWindow(self, f"Mot de passe — {row['full_name']}", width=400, height=230, scrollable=False)
        pw_v = ctk.StringVar()
        ctk.CTkLabel(modal.body, text="Nouveau mot de passe (min. 8 car.) *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(6, 4))
        ctk.CTkEntry(modal.body, textvariable=pw_v, show="•", fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x")

        def save() -> None:
            ok, _ = execute_with_feedback(modal, self.toast, lambda: set_user_password(row["id"], pw_v.get(), self.actor), success_message="Mot de passe mis à jour.")
            if ok:
                modal.destroy()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _toggle_active(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un utilisateur.", kind="warning")
            return
        new_st = not row["is_active"]
        ok, _ = execute_with_feedback(self, self.toast, lambda: update_user(row["id"], {"is_active": new_st}, self.actor), success_message="Statut modifié.")
        if ok:
            self.refresh()

    def _delete_selected(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un utilisateur.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Supprimer l’utilisateur", f"Supprimer définitivement le compte « {row['email']} » ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_user(row["id"], self.actor), success_message="Utilisateur supprimé.")
        if ok:
            self.refresh()
