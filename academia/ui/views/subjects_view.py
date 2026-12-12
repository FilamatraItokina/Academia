"""Vue 7 : Catalogue des matières et programmes pédagogiques par classe."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.services.academic_year_service import get_active_year_and_term
from academia.services.class_service import list_classes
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
from academia.services.teacher_service import list_teachers
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import (
    ConfirmDialog,
    ModalWindow,
    PageHeader,
    execute_delete_with_force,
    execute_with_feedback,
)


class SubjectsView(ctk.CTkFrame):
    """Gestion des matières et configuration des coefficients/horaires par classe."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_write = self.actor.has_permission("subjects:write")

        self.search_var = ctk.StringVar()
        self.class_var = ctk.StringVar(value="")
        self._class_map: dict[str, int] = {}

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        PageHeader(outer, "Matières & Programmes", "Référentiel des disciplines, coefficients et affectations enseignants.").pack(fill="x", pady=(0, 12))

        self.tabs = ctk.CTkTabview(
            outer,
            fg_color=pair("bg_card"),
            segmented_button_fg_color=pair("bg_card_alt"),
            segmented_button_selected_color=pair("accent"),
            segmented_button_unselected_color=pair("bg_card_alt"),
            text_color=pair("text_primary"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        self.tabs.pack(fill="both", expand=True)

        self._tab_curr = self.tabs.add("Programmes par classe")
        self._tab_cat = self.tabs.add("Catalogue des matières")

        self._build_curriculum_tab()
        self._build_catalog_tab()
        self.refresh_all()

    def on_theme_changed(self) -> None:
        self.catalog_table.refresh_theme()
        self.curriculum_table.refresh_theme()

    def _build_curriculum_tab(self) -> None:
        top = ctk.CTkFrame(self._tab_curr, fg_color="transparent")
        top.pack(fill="x", padx=12, pady=(8, 8))

        self.class_menu = ctk.CTkOptionMenu(top, variable=self.class_var, values=[""], width=220, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self._refresh_curriculum())
        self.class_menu.pack(side="left", padx=(0, 10))

        self.summary_lbl = ctk.CTkLabel(top, text="", font=font_body(12, "bold"), text_color=pair("text_secondary"))
        self.summary_lbl.pack(side="left", padx=6)

        if self.can_write:
            ctk.CTkButton(top, text="+ Affecter matière", fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._open_assign_modal).pack(side="right", padx=(6, 0))
            ctk.CTkButton(top, text="Copier programme", fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=self._open_copy_modal).pack(side="right")

        self.curriculum_table = DataTable(
            self._tab_curr,
            columns=[
                TableColumn("subject_code", "Code", 85, "center", False),
                TableColumn("subject_name", "Matière", 190),
                TableColumn("subject_department", "Pôle", 130),
                TableColumn("teacher_label", "Enseignant", 180),
                TableColumn("coefficient", "Coef.", 70, "center", False),
                TableColumn("weekly_hours", "H/sem", 70, "center", False),
                TableColumn("opt_label", "Option", 75, "center", False),
            ],
            on_double_click=lambda r: self._open_edit_cs_modal(r) if self.can_write else None,
            height=13,
        )
        self.curriculum_table.pack(fill="both", expand=True, padx=12, pady=(0, 8))

        if self.can_write:
            bar = ctk.CTkFrame(self._tab_curr, fg_color="transparent")
            bar.pack(fill="x", padx=12, pady=(0, 8))
            ctk.CTkButton(bar, text="Modifier ligne", width=120, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=lambda: self._open_edit_cs_modal(self.curriculum_table.selected_row(), require=True)).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Retirer de la classe", width=140, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._remove_cs).pack(side="left")

    def _build_catalog_tab(self) -> None:
        top = ctk.CTkFrame(self._tab_cat, fg_color="transparent")
        top.pack(fill="x", padx=12, pady=(8, 8))
        entry = ctk.CTkEntry(top, textvariable=self.search_var, placeholder_text="Rechercher code, nom ou département...", width=280, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary"))
        entry.pack(side="left")
        entry.bind("<KeyRelease>", lambda _e: self._refresh_catalog())
        if self.can_write:
            ctk.CTkButton(top, text="+ Nouvelle matière", fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_subject_modal(None)).pack(side="right")

        self.catalog_table = DataTable(
            self._tab_cat,
            columns=[
                TableColumn("code", "Code", 90, "center", False),
                TableColumn("name", "Intitulé", 210),
                TableColumn("department", "Département", 140),
                TableColumn("default_coefficient", "Coef. défaut", 95, "center", False),
                TableColumn("assigned_classes_count", "Classes", 80, "center", False),
                TableColumn("active_str", "Statut", 80, "center", False),
            ],
            on_double_click=lambda r: self._open_subject_modal(r) if self.can_write else None,
            height=13,
        )
        self.catalog_table.pack(fill="both", expand=True, padx=12, pady=(0, 8))

        if self.can_write:
            bar = ctk.CTkFrame(self._tab_cat, fg_color="transparent")
            bar.pack(fill="x", padx=12, pady=(0, 8))
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=lambda: self._open_subject_modal(self.catalog_table.selected_row(), require=True)).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected_subject).pack(side="left")

    def refresh_all(self) -> None:
        active_y, _ = get_active_year_and_term()
        classes = list_classes(academic_year_id=active_y["id"]) if active_y else list_classes()
        self._class_map = {f"{c['name']} ({c['academic_year_name']})": c["id"] for c in classes}
        names = list(self._class_map.keys())
        self.class_menu.configure(values=names or ["Aucune classe"])
        if names and self.class_var.get() not in self._class_map:
            self.class_var.set(names[0])
        elif not names:
            self.class_var.set("Aucune classe")
        self._refresh_curriculum()
        self._refresh_catalog()

    def _refresh_catalog(self) -> None:
        items = list_subjects(search=self.search_var.get())
        for s in items:
            s["active_str"] = "Active" if s["is_active"] else "Archivée"
        self.catalog_table.set_rows(items)

    def _refresh_curriculum(self) -> None:
        cid = self._class_map.get(self.class_var.get())
        if not cid:
            self.summary_lbl.configure(text="")
            self.curriculum_table.set_rows([])
            return
        data = get_class_curriculum(cid)
        s = data["summary"]
        self.summary_lbl.configure(
            text=f"{s['subject_count']} matière(s) · Coef total: {s['total_coefficient']:g} · {s['total_weekly_hours']:g}h/sem"
        )
        rows = []
        for item in data["items"]:
            rows.append(
                {
                    **item,
                    "teacher_label": item.get("teacher_full_name") or "Non assigné",
                    "opt_label": "Option" if item["is_optional"] else "Oblig.",
                }
            )
        self.curriculum_table.set_rows(rows)

    def _open_subject_modal(self, existing: dict[str, Any] | None, require: bool = False) -> None:
        if require and not existing:
            self.toast.show("Sélectionnez une matière.", kind="warning")
            return
        modal = ModalWindow(self, "Modifier la matière" if existing else "Nouvelle matière", width=440, height=400)
        code_v = ctk.StringVar(value=existing["code"] if existing else "")
        name_v = ctk.StringVar(value=existing["name"] if existing else "")
        dept_v = ctk.StringVar(value=existing["department"] if existing else "Sciences")
        coef_v = ctk.StringVar(value=str(existing["default_coefficient"] if existing else 2.0))
        desc_v = ctk.StringVar(value=existing["description"] if existing else "")
        act_v = ctk.BooleanVar(value=bool(existing["is_active"]) if existing else True)

        for lbl, var in [("Code *", code_v), ("Nom *", name_v), ("Département", dept_v), ("Coefficient par défaut *", coef_v), ("Description", desc_v)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))
        if existing:
            ctk.CTkCheckBox(modal.body, text="Matière active", variable=act_v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w")

        def save() -> None:
            payload = {"code": code_v.get(), "name": name_v.get(), "department": dept_v.get(), "default_coefficient": float(coef_v.get() or 1.0), "description": desc_v.get(), "is_active": act_v.get()}
            fn = (lambda: update_subject(existing["id"], payload, self.actor)) if existing else (lambda: create_subject(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Matière enregistrée.")
            if ok:
                modal.destroy()
                self.refresh_all()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_selected_subject(self) -> None:
        row = self.catalog_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une matière.", kind="warning")
            return
        if execute_delete_with_force(self, self.toast, row["name"], lambda force: delete_subject(row["id"], force, self.actor)):
            self.refresh_all()

    def _open_assign_modal(self) -> None:
        cid = self._class_map.get(self.class_var.get())
        if not cid:
            self.toast.show("Sélectionnez d’abord une classe.", kind="warning")
            return
        subjects = list_subjects(active_only=True)
        if not subjects:
            self.toast.show("Aucune matière active au catalogue.", kind="warning")
            return
        teachers = list_teachers(active_only=True)

        modal = ModalWindow(self, "Affecter une matière à la classe", width=460, height=400)
        s_map = {f"{s['name']} ({s['code']})": s for s in subjects}
        t_map = {"Non assigné": None, **{f"{t['last_name']} {t['first_name']} ({t['specialty']})": t["id"] for t in teachers}}
        s_var = ctk.StringVar(value=list(s_map.keys())[0])
        t_var = ctk.StringVar(value="Non assigné")
        coef_v = ctk.StringVar(value=str(subjects[0]["default_coefficient"]))
        hrs_v = ctk.StringVar(value="3.0")
        opt_v = ctk.BooleanVar(value=False)

        ctk.CTkLabel(modal.body, text="Matière *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=s_var, values=list(s_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda k: coef_v.set(str(s_map[k]["default_coefficient"]))).pack(fill="x", pady=(0, 6))
        ctk.CTkLabel(modal.body, text="Enseignant", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=t_var, values=list(t_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))
        ctk.CTkLabel(modal.body, text="Coefficient *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=coef_v, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))
        ctk.CTkLabel(modal.body, text="Volume horaire hebdomadaire (h) *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=hrs_v, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))
        ctk.CTkCheckBox(modal.body, text="Matière optionnelle", variable=opt_v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w")

        def save() -> None:
            payload = {"subject_id": s_map[s_var.get()]["id"], "teacher_id": t_map[t_var.get()], "coefficient": float(coef_v.get() or 1.0), "weekly_hours": float(hrs_v.get() or 2.0), "is_optional": opt_v.get()}
            ok, _ = execute_with_feedback(modal, self.toast, lambda: assign_subject_to_class(cid, payload, self.actor), success_message="Matière ajoutée au programme.")
            if ok:
                modal.destroy()
                self._refresh_curriculum()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Affecter", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _open_edit_cs_modal(self, row: dict[str, Any] | None, require: bool = False) -> None:
        if require and not row:
            self.toast.show("Sélectionnez une ligne du programme.", kind="warning")
            return
        if not row:
            return
        teachers = list_teachers(active_only=True)
        t_map = {"Non assigné": None, **{f"{t['last_name']} {t['first_name']} ({t['specialty']})": t["id"] for t in teachers}}
        t_rev = {v: k for k, v in t_map.items() if v is not None}

        modal = ModalWindow(self, f"Modifier {row['subject_name']}", width=440, height=340)
        t_var = ctk.StringVar(value=t_rev.get(row.get("teacher_id"), "Non assigné"))
        coef_v = ctk.StringVar(value=str(row["coefficient"]))
        hrs_v = ctk.StringVar(value=str(row["weekly_hours"]))
        opt_v = ctk.BooleanVar(value=bool(row["is_optional"]))

        ctk.CTkLabel(modal.body, text="Enseignant", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=t_var, values=list(t_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))
        ctk.CTkLabel(modal.body, text="Coefficient *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=coef_v, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))
        ctk.CTkLabel(modal.body, text="Heures / semaine *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=hrs_v, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))
        ctk.CTkCheckBox(modal.body, text="Matière optionnelle", variable=opt_v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w")

        def save() -> None:
            payload = {"teacher_id": t_map[t_var.get()], "coefficient": float(coef_v.get() or 1.0), "weekly_hours": float(hrs_v.get() or 2.0), "is_optional": opt_v.get()}
            ok, _ = execute_with_feedback(modal, self.toast, lambda: update_class_subject(row["id"], payload, self.actor), success_message="Programme mis à jour.")
            if ok:
                modal.destroy()
                self._refresh_curriculum()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _remove_cs(self) -> None:
        row = self.curriculum_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une matière à retirer.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Retirer la matière", f"Retirer « {row['subject_name']} » du programme de cette classe ?", confirm_text="Retirer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: remove_class_subject(row["id"], self.actor), success_message="Matière retirée du programme.")
        if ok:
            self._refresh_curriculum()

    def _open_copy_modal(self) -> None:
        target_cid = self._class_map.get(self.class_var.get())
        others = {k: v for k, v in self._class_map.items() if v != target_cid}
        if not target_cid or not others:
            self.toast.show("Il faut au moins deux classes pour copier un programme.", kind="warning")
            return
        modal = ModalWindow(self, "Copier un programme depuis une classe", width=420, height=250, scrollable=False)
        src_var = ctk.StringVar(value=list(others.keys())[0])
        inc_t = ctk.BooleanVar(value=True)
        ctk.CTkLabel(modal.body, text="Classe source", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=src_var, values=list(others.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 10))
        ctk.CTkCheckBox(modal.body, text="Inclure les enseignants affectés", variable=inc_t, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w")

        def run() -> None:
            ok, res = execute_with_feedback(
                modal,
                self.toast,
                lambda: copy_curriculum_from_class(target_cid, others[src_var.get()], include_teachers=inc_t.get(), actor=self.actor),
            )
            if ok and res:
                self.toast.show(f"{res['copied_count']} matière(s) copiée(s).", kind="success")
                modal.destroy()
                self._refresh_curriculum()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Copier", width=110, fg_color=pair("accent"), text_color="#FFFFFF", command=run).pack(side="right", pady=12)
