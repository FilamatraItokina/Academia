"""Vue 1 : Tableau de bord, Vie scolaire (appel du jour) et Événements scolaires."""

from __future__ import annotations

from datetime import date
from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.services.attendance_service import (
    delete_attendance_record,
    get_class_attendance_analytics,
    get_class_roll_for_date,
    get_daily_attendance_summary,
    save_class_roll_bulk,
    update_attendance_record,
)
from academia.services.class_service import list_classes
from academia.services.event_service import (
    AUDIENCE_LABELS,
    CATEGORY_LABELS,
    create_event,
    delete_event,
    list_events,
    update_event,
)
from academia.services.search_service import get_dashboard_overview
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import (
    ConfirmDialog,
    KpiCard,
    ModalWindow,
    PageHeader,
    execute_with_feedback,
)

STATUS_LABELS = {
    "PRESENT": "Présent",
    "ABSENT": "Absent",
    "LATE": "Retard",
    "EXCUSED": "Excusé",
}


class DashboardView(ctk.CTkFrame):
    """Tableau de bord opérationnel : KPIs, appel journalier et agenda."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast

        self.date_var = ctk.StringVar(value=date.today().isoformat())
        self.class_filter_var = ctk.StringVar(value="Toutes les classes")
        self.status_filter_var = ctk.StringVar(value="ALL")
        self._class_map: dict[str, int] = {}
        self._events_cache: list[dict[str, Any]] = []

        self.scroll = ctk.CTkScrollableFrame(self, fg_color="transparent")
        self.scroll.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(
            self.scroll,
            "Tableau de bord & Vie scolaire",
            f"Bienvenue {self.actor.first_name} — pilotage quotidien de l’établissement.",
        )
        hdr.pack(fill="x", pady=(0, 16))

        if self.actor.has_permission("attendance:write"):
            ctk.CTkButton(
                hdr.actions,
                text="+ Faire l’appel",
                height=36,
                fg_color=pair("accent"),
                hover_color=pair("accent_hover"),
                text_color="#FFFFFF",
                font=font_body(12, "bold"),
                command=self._open_roll_call_modal,
            ).pack(side="left", padx=(0, 8))

        if self.actor.has_permission("announcements:write"):
            ctk.CTkButton(
                hdr.actions,
                text="+ Événement",
                height=36,
                fg_color=pair("bg_card"),
                border_width=1,
                border_color=pair("border_strong"),
                hover_color=pair("bg_hover"),
                text_color=pair("text_primary"),
                font=font_body(12, "bold"),
                command=lambda: self._open_event_modal(None),
            ).pack(side="left")

        # Ligne KPI
        kpi_row = ctk.CTkFrame(self.scroll, fg_color="transparent")
        kpi_row.pack(fill="x", pady=(0, 16))
        kpi_row.grid_columnconfigure((0, 1, 2, 3), weight=1)

        self.kpi_students = KpiCard(kpi_row, "Élèves actifs", "0", "Inscrits sur l’année", "accent")
        self.kpi_students.grid(row=0, column=0, sticky="ew", padx=(0, 8))

        self.kpi_attendance = KpiCard(kpi_row, "Taux d’assiduité", "100%", "Appel du jour", "success")
        self.kpi_attendance.grid(row=0, column=1, sticky="ew", padx=8)

        self.kpi_classes = KpiCard(kpi_row, "Classes actives", "0", "Année scolaire en cours", "warning")
        self.kpi_classes.grid(row=0, column=2, sticky="ew", padx=8)

        self.kpi_teachers = KpiCard(kpi_row, "Enseignants", "0", "Corps enseignant actif", "accent")
        self.kpi_teachers.grid(row=0, column=3, sticky="ew", padx=(8, 0))

        # Grille principale 2 colonnes
        main_grid = ctk.CTkFrame(self.scroll, fg_color="transparent")
        main_grid.pack(fill="both", expand=True)
        main_grid.grid_columnconfigure(0, weight=3)
        main_grid.grid_columnconfigure(1, weight=2)

        # Colonne gauche : Vie scolaire
        left_card = ctk.CTkFrame(
            main_grid,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        left_card.grid(row=0, column=0, sticky="nsew", padx=(0, 10))

        l_top = ctk.CTkFrame(left_card, fg_color="transparent")
        l_top.pack(fill="x", padx=16, pady=(14, 8))
        ctk.CTkLabel(
            l_top,
            text="Suivi des présences & absences",
            font=font_display(15, "bold"),
            text_color=pair("text_primary"),
        ).pack(side="left")

        filter_bar = ctk.CTkFrame(left_card, fg_color="transparent")
        filter_bar.pack(fill="x", padx=16, pady=(0, 8))
        ctk.CTkEntry(
            filter_bar,
            textvariable=self.date_var,
            width=116,
            height=32,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
        ).pack(side="left", padx=(0, 6))
        self.class_filter_menu = ctk.CTkOptionMenu(
            filter_bar,
            variable=self.class_filter_var,
            values=["Toutes les classes"],
            width=160,
            height=32,
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
            command=lambda _v: self._refresh_attendance(),
        )
        self.class_filter_menu.pack(side="left", padx=(0, 6))
        ctk.CTkOptionMenu(
            filter_bar,
            variable=self.status_filter_var,
            values=["ALL", "ABSENT", "LATE", "EXCUSED", "PRESENT"],
            width=116,
            height=32,
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
            command=lambda _v: self._refresh_attendance(),
        ).pack(side="left", padx=(0, 6))
        ctk.CTkButton(
            filter_bar,
            text="Actualiser",
            width=86,
            height=32,
            fg_color=pair("bg_card_alt"),
            hover_color=pair("bg_hover"),
            text_color=pair("text_primary"),
            command=self._refresh_attendance,
        ).pack(side="left")

        self.att_table = DataTable(
            left_card,
            columns=[
                TableColumn("attendance_date", "Date", 95, "center", False),
                TableColumn("class_name", "Classe", 105),
                TableColumn("student_full_name", "Élève", 170),
                TableColumn("status_label", "Statut", 90, "center", False),
                TableColumn("justified_label", "Justifié", 70, "center", False),
                TableColumn("reason", "Motif", 180),
            ],
            height=9,
            on_double_click=self._edit_attendance_row,
        )
        self.att_table.pack(fill="both", expand=True, padx=16, pady=(0, 8))

        if self.actor.has_permission("attendance:write"):
            att_actions = ctk.CTkFrame(left_card, fg_color="transparent")
            att_actions.pack(fill="x", padx=16, pady=(0, 12))
            ctk.CTkButton(
                att_actions,
                text="Justifier / Modifier la ligne",
                height=30,
                fg_color=pair("bg_card_alt"),
                hover_color=pair("bg_hover"),
                text_color=pair("text_primary"),
                command=lambda: self._edit_attendance_row(self.att_table.selected_row()),
            ).pack(side="left", padx=(0, 8))
            ctk.CTkButton(
                att_actions,
                text="Supprimer le pointage",
                height=30,
                fg_color=pair("danger_soft"),
                hover_color=pair("danger"),
                text_color=pair("danger"),
                command=self._delete_attendance_row,
            ).pack(side="left")

        ctk.CTkLabel(
            left_card,
            text="Assiduité par classe (7 derniers jours)",
            font=font_body(12, "bold"),
            text_color=pair("text_secondary"),
        ).pack(anchor="w", padx=16, pady=(4, 6))

        self.analytics_table = DataTable(
            left_card,
            columns=[
                TableColumn("class_name", "Classe", 120),
                TableColumn("enrolled_count", "Effectif", 70, "center", False),
                TableColumn("absent_count", "Absences", 80, "center", False),
                TableColumn("late_count", "Retards", 75, "center", False),
                TableColumn("rate_str", "Taux", 80, "center", False),
            ],
            height=6,
        )
        self.analytics_table.pack(fill="x", padx=16, pady=(0, 14))

        # Colonne droite : Événements
        right_card = ctk.CTkFrame(
            main_grid,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        right_card.grid(row=0, column=1, sticky="nsew")

        r_top = ctk.CTkFrame(right_card, fg_color="transparent")
        r_top.pack(fill="x", padx=16, pady=(14, 8))
        ctk.CTkLabel(
            r_top,
            text="Agenda & Événements à venir",
            font=font_display(15, "bold"),
            text_color=pair("text_primary"),
        ).pack(side="left")

        self.events_list_frame = ctk.CTkScrollableFrame(right_card, fg_color="transparent", height=430)
        self.events_list_frame.pack(fill="both", expand=True, padx=14, pady=(0, 14))

        self.refresh_all()

    def on_theme_changed(self) -> None:
        self.att_table.refresh_theme()
        self.analytics_table.refresh_theme()

    def refresh_all(self) -> None:
        overview = get_dashboard_overview()
        k = overview["kpis"]
        self.kpi_students.set_data(str(k["students_count"]), f"{k['enrolled_count']} inscrits actifs")
        self.kpi_classes.set_data(
            str(k["classes_count"]),
            overview["active_year"]["name"] if overview["active_year"] else "Aucune année active",
        )
        self.kpi_teachers.set_data(str(k["teachers_count"]), f"{k['subjects_count']} matières au catalogue")

        year_id = overview["active_year"]["id"] if overview["active_year"] else None
        classes = list_classes(academic_year_id=year_id) if year_id else []
        self._class_map = {c["name"]: c["id"] for c in classes}
        self.class_filter_menu.configure(values=["Toutes les classes", *[c["name"] for c in classes]])

        self._refresh_attendance()
        self._refresh_events()

    def _refresh_attendance(self) -> None:
        cid = self._class_map.get(self.class_filter_var.get())
        try:
            summary = get_daily_attendance_summary(
                self.date_var.get().strip(),
                class_id=cid,
                status_filter=self.status_filter_var.get(),
            )
        except Exception as exc:
            self.toast.show(str(exc), kind="error")
            return

        st = summary["stats"]
        self.kpi_attendance.set_data(
            f"{st['attendance_rate']:.1f}%",
            f"{st['absent_count']} abs. · {st['late_count']} ret. · {st['marked_count']} pointés",
        )

        rows = []
        for r in summary["records"]:
            rows.append(
                {
                    **r,
                    "status_label": STATUS_LABELS.get(r["status"], r["status"]),
                    "justified_label": "Oui" if r["is_justified"] else "Non",
                }
            )
        self.att_table.set_rows(rows)

        analytics = get_class_attendance_analytics(days=7)
        for item in analytics:
            item["rate_str"] = f"{item['attendance_rate']:.1f}%"
        self.analytics_table.set_rows(analytics)

    def _refresh_events(self) -> None:
        for w in self.events_list_frame.winfo_children():
            w.destroy()
        self._events_cache = list_events(actor=self.actor, include_past=False, limit=30)
        if not self._events_cache:
            ctk.CTkLabel(
                self.events_list_frame,
                text="Aucun événement à venir planifié.",
                font=font_body(12),
                text_color=pair("text_muted"),
            ).pack(pady=30)
            return

        can_write = self.actor.has_permission("announcements:write")
        for ev in self._events_cache:
            card = ctk.CTkFrame(
                self.events_list_frame,
                fg_color=pair("bg_card_alt"),
                border_color=pair("accent") if ev["is_urgent"] else pair("border"),
                border_width=1,
                corner_radius=8,
            )
            card.pack(fill="x", pady=5)
            body = ctk.CTkFrame(card, fg_color="transparent")
            body.pack(fill="x", padx=12, pady=10)

            meta = f"{ev['start_date']} {ev['start_time']} · {ev['category_label']} · {ev['audience_label']}"
            ctk.CTkLabel(
                body,
                text=meta,
                font=font_body(10, "bold"),
                text_color=pair("accent") if ev["is_urgent"] else pair("text_secondary"),
            ).pack(anchor="w")
            ctk.CTkLabel(
                body,
                text=ev["title"],
                font=font_body(13, "bold"),
                text_color=pair("text_primary"),
                wraplength=320,
                justify="left",
            ).pack(anchor="w", pady=(2, 2))
            if ev["location"] or ev["description"]:
                desc_txt = " — ".join(p for p in [ev["location"], ev["description"]] if p)
                ctk.CTkLabel(
                    body,
                    text=desc_txt,
                    font=font_body(11),
                    text_color=pair("text_secondary"),
                    wraplength=320,
                    justify="left",
                ).pack(anchor="w")

            if can_write:
                btns = ctk.CTkFrame(body, fg_color="transparent")
                btns.pack(anchor="e", pady=(6, 0))
                ctk.CTkButton(
                    btns,
                    text="Modifier",
                    width=74,
                    height=26,
                    fg_color=pair("bg_card"),
                    hover_color=pair("bg_hover"),
                    text_color=pair("text_primary"),
                    font=font_body(11),
                    command=lambda e=ev: self._open_event_modal(e),
                ).pack(side="left", padx=(0, 6))
                ctk.CTkButton(
                    btns,
                    text="Supprimer",
                    width=78,
                    height=26,
                    fg_color=pair("danger_soft"),
                    hover_color=pair("danger"),
                    text_color=pair("danger"),
                    font=font_body(11),
                    command=lambda e=ev: self._delete_event(e),
                ).pack(side="left")

    def _open_roll_call_modal(self) -> None:
        if not self._class_map:
            self.toast.show("Aucune classe active disponible pour faire l’appel.", kind="warning")
            return
        modal = ModalWindow(self, "Faire l’appel d’une classe", width=680, height=580, scrollable=False)
        class_names = list(self._class_map.keys())
        sel_cls_var = ctk.StringVar(value=class_names[0])
        sel_date_var = ctk.StringVar(value=self.date_var.get().strip() or date.today().isoformat())

        top = ctk.CTkFrame(modal.body, fg_color="transparent")
        top.pack(fill="x", pady=(0, 10))
        ctk.CTkOptionMenu(
            top,
            variable=sel_cls_var,
            values=class_names,
            width=200,
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
            command=lambda _v: load_entries(),
        ).pack(side="left", padx=(0, 8))
        ctk.CTkEntry(
            top,
            textvariable=sel_date_var,
            width=120,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
        ).pack(side="left", padx=(0, 8))

        roll_scroll = ctk.CTkScrollableFrame(modal.body, fg_color="transparent")
        roll_scroll.pack(fill="both", expand=True)

        row_controls: list[dict[str, Any]] = []

        def load_entries() -> None:
            for w in roll_scroll.winfo_children():
                w.destroy()
            row_controls.clear()
            cid = self._class_map[sel_cls_var.get()]
            ok, roll = execute_with_feedback(
                modal, self.toast, lambda: get_class_roll_for_date(cid, sel_date_var.get().strip())
            )
            if not ok or not roll:
                return
            for entry in roll["entries"]:
                line = ctk.CTkFrame(
                    roll_scroll,
                    fg_color=pair("bg_card_alt"),
                    border_color=pair("border"),
                    border_width=1,
                    corner_radius=6,
                )
                line.pack(fill="x", pady=3)
                ctk.CTkLabel(
                    line,
                    text=f"{entry['full_name']} ({entry['matricule']})",
                    font=font_body(12, "bold"),
                    text_color=pair("text_primary"),
                    width=230,
                    anchor="w",
                ).pack(side="left", padx=10, pady=7)
                st_var = ctk.StringVar(value=entry["status"])
                reason_var = ctk.StringVar(value=entry["reason"])
                ctk.CTkOptionMenu(
                    line,
                    variable=st_var,
                    values=["PRESENT", "ABSENT", "LATE", "EXCUSED"],
                    width=110,
                    height=28,
                    fg_color=pair("bg_input"),
                    button_color=pair("accent"),
                    text_color=pair("text_primary"),
                ).pack(side="left", padx=6)
                ctk.CTkEntry(
                    line,
                    textvariable=reason_var,
                    placeholder_text="Motif éventuel...",
                    height=28,
                    fg_color=pair("bg_input"),
                    border_color=pair("border_strong"),
                    text_color=pair("text_primary"),
                ).pack(side="left", fill="x", expand=True, padx=(4, 10))
                row_controls.append(
                    {
                        "student_id": entry["student_id"],
                        "status_var": st_var,
                        "reason_var": reason_var,
                    }
                )

        ctk.CTkButton(
            top,
            text="Charger",
            width=80,
            fg_color=pair("bg_card_alt"),
            hover_color=pair("bg_hover"),
            text_color=pair("text_primary"),
            command=load_entries,
        ).pack(side="left")

        def save_all() -> None:
            cid = self._class_map[sel_cls_var.get()]
            payload = [
                {
                    "student_id": item["student_id"],
                    "status": item["status_var"].get(),
                    "reason": item["reason_var"].get().strip(),
                    "is_justified": item["status_var"].get() == "EXCUSED",
                }
                for item in row_controls
            ]
            ok, _ = execute_with_feedback(
                modal,
                self.toast,
                lambda: save_class_roll_bulk(cid, sel_date_var.get().strip(), payload, self.actor),
                success_message="Feuille d’appel enregistrée.",
            )
            if ok:
                self.date_var.set(sel_date_var.get().strip())
                modal.destroy()
                self._refresh_attendance()

        ctk.CTkButton(
            modal.footer,
            text="Annuler",
            width=100,
            fg_color="transparent",
            border_width=1,
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
            command=modal.destroy,
        ).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(
            modal.footer,
            text="Enregistrer l’appel",
            width=160,
            fg_color=pair("accent"),
            hover_color=pair("accent_hover"),
            text_color="#FFFFFF",
            font=font_body(12, "bold"),
            command=save_all,
        ).pack(side="right", pady=12)

        load_entries()

    def _edit_attendance_row(self, row: dict[str, Any] | None) -> None:
        if not row:
            self.toast.show("Sélectionnez une ligne dans le tableau des présences.", kind="warning")
            return
        if not self.actor.has_permission("attendance:write"):
            return
        modal = ModalWindow(self, f"Modifier l’assiduité — {row['student_full_name']}", width=440, height=340)
        st_var = ctk.StringVar(value=row["status"])
        reason_var = ctk.StringVar(value=row.get("reason", ""))
        just_var = ctk.BooleanVar(value=bool(row.get("is_justified")))

        ctk.CTkLabel(modal.body, text="Statut", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(
            modal.body,
            variable=st_var,
            values=["PRESENT", "ABSENT", "LATE", "EXCUSED"],
            fg_color=pair("bg_input"),
            button_color=pair("accent"),
            text_color=pair("text_primary"),
        ).pack(fill="x", pady=(0, 10))

        ctk.CTkLabel(modal.body, text="Motif / Justificatif", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(
            modal.body,
            textvariable=reason_var,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
        ).pack(fill="x", pady=(0, 10))

        ctk.CTkCheckBox(
            modal.body,
            text="Absence ou retard justifié",
            variable=just_var,
            fg_color=pair("accent"),
            text_color=pair("text_primary"),
        ).pack(anchor="w", pady=6)

        def save() -> None:
            ok, _ = execute_with_feedback(
                modal,
                self.toast,
                lambda: update_attendance_record(
                    row["id"],
                    {"status": st_var.get(), "reason": reason_var.get(), "is_justified": just_var.get()},
                    self.actor,
                ),
                success_message="Pointage mis à jour.",
            )
            if ok:
                modal.destroy()
                self._refresh_attendance()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_attendance_row(self) -> None:
        row = self.att_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une ligne à supprimer.", kind="warning")
            return
        if not ConfirmDialog.ask(
            self,
            "Supprimer le pointage",
            f"Supprimer le relevé d’assiduité de {row['student_full_name']} du {row['attendance_date']} ?",
            confirm_text="Supprimer",
            danger=True,
        ):
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: delete_attendance_record(row["id"], self.actor),
            success_message="Pointage supprimé.",
        )
        if ok:
            self._refresh_attendance()

    def _open_event_modal(self, existing: dict[str, Any] | None) -> None:
        is_edit = existing is not None
        modal = ModalWindow(
            self,
            "Modifier l’événement" if is_edit else "Nouvel événement scolaire",
            width=520,
            height=520,
        )
        title_var = ctk.StringVar(value=existing["title"] if existing else "")
        cat_var = ctk.StringVar(value=existing["category"] if existing else "ACADEMIC")
        aud_var = ctk.StringVar(value=existing["target_audience"] if existing else "ALL")
        start_var = ctk.StringVar(value=existing["start_date"] if existing else date.today().isoformat())
        end_var = ctk.StringVar(value=(existing["end_date"] or "") if existing else "")
        time_var = ctk.StringVar(value=existing["start_time"] if existing else "09:00")
        loc_var = ctk.StringVar(value=existing["location"] if existing else "")
        desc_var = ctk.StringVar(value=existing["description"] if existing else "")

        for lbl, var in [
            ("Titre *", title_var),
            ("Date de début (AAAA-MM-JJ) *", start_var),
            ("Date de fin (optionnel)", end_var),
            ("Heure (HH:MM)", time_var),
            ("Lieu", loc_var),
            ("Description", desc_var),
        ]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Catégorie", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=cat_var, values=list(CATEGORY_LABELS.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Public cible", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=aud_var, values=list(AUDIENCE_LABELS.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        def save() -> None:
            payload = {
                "title": title_var.get(),
                "category": cat_var.get(),
                "target_audience": aud_var.get(),
                "start_date": start_var.get(),
                "end_date": end_var.get(),
                "start_time": time_var.get(),
                "location": loc_var.get(),
                "description": desc_var.get(),
            }
            fn = (
                (lambda: update_event(existing["id"], payload, self.actor))
                if existing
                else (lambda: create_event(payload, self.actor))
            )
            ok, _ = execute_with_feedback(
                modal,
                self.toast,
                fn,
                success_message="Événement enregistré.",
            )
            if ok:
                modal.destroy()
                self._refresh_events()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=save).pack(side="right", pady=12)

    def _delete_event(self, ev: dict[str, Any]) -> None:
        if not ConfirmDialog.ask(
            self,
            "Supprimer l’événement",
            f"Supprimer « {ev['title']} » du calendrier ?",
            confirm_text="Supprimer",
            danger=True,
        ):
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: delete_event(ev["id"], self.actor),
            success_message="Événement supprimé.",
        )
        if ok:
            self._refresh_events()
