"""Vue 5 : Parents & responsables légaux et rattachement aux élèves."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, pair
from academia.services.guardian_service import (
    create_guardian,
    delete_guardian,
    link_student_to_guardian,
    list_guardians,
    unlink_student_from_guardian,
    update_guardian,
)
from academia.services.student_service import list_students
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import ConfirmDialog, ModalWindow, PageHeader, execute_with_feedback


class GuardiansView(ctk.CTkFrame):
    """Gestion des parents et liens de responsabilité légale."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_write = self.actor.has_permission("guardians:write")
        self.search_var = ctk.StringVar()

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Parents & Responsables légaux", "Gérez les familles et leurs rattachements aux dossiers élèves.")
        hdr.pack(fill="x", pady=(0, 12))
        if self.can_write:
            ctk.CTkButton(hdr.actions, text="+ Nouveau parent", height=36, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_modal(None)).pack(side="left")

        toolbar = ctk.CTkFrame(outer, fg_color="transparent")
        toolbar.pack(fill="x", pady=(0, 10))
        entry = ctk.CTkEntry(toolbar, textvariable=self.search_var, placeholder_text="Rechercher par nom, téléphone ou e-mail...", width=320, height=34, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary"))
        entry.pack(side="left")
        entry.bind("<KeyRelease>", lambda _e: self.refresh())

        self.table = DataTable(
            outer,
            columns=[
                TableColumn("full_name", "Nom complet", 170),
                TableColumn("phone", "Téléphone", 130),
                TableColumn("email", "E-mail", 180),
                TableColumn("profession", "Profession", 140),
                TableColumn("children_str", "Élèves rattachés", 240),
            ],
            on_double_click=lambda r: self._open_modal(r) if self.can_write else None,
            height=15,
        )
        self.table.pack(fill="both", expand=True, pady=(0, 10))

        if self.can_write:
            bar = ctk.CTkFrame(outer, fg_color="transparent")
            bar.pack(fill="x")
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=self._edit_selected).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Gérer les élèves rattachés", width=190, fg_color=pair("accent"), text_color="#FFFFFF", command=self._manage_links).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected).pack(side="left")

        self.refresh()

    def on_theme_changed(self) -> None:
        self.table.refresh_theme()

    def refresh(self) -> None:
        items = list_guardians(search=self.search_var.get())
        for g in items:
            g["full_name"] = f"{g['last_name']} {g['first_name']}"
            g["children_str"] = ", ".join(f"{s['last_name']} {s['first_name']}" for s in g["students"]) or "Aucun élève"
        self.table.set_rows(items)

    def _edit_selected(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un responsable légal.", kind="warning")
            return
        self._open_modal(row)

    def _open_modal(self, existing: dict[str, Any] | None) -> None:
        modal = ModalWindow(self, "Modifier le parent" if existing else "Nouveau parent / tuteur", width=470, height=480)
        fn_v = ctk.StringVar(value=existing["first_name"] if existing else "")
        ln_v = ctk.StringVar(value=existing["last_name"] if existing else "")
        ph_v = ctk.StringVar(value=existing["phone"] if existing else "")
        sp_v = ctk.StringVar(value=existing["secondary_phone"] if existing else "")
        em_v = ctk.StringVar(value=existing["email"] if existing else "")
        pr_v = ctk.StringVar(value=existing["profession"] if existing else "")
        ad_v = ctk.StringVar(value=existing["address"] if existing else "")

        for lbl, var in [
            ("Prénom *", fn_v),
            ("Nom *", ln_v),
            ("Téléphone principal *", ph_v),
            ("Téléphone secondaire", sp_v),
            ("E-mail", em_v),
            ("Profession", pr_v),
            ("Adresse", ad_v),
        ]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        def save() -> None:
            payload = {
                "first_name": fn_v.get(),
                "last_name": ln_v.get(),
                "phone": ph_v.get(),
                "secondary_phone": sp_v.get(),
                "email": em_v.get(),
                "profession": pr_v.get(),
                "address": ad_v.get(),
            }
            fn = (lambda: update_guardian(existing["id"], payload, self.actor)) if existing else (lambda: create_guardian(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Responsable légal enregistré.")
            if ok:
                modal.destroy()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _manage_links(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un responsable légal.", kind="warning")
            return
        all_students = list_students(limit=500)["items"]
        if not all_students:
            self.toast.show("Aucun élève disponible.", kind="warning")
            return

        modal = ModalWindow(self, f"Élèves de {row['full_name']}", width=520, height=460)
        st_map = {f"{s['last_name']} {s['first_name']} ({s['matricule']})": s["id"] for s in all_students}
        st_var = ctk.StringVar(value=list(st_map.keys())[0])
        rel_var = ctk.StringVar(value="PARENT")

        add_box = ctk.CTkFrame(modal.body, fg_color="transparent")
        add_box.pack(fill="x", pady=(0, 12))
        ctk.CTkOptionMenu(add_box, variable=st_var, values=list(st_map.keys()), width=250, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(side="left", padx=(0, 6))
        ctk.CTkOptionMenu(add_box, variable=rel_var, values=["PARENT", "FATHER", "MOTHER", "LEGAL_GUARDIAN"], width=120, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(side="left", padx=(0, 6))

        links_frame = ctk.CTkFrame(modal.body, fg_color="transparent")
        links_frame.pack(fill="both", expand=True)

        def render_links(guardian_data: dict[str, Any]) -> None:
            for w in links_frame.winfo_children():
                w.destroy()
            for st in guardian_data["students"]:
                line = ctk.CTkFrame(links_frame, fg_color=pair("bg_card_alt"), corner_radius=6)
                line.pack(fill="x", pady=3)
                ctk.CTkLabel(line, text=f"{st['last_name']} {st['first_name']} ({st['matricule']}) — {st['relationship']}", font=font_body(12), text_color=pair("text_primary")).pack(side="left", padx=10, pady=8)
                ctk.CTkButton(line, text="Détacher", width=80, height=26, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=lambda sid=st["student_id"]: do_unlink(sid)).pack(side="right", padx=8)

        def do_link() -> None:
            ok, updated = execute_with_feedback(
                modal,
                self.toast,
                lambda: link_student_to_guardian(row["id"], {"student_id": st_map[st_var.get()], "relationship": rel_var.get()}, self.actor),
                success_message="Élève associé.",
            )
            if ok and updated:
                render_links(updated)
                self.refresh()

        def do_unlink(student_id: int) -> None:
            ok, updated = execute_with_feedback(
                modal,
                self.toast,
                lambda: unlink_student_from_guardian(row["id"], student_id, self.actor),
                success_message="Lien supprimé.",
            )
            if ok and updated:
                render_links(updated)
                self.refresh()

        ctk.CTkButton(add_box, text="Associer", width=80, fg_color=pair("accent"), text_color="#FFFFFF", command=do_link).pack(side="left")
        render_links(row)
        ctk.CTkButton(modal.footer, text="Fermer", width=100, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=20, pady=12)

    def _delete_selected(self) -> None:
        row = self.table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un responsable légal.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Supprimer le parent", f"Supprimer « {row['full_name']} » ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_guardian(row["id"], self.actor), success_message="Parent supprimé.")
        if ok:
            self.refresh()
