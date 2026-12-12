"""Vue 8 : Emplois du temps visuels (Lundi-Samedi) avec détection des conflits."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, font_mono, pair
from academia.services.academic_year_service import get_active_year_and_term
from academia.services.class_service import list_classes, list_classrooms
from academia.services.teacher_service import list_teachers
from academia.services.timetable_service import (
    SLOT_TYPES,
    WEEKDAYS,
    clear_class_timetable,
    copy_class_timetable,
    create_timetable_slot,
    delete_timetable_slot,
    get_class_timetable,
    get_classroom_timetable,
    get_my_timetable,
    get_teacher_timetable,
    update_timetable_slot,
)
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import ConfirmDialog, ModalWindow, PageHeader, execute_with_feedback


class TimetableView(ctk.CTkFrame):
    """Emploi du temps multi-vues : Classe, Enseignant, Salle et Mon emploi du temps."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_manage = self.actor.has_permission("timetables:manage")

        self.mode_var = ctk.StringVar(value="Par classe")
        self.target_var = ctk.StringVar(value="")
        self.view_style_var = ctk.StringVar(value="Grille")

        self._target_map: dict[str, int] = {}
        self._curriculum: list[dict[str, Any]] = []
        self._slots: list[dict[str, Any]] = []
        self._class_map: dict[str, int] = {}

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Emplois du temps", "Planification hebdomadaire avec détection automatique des conflits (classe, prof, salle).")
        hdr.pack(fill="x", pady=(0, 12))

        if self.can_manage:
            ctk.CTkButton(hdr.actions, text="Copier depuis une classe", height=34, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=self._open_copy_modal).pack(side="left", padx=(0, 8))
            ctk.CTkButton(hdr.actions, text="Vider la classe", height=34, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._clear_class).pack(side="left", padx=(0, 8))
            ctk.CTkButton(hdr.actions, text="+ Nouveau créneau", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_slot_modal(None)).pack(side="left")

        toolbar = ctk.CTkFrame(outer, fg_color="transparent")
        toolbar.pack(fill="x", pady=(0, 10))

        modes = ["Par classe", "Par enseignant", "Par salle", "Mon emploi du temps"]
        ctk.CTkOptionMenu(toolbar, variable=self.mode_var, values=modes, width=175, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self._on_mode_changed()).pack(side="left", padx=(0, 8))

        self.target_menu = ctk.CTkOptionMenu(toolbar, variable=self.target_var, values=[""], width=230, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh_timetable())
        self.target_menu.pack(side="left", padx=(0, 8))

        ctk.CTkSegmentedButton(toolbar, variable=self.view_style_var, values=["Grille", "Liste"], selected_color=pair("accent"), command=lambda _v: self._render_slots()).pack(side="right")

        self.alloc_lbl = ctk.CTkLabel(outer, text="", font=font_body(11, "bold"), text_color=pair("text_secondary"), anchor="w")
        self.alloc_lbl.pack(fill="x", pady=(0, 8))

        self.stage = ctk.CTkFrame(outer, fg_color="transparent")
        self.stage.pack(fill="both", expand=True)

        self.grid_scroll = ctk.CTkScrollableFrame(self.stage, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        self.list_table = DataTable(
            self.stage,
            columns=[
                TableColumn("day_label", "Jour", 95, "center", False),
                TableColumn("time_span", "Horaire", 110, "center", False),
                TableColumn("subject_name", "Matière", 170),
                TableColumn("class_name", "Classe", 110),
                TableColumn("teacher_label", "Enseignant", 150),
                TableColumn("room_label", "Salle", 130),
                TableColumn("slot_type_label", "Type", 100, "center", False),
            ],
            on_double_click=lambda r: self._open_slot_modal(r) if self.can_manage else None,
            height=15,
        )

        self._on_mode_changed()

    def on_theme_changed(self) -> None:
        self.list_table.refresh_theme()

    def _on_mode_changed(self) -> None:
        mode = self.mode_var.get()
        active_y, _ = get_active_year_and_term()
        classes = list_classes(academic_year_id=active_y["id"]) if active_y else list_classes()
        self._class_map = {c["name"]: c["id"] for c in classes}

        if mode == "Par classe":
            self._target_map = dict(self._class_map)
        elif mode == "Par enseignant":
            self._target_map = {f"{t['last_name']} {t['first_name']}": t["id"] for t in list_teachers(active_only=True)}
        elif mode == "Par salle":
            self._target_map = {f"{r['name']} ({r['code']})": r["id"] for r in list_classrooms() if r["is_active"]}
        else:
            self._target_map = {}

        if mode == "Mon emploi du temps":
            self.target_menu.configure(values=["Personnel"], state="disabled")
            self.target_var.set("Personnel")
        else:
            vals = list(self._target_map.keys()) or ["Aucun élément"]
            self.target_menu.configure(values=vals, state="normal")
            self.target_var.set(vals[0])

        self.refresh_timetable()

    def refresh_timetable(self) -> None:
        mode = self.mode_var.get()
        self._curriculum = []
        self._slots = []
        alloc_text = ""

        if mode == "Mon emploi du temps":
            data = get_my_timetable(self.actor)
            self._slots = data.get("slots", [])
            alloc_text = data.get("label", "")
        else:
            tid = self._target_map.get(self.target_var.get())
            if tid:
                if mode == "Par classe":
                    data = get_class_timetable(tid)
                    self._slots = data["slots"]
                    self._curriculum = data["curriculum"]
                    alloc_parts = [
                        f"{a['subject_code']}: {a['scheduled_hours']:g}/{a['target_hours']:g}h"
                        for a in data["allocations"]
                    ]
                    alloc_text = "Volume planifié : " + ("  ·  ".join(alloc_parts) if alloc_parts else "Aucune matière au programme")
                elif mode == "Par enseignant":
                    data = get_teacher_timetable(tid)
                    self._slots = data["slots"]
                    alloc_text = f"Charge hebdomadaire planifiée : {data['total_weekly_hours']:g} heure(s)"
                elif mode == "Par salle":
                    data = get_classroom_timetable(tid)
                    self._slots = data["slots"]
                    alloc_text = f"Occupation hebdomadaire : {len(self._slots)} séance(s)"

        self.alloc_lbl.configure(text=alloc_text)
        self._render_slots()

    def _render_slots(self) -> None:
        self.grid_scroll.pack_forget()
        self.list_table.pack_forget()

        for s in self._slots:
            s["time_span"] = f"{s['start_time']}–{s['end_time']}"
            s["teacher_label"] = s.get("teacher_full_name") or "Non assigné"
            s["room_label"] = s.get("classroom_name") or "—"

        if self.view_style_var.get() == "Liste":
            self.list_table.pack(fill="both", expand=True)
            self.list_table.set_rows(self._slots)
            return

        self.grid_scroll.pack(fill="both", expand=True)
        for w in self.grid_scroll.winfo_children():
            w.destroy()

        cols = ctk.CTkFrame(self.grid_scroll, fg_color="transparent")
        cols.pack(fill="both", expand=True, padx=8, pady=8)
        for col_i in range(len(WEEKDAYS)):
            cols.grid_columnconfigure(col_i, weight=1, uniform="day")

        by_day: dict[int, list[dict[str, Any]]] = {d: [] for d, _ in WEEKDAYS}
        for sl in self._slots:
            by_day.setdefault(sl["day_of_week"], []).append(sl)

        for col_i, (day_num, day_name) in enumerate(WEEKDAYS):
            day_col = ctk.CTkFrame(cols, fg_color=pair("bg_card_alt"), corner_radius=8)
            day_col.grid(row=0, column=col_i, sticky="nsew", padx=4, pady=4)
            ctk.CTkLabel(day_col, text=day_name.upper(), font=font_body(11, "bold"), text_color=pair("accent_text")).pack(pady=(8, 6))

            day_slots = by_day.get(day_num, [])
            if not day_slots:
                ctk.CTkLabel(day_col, text="Libre", font=font_body(11), text_color=pair("text_muted")).pack(pady=18)
            for sl in day_slots:
                card = ctk.CTkFrame(day_col, fg_color=pair("bg_card"), border_color=pair("border_strong"), border_width=1, corner_radius=7)
                card.pack(fill="x", padx=6, pady=4)
                ctk.CTkLabel(card, text=sl["time_span"], font=font_mono(11, "bold"), text_color=pair("accent")).pack(anchor="w", padx=8, pady=(6, 0))
                ctk.CTkLabel(card, text=sl["subject_name"], font=font_body(12, "bold"), text_color=pair("text_primary"), wraplength=150, justify="left").pack(anchor="w", padx=8)
                ctk.CTkLabel(card, text=f"{sl['class_name']} · {sl['room_label']}", font=font_body(10), text_color=pair("text_secondary"), wraplength=150, justify="left").pack(anchor="w", padx=8)
                ctk.CTkLabel(card, text=sl["teacher_label"], font=font_body(10), text_color=pair("text_muted"), wraplength=150, justify="left").pack(anchor="w", padx=8, pady=(0, 6))
                if self.can_manage:
                    btns = ctk.CTkFrame(card, fg_color="transparent")
                    btns.pack(fill="x", padx=6, pady=(0, 6))
                    ctk.CTkButton(btns, text="Éditer", width=54, height=22, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), font=font_body(10), command=lambda s=sl: self._open_slot_modal(s)).pack(side="left")
                    ctk.CTkButton(btns, text="Suppr.", width=54, height=22, fg_color=pair("danger_soft"), text_color=pair("danger"), font=font_body(10), command=lambda s=sl: self._delete_slot(s)).pack(side="right")

    def _open_slot_modal(self, existing: dict[str, Any] | None) -> None:
        if not self.can_manage:
            return
        if existing is None and (self.mode_var.get() != "Par classe" or not self._curriculum):
            self.toast.show("Sélectionnez « Par classe » avec au moins une matière au programme pour planifier un créneau.", kind="warning")
            return

        if existing is not None:
            data = get_class_timetable(existing["class_id"])
            curriculum = data["curriculum"]
        else:
            curriculum = self._curriculum

        rooms = [r for r in list_classrooms() if r["is_active"]]
        cs_map = {f"{c['subject_name']} ({c.get('teacher_full_name') or 'Sans prof'})": c["id"] for c in curriculum}
        cs_rev = {v: k for k, v in cs_map.items()}
        day_map = {name: num for num, name in WEEKDAYS}
        day_rev = dict(WEEKDAYS)
        rm_map = {"Aucune": None, **{f"{r['name']} ({r['code']})": r["id"] for r in rooms}}
        rm_rev = {v: k for k, v in rm_map.items() if v is not None}

        modal = ModalWindow(self, "Modifier le créneau" if existing else "Planifier un créneau", width=460, height=480)
        cs_v = ctk.StringVar(value=cs_rev.get(existing["class_subject_id"], list(cs_map.keys())[0]) if existing else list(cs_map.keys())[0])
        day_v = ctk.StringVar(value=day_rev.get(existing["day_of_week"], "Lundi") if existing else "Lundi")
        start_v = ctk.StringVar(value=existing["start_time"] if existing else "08:00")
        end_v = ctk.StringVar(value=existing["end_time"] if existing else "10:00")
        rm_v = ctk.StringVar(value=rm_rev.get(existing.get("classroom_id"), "Aucune") if existing else "Aucune")
        type_v = ctk.StringVar(value=existing["slot_type"] if existing else "COURSE")
        notes_v = ctk.StringVar(value=existing.get("notes", "") if existing else "")

        ctk.CTkLabel(modal.body, text="Matière & Enseignant *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=cs_v, values=list(cs_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Jour *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=day_v, values=list(day_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        for lbl, var in [("Heure début (HH:MM) *", start_v), ("Heure fin (HH:MM) *", end_v)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Salle", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=rm_v, values=list(rm_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Type de séance", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=type_v, values=list(SLOT_TYPES.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Notes", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=notes_v, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x")

        def save() -> None:
            payload = {
                "class_subject_id": cs_map[cs_v.get()],
                "classroom_id": rm_map[rm_v.get()],
                "day_of_week": day_map[day_v.get()],
                "start_time": start_v.get(),
                "end_time": end_v.get(),
                "slot_type": type_v.get(),
                "notes": notes_v.get(),
            }
            fn = (lambda: update_timetable_slot(existing["id"], payload, self.actor)) if existing else (lambda: create_timetable_slot(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Créneau enregistré.")
            if ok:
                modal.destroy()
                self.refresh_timetable()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_slot(self, sl: dict[str, Any]) -> None:
        if not ConfirmDialog.ask(self, "Supprimer le créneau", f"Supprimer {sl['subject_name']} ({sl['day_label']} {sl['time_span']}) ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_timetable_slot(sl["id"], self.actor), success_message="Créneau supprimé.")
        if ok:
            self.refresh_timetable()

    def _clear_class(self) -> None:
        if self.mode_var.get() != "Par classe":
            self.toast.show("Passez en mode « Par classe » pour vider un emploi du temps.", kind="warning")
            return
        cid = self._target_map.get(self.target_var.get())
        if not cid:
            return
        if not ConfirmDialog.ask(self, "Vider l’emploi du temps", f"Supprimer tous les créneaux de {self.target_var.get()} ?", confirm_text="Tout vider", danger=True):
            return
        ok, cnt = execute_with_feedback(self, self.toast, lambda: clear_class_timetable(cid, self.actor))
        if ok:
            self.toast.show(f"{cnt} créneau(x) supprimé(s).", kind="success")
            self.refresh_timetable()

    def _open_copy_modal(self) -> None:
        if self.mode_var.get() != "Par classe":
            self.toast.show("Sélectionnez une classe cible en mode « Par classe ».", kind="warning")
            return
        target_cid = self._target_map.get(self.target_var.get())
        others = {k: v for k, v in self._class_map.items() if v != target_cid}
        if not target_cid or not others:
            self.toast.show("Aucune autre classe disponible pour copier.", kind="warning")
            return
        modal = ModalWindow(self, f"Copier vers {self.target_var.get()}", width=400, height=220, scrollable=False)
        src_v = ctk.StringVar(value=list(others.keys())[0])
        ctk.CTkLabel(modal.body, text="Classe source", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=src_v, values=list(others.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x")

        def run() -> None:
            ok, res = execute_with_feedback(modal, self.toast, lambda: copy_class_timetable(target_cid, others[src_v.get()], self.actor))
            if ok and res:
                self.toast.show(f"{res['copied_count']} créneau(x) copié(s), {res['skipped_conflicts']} conflit(s) ignoré(s).", kind="success")
                modal.destroy()
                self.refresh_timetable()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Copier", width=110, fg_color=pair("accent"), text_color="#FFFFFF", command=run).pack(side="right", pady=12)
