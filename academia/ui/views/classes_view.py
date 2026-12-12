"""Vue 3 : Gestion des classes, niveaux, séries et salles."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, pair
from academia.services.academic_year_service import list_academic_years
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
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import (
    ConfirmDialog,
    ModalWindow,
    PageHeader,
    execute_delete_with_force,
    execute_with_feedback,
)


class ClassesView(ctk.CTkFrame):
    """Gestion structurée des classes, niveaux, séries et salles de l’établissement."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_manage = self.actor.has_permission("classes:manage")

        self._years: list[dict[str, Any]] = []
        self._year_map: dict[str, int] = {}
        self.year_var = ctk.StringVar(value="")
        self.search_var = ctk.StringVar()

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(
            outer,
            "Classes, Niveaux & Salles",
            "Organisez vos classes par année scolaire, les niveaux, séries et salles physiques.",
        )
        hdr.pack(fill="x", pady=(0, 12))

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

        self._tab_classes = self.tabs.add("Classes")
        self._tab_levels = self.tabs.add("Niveaux")
        self._tab_series = self.tabs.add("Séries")
        self._tab_rooms = self.tabs.add("Salles")

        self._build_classes_tab()
        self._build_levels_tab()
        self._build_series_tab()
        self._build_rooms_tab()
        self.refresh_all()

    def on_theme_changed(self) -> None:
        self.classes_table.refresh_theme()
        self.levels_table.refresh_theme()
        self.series_table.refresh_theme()
        self.rooms_table.refresh_theme()

    # ---------- Onglet Classes ----------
    def _build_classes_tab(self) -> None:
        top = ctk.CTkFrame(self._tab_classes, fg_color="transparent")
        top.pack(fill="x", padx=12, pady=(8, 8))

        self.year_menu = ctk.CTkOptionMenu(
            top,
            variable=self.year_var,
            values=[""],
            width=160,
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
            command=lambda _v: self._refresh_classes(),
        )
        self.year_menu.pack(side="left", padx=(0, 8))
        e_search = ctk.CTkEntry(
            top,
            textvariable=self.search_var,
            placeholder_text="Filtrer par classe ou niveau...",
            width=220,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
        )
        e_search.pack(side="left", padx=(0, 8))
        e_search.bind("<KeyRelease>", lambda _e: self._refresh_classes())

        if self.can_manage:
            ctk.CTkButton(
                top,
                text="+ Nouvelle classe",
                fg_color=pair("accent"),
                text_color="#FFFFFF",
                font=font_body(12, "bold"),
                command=lambda: self._open_class_modal(None),
            ).pack(side="right")

        self.classes_table = DataTable(
            self._tab_classes,
            columns=[
                TableColumn("name", "Classe", 130),
                TableColumn("level_name", "Niveau", 120),
                TableColumn("series_name", "Série", 110),
                TableColumn("classroom_name", "Salle", 130),
                TableColumn("occupancy", "Effectif / Cap.", 110, "center", False),
                TableColumn("academic_year_name", "Année", 100, "center", False),
            ],
            on_double_click=lambda r: self._open_class_modal(r) if self.can_manage else None,
            height=13,
        )
        self.classes_table.pack(fill="both", expand=True, padx=12, pady=(0, 8))

        if self.can_manage:
            bar = ctk.CTkFrame(self._tab_classes, fg_color="transparent")
            bar.pack(fill="x", padx=12, pady=(0, 8))
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card_alt"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=lambda: self._open_class_modal(self.classes_table.selected_row(), require=True)).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected_class).pack(side="left")

    # ---------- Onglet Niveaux ----------
    def _build_levels_tab(self) -> None:
        top = ctk.CTkFrame(self._tab_levels, fg_color="transparent")
        top.pack(fill="x", padx=12, pady=(8, 8))
        if self.can_manage:
            ctk.CTkButton(top, text="Initialiser les niveaux par défaut", fg_color=pair("bg_card_alt"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=self._seed_levels).pack(side="left")
            ctk.CTkButton(top, text="+ Nouveau niveau", fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_level_modal(None)).pack(side="right")

        self.levels_table = DataTable(
            self._tab_levels,
            columns=[
                TableColumn("order_index", "Ordre", 70, "center", False),
                TableColumn("code", "Code", 90, "center", False),
                TableColumn("name", "Libellé", 180),
                TableColumn("cycle", "Cycle", 110, "center", False),
                TableColumn("classes_count", "Classes", 80, "center", False),
            ],
            height=12,
        )
        self.levels_table.pack(fill="both", expand=True, padx=12, pady=(0, 8))
        if self.can_manage:
            bar = ctk.CTkFrame(self._tab_levels, fg_color="transparent")
            bar.pack(fill="x", padx=12, pady=(0, 8))
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card_alt"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=lambda: self._open_level_modal(self.levels_table.selected_row(), require=True)).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected_level).pack(side="left")

    # ---------- Onglet Séries ----------
    def _build_series_tab(self) -> None:
        top = ctk.CTkFrame(self._tab_series, fg_color="transparent")
        top.pack(fill="x", padx=12, pady=(8, 8))
        if self.can_manage:
            ctk.CTkButton(top, text="Initialiser les séries par défaut", fg_color=pair("bg_card_alt"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=self._seed_series).pack(side="left")
            ctk.CTkButton(top, text="+ Nouvelle série", fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_series_modal(None)).pack(side="right")

        self.series_table = DataTable(
            self._tab_series,
            columns=[
                TableColumn("code", "Code", 100, "center", False),
                TableColumn("name", "Nom", 200),
                TableColumn("description", "Description", 320),
            ],
            height=12,
        )
        self.series_table.pack(fill="both", expand=True, padx=12, pady=(0, 8))
        if self.can_manage:
            bar = ctk.CTkFrame(self._tab_series, fg_color="transparent")
            bar.pack(fill="x", padx=12, pady=(0, 8))
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card_alt"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=lambda: self._open_series_modal(self.series_table.selected_row(), require=True)).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected_series).pack(side="left")

    # ---------- Onglet Salles ----------
    def _build_rooms_tab(self) -> None:
        top = ctk.CTkFrame(self._tab_rooms, fg_color="transparent")
        top.pack(fill="x", padx=12, pady=(8, 8))
        if self.can_manage:
            ctk.CTkButton(top, text="+ Nouvelle salle", fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_room_modal(None)).pack(side="right")

        self.rooms_table = DataTable(
            self._tab_rooms,
            columns=[
                TableColumn("code", "Code", 100, "center", False),
                TableColumn("name", "Salle", 180),
                TableColumn("building", "Bâtiment", 150),
                TableColumn("room_type", "Type", 100, "center", False),
                TableColumn("capacity", "Capacité", 80, "center", False),
                TableColumn("active_str", "Statut", 80, "center", False),
            ],
            height=12,
        )
        self.rooms_table.pack(fill="both", expand=True, padx=12, pady=(0, 8))
        if self.can_manage:
            bar = ctk.CTkFrame(self._tab_rooms, fg_color="transparent")
            bar.pack(fill="x", padx=12, pady=(0, 8))
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card_alt"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=lambda: self._open_room_modal(self.rooms_table.selected_row(), require=True)).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_selected_room).pack(side="left")

    def refresh_all(self) -> None:
        self._years = list_academic_years()
        self._year_map = {y["name"]: y["id"] for y in self._years}
        names = [y["name"] for y in self._years]
        if names:
            self.year_menu.configure(values=names)
            if self.year_var.get() not in self._year_map:
                active = next((y["name"] for y in self._years if y["status"] == "ACTIVE"), names[0])
                self.year_var.set(active)
        self._refresh_classes()
        self.levels_table.set_rows(list_levels())
        self.series_table.set_rows(list_series())
        rooms = list_classrooms()
        for r in rooms:
            r["active_str"] = "Active" if r["is_active"] else "Inactive"
        self.rooms_table.set_rows(rooms)

    def _refresh_classes(self) -> None:
        yid = self._year_map.get(self.year_var.get())
        rows = list_classes(academic_year_id=yid, search=self.search_var.get()) if yid else []
        for r in rows:
            r["occupancy"] = f"{r['enrolled_count']} / {r['capacity']}"
            r["series_name"] = r.get("series_name") or "—"
            r["classroom_name"] = r.get("classroom_name") or "—"
        self.classes_table.set_rows(rows)

    def _open_class_modal(self, existing: dict[str, Any] | None, require: bool = False) -> None:
        if require and not existing:
            self.toast.show("Sélectionnez une classe.", kind="warning")
            return
        levels = list_levels()
        if not levels:
            self.toast.show("Créez ou initialisez d’abord au moins un niveau.", kind="warning")
            return
        series_list = list_series()
        rooms = [r for r in list_classrooms() if r["is_active"]]
        yid = self._year_map.get(self.year_var.get())
        if not yid:
            self.toast.show("Créez d’abord une année scolaire.", kind="warning")
            return

        modal = ModalWindow(self, "Modifier la classe" if existing else "Nouvelle classe", width=480, height=450)
        name_var = ctk.StringVar(value=existing["name"] if existing else "")
        cap_var = ctk.StringVar(value=str(existing["capacity"] if existing else 35))

        lvl_map = {f"{l['name']} ({l['code']})": l["id"] for l in levels}
        lvl_rev = {v: k for k, v in lvl_map.items()}
        lvl_var = ctk.StringVar(value=lvl_rev.get(existing["level_id"], list(lvl_map.keys())[0]) if existing else list(lvl_map.keys())[0])

        ser_map = {"Aucune": None, **{s["name"]: s["id"] for s in series_list}}
        ser_rev = {v: k for k, v in ser_map.items() if v is not None}
        ser_var = ctk.StringVar(value=ser_rev.get(existing.get("series_id"), "Aucune") if existing else "Aucune")

        rm_map = {"Aucune": None, **{f"{r['name']} ({r['capacity']} pl.)": r["id"] for r in rooms}}
        rm_rev = {v: k for k, v in rm_map.items() if v is not None}
        rm_var = ctk.StringVar(value=rm_rev.get(existing.get("classroom_id"), "Aucune") if existing else "Aucune")

        ctk.CTkLabel(modal.body, text="Nom de la classe *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=name_var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Niveau *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=lvl_var, values=list(lvl_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Série", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=ser_var, values=list(ser_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Salle attribuée", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=rm_var, values=list(rm_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Capacité maximale *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=cap_var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        def save() -> None:
            payload = {
                "name": name_var.get(),
                "academic_year_id": existing["academic_year_id"] if existing else yid,
                "level_id": lvl_map[lvl_var.get()],
                "series_id": ser_map[ser_var.get()],
                "classroom_id": rm_map[rm_var.get()],
                "capacity": int(cap_var.get() or 35),
            }
            fn = (lambda: update_class(existing["id"], payload, self.actor)) if existing else (lambda: create_class(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Classe enregistrée.")
            if ok:
                modal.destroy()
                self._refresh_classes()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_selected_class(self) -> None:
        row = self.classes_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une classe.", kind="warning")
            return
        if execute_delete_with_force(self, self.toast, row["name"], lambda force: delete_class(row["id"], force, self.actor)):
            self._refresh_classes()

    def _seed_levels(self) -> None:
        ok, _ = execute_with_feedback(self, self.toast, lambda: initialize_default_levels(self.actor), success_message="Niveaux par défaut initialisés.")
        if ok:
            self.refresh_all()

    def _open_level_modal(self, existing: dict[str, Any] | None, require: bool = False) -> None:
        if require and not existing:
            self.toast.show("Sélectionnez un niveau.", kind="warning")
            return
        modal = ModalWindow(self, "Modifier le niveau" if existing else "Nouveau niveau", width=420, height=360)
        code_v = ctk.StringVar(value=existing["code"] if existing else "")
        name_v = ctk.StringVar(value=existing["name"] if existing else "")
        cycle_v = ctk.StringVar(value=existing["cycle"] if existing else "COLLEGE")
        ord_v = ctk.StringVar(value=str(existing["order_index"] if existing else 1))

        for lbl, var in [("Code *", code_v), ("Libellé *", name_v), ("Ordre *", ord_v)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))
        ctk.CTkLabel(modal.body, text="Cycle", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=cycle_v, values=["PRIMAIRE", "COLLEGE", "LYCEE"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x")

        def save() -> None:
            payload = {"code": code_v.get(), "name": name_v.get(), "cycle": cycle_v.get(), "order_index": int(ord_v.get() or 1)}
            fn = (lambda: update_level(existing["id"], payload, self.actor)) if existing else (lambda: create_level(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Niveau enregistré.")
            if ok:
                modal.destroy()
                self.refresh_all()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_selected_level(self) -> None:
        row = self.levels_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez un niveau.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Supprimer le niveau", f"Supprimer « {row['name']} » ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_level(row["id"], self.actor), success_message="Niveau supprimé.")
        if ok:
            self.refresh_all()

    def _seed_series(self) -> None:
        ok, _ = execute_with_feedback(self, self.toast, lambda: initialize_default_series(self.actor), success_message="Séries initialisées.")
        if ok:
            self.refresh_all()

    def _open_series_modal(self, existing: dict[str, Any] | None, require: bool = False) -> None:
        if require and not existing:
            self.toast.show("Sélectionnez une série.", kind="warning")
            return
        modal = ModalWindow(self, "Modifier la série" if existing else "Nouvelle série", width=420, height=320)
        code_v = ctk.StringVar(value=existing["code"] if existing else "")
        name_v = ctk.StringVar(value=existing["name"] if existing else "")
        desc_v = ctk.StringVar(value=existing["description"] if existing else "")
        for lbl, var in [("Code *", code_v), ("Nom *", name_v), ("Description", desc_v)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        def save() -> None:
            payload = {"code": code_v.get(), "name": name_v.get(), "description": desc_v.get()}
            fn = (lambda: update_series(existing["id"], payload, self.actor)) if existing else (lambda: create_series(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Série enregistrée.")
            if ok:
                modal.destroy()
                self.refresh_all()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_selected_series(self) -> None:
        row = self.series_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une série.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Supprimer la série", f"Supprimer « {row['name']} » ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_series(row["id"], self.actor), success_message="Série supprimée.")
        if ok:
            self.refresh_all()

    def _open_room_modal(self, existing: dict[str, Any] | None, require: bool = False) -> None:
        if require and not existing:
            self.toast.show("Sélectionnez une salle.", kind="warning")
            return
        modal = ModalWindow(self, "Modifier la salle" if existing else "Nouvelle salle", width=440, height=440)
        code_v = ctk.StringVar(value=existing["code"] if existing else "")
        name_v = ctk.StringVar(value=existing["name"] if existing else "")
        bld_v = ctk.StringVar(value=existing["building"] if existing else "Bâtiment principal")
        cap_v = ctk.StringVar(value=str(existing["capacity"] if existing else 35))
        type_v = ctk.StringVar(value=existing["room_type"] if existing else "CLASSROOM")
        act_v = ctk.BooleanVar(value=bool(existing["is_active"]) if existing else True)

        for lbl, var in [("Code *", code_v), ("Nom *", name_v), ("Bâtiment", bld_v), ("Capacité *", cap_v)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))
        ctk.CTkLabel(modal.body, text="Type", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=type_v, values=["CLASSROOM", "LAB", "COMPUTER", "SPORTS", "AMPHI"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))
        ctk.CTkCheckBox(modal.body, text="Salle active", variable=act_v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w")

        def save() -> None:
            payload = {"code": code_v.get(), "name": name_v.get(), "building": bld_v.get(), "capacity": int(cap_v.get() or 35), "room_type": type_v.get(), "is_active": act_v.get()}
            fn = (lambda: update_classroom(existing["id"], payload, self.actor)) if existing else (lambda: create_classroom(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Salle enregistrée.")
            if ok:
                modal.destroy()
                self.refresh_all()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_selected_room(self) -> None:
        row = self.rooms_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une salle.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Supprimer la salle", f"Supprimer « {row['name']} » ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_classroom(row["id"], self.actor), success_message="Salle supprimée.")
        if ok:
            self.refresh_all()
