"""Vue 2 : Gestion des années scolaires (créer, activer, clôturer, réouvrir, supprimer, dupliquer) et périodes."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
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
    suggest_next_academic_year_name,
    update_academic_year,
    update_term,
)
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import (
    ConfirmDialog,
    ModalWindow,
    PageHeader,
    execute_delete_with_force,
    execute_with_feedback,
)

STATUS_FR = {"ACTIVE": "Active", "DRAFT": "Brouillon", "CLOSED": "Clôturée"}


class AcademicYearsView(ctk.CTkFrame):
    """Gestion complète du cycle de vie des années scolaires et trimestres/semestres."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self._years: list[dict[str, Any]] = []
        self._selected_year: dict[str, Any] | None = None

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(
            outer,
            "Années scolaires & Périodes",
            "Créez, activez, clôturez, réouvrez ou dupliquez vos années et trimestres/semestres.",
        )
        hdr.pack(fill="x", pady=(0, 14))
        if self.actor.has_permission("academic_years:manage"):
            ctk.CTkButton(
                hdr.actions,
                text="+ Nouvelle année scolaire",
                height=36,
                fg_color=pair("accent"),
                hover_color=pair("accent_hover"),
                text_color="#FFFFFF",
                font=font_body(12, "bold"),
                command=lambda: self._open_year_modal(None),
            ).pack(side="left")

        grid = ctk.CTkFrame(outer, fg_color="transparent")
        grid.pack(fill="both", expand=True)
        grid.grid_columnconfigure(0, weight=3)
        grid.grid_columnconfigure(1, weight=2)
        grid.grid_rowconfigure(0, weight=1)

        # Panneau gauche : Années scolaires
        left = ctk.CTkFrame(
            grid,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        left.grid(row=0, column=0, sticky="nsew", padx=(0, 10))

        self.years_table = DataTable(
            left,
            columns=[
                TableColumn("name", "Année scolaire", 130),
                TableColumn("start_date", "Début", 100, "center", False),
                TableColumn("end_date", "Fin", 100, "center", False),
                TableColumn("status_fr", "Statut", 95, "center", False),
                TableColumn("terms_count", "Périodes", 80, "center", False),
                TableColumn("classes_count", "Classes", 75, "center", False),
            ],
            on_select=self._on_year_selected,
            height=12,
        )
        self.years_table.pack(fill="both", expand=True, padx=14, pady=(14, 8))

        if self.actor.has_permission("academic_years:manage"):
            bar = ctk.CTkFrame(left, fg_color="transparent")
            bar.pack(fill="x", padx=14, pady=(0, 14))
            for text, cmd, style in [
                ("Modifier", self._edit_selected_year, "neutral"),
                ("Activer", self._activate_selected_year, "accent"),
                ("Clôturer", self._close_selected_year, "warn"),
                ("Réouvrir", self._reopen_selected_year, "neutral"),
                ("Dupliquer", self._open_duplicate_modal, "neutral"),
                ("Supprimer", self._delete_selected_year, "danger"),
            ]:
                fg = pair("accent") if style == "accent" else (pair("danger_soft") if style == "danger" else pair("bg_card_alt"))
                tc = "#FFFFFF" if style == "accent" else (pair("danger") if style == "danger" else pair("text_primary"))
                ctk.CTkButton(
                    bar,
                    text=text,
                    width=88,
                    height=30,
                    fg_color=fg,
                    hover_color=pair("danger") if style == "danger" else pair("bg_hover"),
                    text_color=tc,
                    font=font_body(11, "bold"),
                    command=cmd,
                ).pack(side="left", padx=(0, 6))

        # Panneau droit : Périodes de l'année sélectionnée
        right = ctk.CTkFrame(
            grid,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        right.grid(row=0, column=1, sticky="nsew")

        r_hdr = ctk.CTkFrame(right, fg_color="transparent")
        r_hdr.pack(fill="x", padx=14, pady=(14, 8))
        self.terms_title_lbl = ctk.CTkLabel(
            r_hdr,
            text="Périodes scolaires",
            font=font_display(15, "bold"),
            text_color=pair("text_primary"),
        )
        self.terms_title_lbl.pack(side="left")
        if self.actor.has_permission("academic_years:manage"):
            ctk.CTkButton(
                r_hdr,
                text="+ Période",
                width=92,
                height=30,
                fg_color=pair("accent"),
                text_color="#FFFFFF",
                font=font_body(11, "bold"),
                command=lambda: self._open_term_modal(None),
            ).pack(side="right")

        self.terms_table = DataTable(
            right,
            columns=[
                TableColumn("order_index", "#", 40, "center", False),
                TableColumn("name", "Période", 130),
                TableColumn("start_date", "Début", 95, "center", False),
                TableColumn("end_date", "Fin", 95, "center", False),
                TableColumn("current_label", "Courante", 75, "center", False),
            ],
            height=12,
        )
        self.terms_table.pack(fill="both", expand=True, padx=14, pady=(0, 8))

        if self.actor.has_permission("academic_years:manage"):
            t_bar = ctk.CTkFrame(right, fg_color="transparent")
            t_bar.pack(fill="x", padx=14, pady=(0, 14))
            ctk.CTkButton(
                t_bar,
                text="Définir courante",
                height=30,
                fg_color=pair("accent"),
                text_color="#FFFFFF",
                font=font_body(11, "bold"),
                command=self._set_selected_term_current,
            ).pack(side="left", padx=(0, 6))
            ctk.CTkButton(
                t_bar,
                text="Modifier",
                width=80,
                height=30,
                fg_color=pair("bg_card_alt"),
                hover_color=pair("bg_hover"),
                text_color=pair("text_primary"),
                command=self._edit_selected_term,
            ).pack(side="left", padx=(0, 6))
            ctk.CTkButton(
                t_bar,
                text="Supprimer",
                width=86,
                height=30,
                fg_color=pair("danger_soft"),
                hover_color=pair("danger"),
                text_color=pair("danger"),
                command=self._delete_selected_term,
            ).pack(side="left")

        self.refresh()

    def on_theme_changed(self) -> None:
        self.years_table.refresh_theme()
        self.terms_table.refresh_theme()

    def refresh(self) -> None:
        prev_id = self._selected_year["id"] if self._selected_year else None
        self._years = list_academic_years()
        rows = []
        for y in self._years:
            rows.append(
                {
                    **y,
                    "status_fr": STATUS_FR.get(y["status"], y["status"]),
                    "terms_count": len(y["terms"]),
                    "classes_count": y["stats"]["classes_count"],
                }
            )
        self.years_table.set_rows(rows)
        self.shell.refresh_context_badges()

        target = next((y for y in self._years if y["id"] == prev_id), None)
        if not target and self._years:
            target = next((y for y in self._years if y["status"] == "ACTIVE"), self._years[0])
        self._selected_year = target
        self._render_terms()

    def _on_year_selected(self, row: dict[str, Any] | None) -> None:
        if row:
            self._selected_year = next((y for y in self._years if y["id"] == row["id"]), None)
            self._render_terms()

    def _render_terms(self) -> None:
        if not self._selected_year:
            self.terms_title_lbl.configure(text="Périodes scolaires")
            self.terms_table.set_rows([])
            return
        self.terms_title_lbl.configure(text=f"Périodes — {self._selected_year['name']}")
        rows = [
            {**t, "current_label": "Oui" if t["is_current"] else "Non"}
            for t in self._selected_year["terms"]
        ]
        self.terms_table.set_rows(rows)

    def _require_year(self) -> dict[str, Any] | None:
        if not self._selected_year:
            self.toast.show("Sélectionnez d’abord une année scolaire.", kind="warning")
            return None
        return self._selected_year

    def _open_year_modal(self, existing: dict[str, Any] | None) -> None:
        is_edit = existing is not None
        modal = ModalWindow(
            self,
            f"Modifier l’année {existing['name']}" if is_edit else "Nouvelle année scolaire",
            width=460,
            height=380,
        )
        name_var = ctk.StringVar(value=existing["name"] if existing else "2027-2028")
        start_var = ctk.StringVar(value=existing["start_date"] if existing else "2027-09-01")
        end_var = ctk.StringVar(value=existing["end_date"] if existing else "2028-07-05")
        mode_var = ctk.StringVar(value="TRIMESTER")

        for lbl, var in [
            ("Libellé (ex: 2027-2028) *", name_var),
            ("Date de début (AAAA-MM-JJ) *", start_var),
            ("Date de fin (AAAA-MM-JJ) *", end_var),
        ]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))

        if not is_edit:
            ctk.CTkLabel(modal.body, text="Génération automatique des périodes", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkOptionMenu(modal.body, variable=mode_var, values=["TRIMESTER", "SEMESTER", "NONE"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))

        def save() -> None:
            payload = {
                "name": name_var.get(),
                "start_date": start_var.get(),
                "end_date": end_var.get(),
                "auto_generate_periods": mode_var.get(),
            }
            fn = (
                (lambda: update_academic_year(existing["id"], payload, self.actor))
                if existing
                else (lambda: create_academic_year(payload, self.actor))
            )
            ok, res = execute_with_feedback(modal, self.toast, fn, success_message="Année scolaire enregistrée.")
            if ok:
                if res:
                    self._selected_year = res
                modal.destroy()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=save).pack(side="right", pady=12)

    def _edit_selected_year(self) -> None:
        y = self._require_year()
        if y:
            self._open_year_modal(y)

    def _activate_selected_year(self) -> None:
        y = self._require_year()
        if not y:
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: activate_academic_year(y["id"], self.actor),
            success_message=f"L’année « {y['name']} » est désormais active.",
        )
        if ok:
            self.refresh()

    def _close_selected_year(self) -> None:
        y = self._require_year()
        if not y:
            return
        if not ConfirmDialog.ask(
            self,
            "Clôturer l’année scolaire",
            f"Clôturer « {y['name']} » ? Les classes, notes et bulletins deviendront en lecture seule jusqu’à une éventuelle réouverture.",
            confirm_text="Clôturer",
            danger=True,
        ):
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: close_academic_year(y["id"], self.actor),
            success_message=f"Année « {y['name']} » clôturée.",
        )
        if ok:
            self.refresh()

    def _reopen_selected_year(self) -> None:
        y = self._require_year()
        if not y:
            return
        modal = ModalWindow(self, f"Réouvrir l’année {y['name']}", width=420, height=250, scrollable=False)
        status_var = ctk.StringVar(value="ACTIVE")
        ctk.CTkLabel(
            modal.body,
            text="Choisissez le statut après réouverture :",
            font=font_body(12, "bold"),
            text_color=pair("text_primary"),
        ).pack(anchor="w", pady=(6, 10))
        ctk.CTkRadioButton(modal.body, text="Remettre en service comme année ACTIVE", variable=status_var, value="ACTIVE", fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w", pady=4)
        ctk.CTkRadioButton(modal.body, text="Réouvrir en mode BROUILLON (DRAFT)", variable=status_var, value="DRAFT", fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w", pady=4)

        def confirm() -> None:
            ok, _ = execute_with_feedback(
                modal,
                self.toast,
                lambda: reopen_academic_year(y["id"], status_var.get(), self.actor),
                success_message=f"Année « {y['name']} » réouverte.",
            )
            if ok:
                modal.destroy()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Réouvrir", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=confirm).pack(side="right", pady=12)

    def _delete_selected_year(self) -> None:
        y = self._require_year()
        if not y:
            return
        if execute_delete_with_force(
            self,
            self.toast,
            y["name"],
            lambda force: delete_academic_year(y["id"], force, self.actor),
        ):
            self._selected_year = None
            self.refresh()

    def _open_duplicate_modal(self) -> None:
        y = self._require_year()
        if not y:
            return
        modal = ModalWindow(self, f"Dupliquer « {y['name']} »", width=480, height=440)
        name_var = ctk.StringVar(value=suggest_next_academic_year_name(y["name"]))
        y_start = y["start_date"]
        y_end = y["end_date"]
        next_start = f"{int(y_start[:4]) + 1}{y_start[4:]}"
        next_end = f"{int(y_end[:4]) + 1}{y_end[4:]}"
        start_var = ctk.StringVar(value=next_start)
        end_var = ctk.StringVar(value=next_end)
        mode_var = ctk.StringVar(value="COPY_SHIFTED")
        copy_cls_var = ctk.BooleanVar(value=True)
        copy_curr_var = ctk.BooleanVar(value=True)

        for lbl, var in [("Nouveau libellé *", name_var), ("Début *", start_var), ("Fin *", end_var)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Périodes", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=mode_var, values=["COPY_SHIFTED", "TRIMESTER", "SEMESTER", "NONE"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))

        ctk.CTkCheckBox(modal.body, text="Dupliquer les classes non archivées", variable=copy_cls_var, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w", pady=4)
        ctk.CTkCheckBox(modal.body, text="Dupliquer les matières et coefficients des classes", variable=copy_curr_var, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w", pady=4)

        def save() -> None:
            ok, res = execute_with_feedback(
                modal,
                self.toast,
                lambda: duplicate_academic_year(
                    y["id"],
                    {
                        "name": name_var.get(),
                        "start_date": start_var.get(),
                        "end_date": end_var.get(),
                        "period_mode": mode_var.get(),
                        "copy_classes": copy_cls_var.get(),
                        "copy_curriculum": copy_curr_var.get(),
                    },
                    self.actor,
                ),
            )
            if ok and res:
                self.toast.show(
                    f"Année dupliquée : {res['copied_classes_count']} classe(s), {res['copied_subjects_count']} matière(s).",
                    kind="success",
                )
                self._selected_year = res["year"]
                modal.destroy()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Dupliquer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _open_term_modal(self, existing: dict[str, Any] | None) -> None:
        y = self._require_year()
        if not y:
            return
        is_edit = existing is not None
        modal = ModalWindow(
            self,
            f"Modifier la période « {existing['name']} »" if is_edit else f"Nouvelle période — {y['name']}",
            width=450,
            height=400,
        )
        next_idx = (max((t["order_index"] for t in y["terms"]), default=0) + 1) if not existing else existing["order_index"]
        name_var = ctk.StringVar(value=existing["name"] if existing else f"Période {next_idx}")
        order_var = ctk.StringVar(value=str(next_idx))
        start_var = ctk.StringVar(value=existing["start_date"] if existing else y["start_date"])
        end_var = ctk.StringVar(value=existing["end_date"] if existing else y["end_date"])
        type_var = ctk.StringVar(value=existing["term_type"] if existing else "TRIMESTER")

        for lbl, var in [
            ("Nom *", name_var),
            ("Ordre (1, 2, 3...) *", order_var),
            ("Début (AAAA-MM-JJ) *", start_var),
            ("Fin (AAAA-MM-JJ) *", end_var),
        ]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        if not is_edit:
            ctk.CTkLabel(modal.body, text="Type", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkOptionMenu(modal.body, variable=type_var, values=["TRIMESTER", "SEMESTER"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x")

        def save() -> None:
            payload = {
                "name": name_var.get(),
                "order_index": int(order_var.get() or 1),
                "start_date": start_var.get(),
                "end_date": end_var.get(),
                "term_type": type_var.get(),
            }
            fn = (
                (lambda: update_term(existing["id"], payload, self.actor))
                if existing
                else (lambda: add_term(y["id"], payload, self.actor))
            )
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Période enregistrée.")
            if ok:
                modal.destroy()
                self.refresh()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _edit_selected_term(self) -> None:
        row = self.terms_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une période dans la liste de droite.", kind="warning")
            return
        self._open_term_modal(row)

    def _set_selected_term_current(self) -> None:
        row = self.terms_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une période.", kind="warning")
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: set_current_term(row["id"], self.actor),
            success_message=f"« {row['name']} » définie comme période courante.",
        )
        if ok:
            self.refresh()

    def _delete_selected_term(self) -> None:
        row = self.terms_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une période à supprimer.", kind="warning")
            return
        if not ConfirmDialog.ask(
            self,
            "Supprimer la période",
            f"Supprimer la période « {row['name']} » ?",
            confirm_text="Supprimer",
            danger=True,
        ):
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: delete_term(row["id"], self.actor),
            success_message="Période supprimée.",
        )
        if ok:
            self.refresh()
