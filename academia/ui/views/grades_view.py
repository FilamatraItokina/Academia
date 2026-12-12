"""Vue 9 : Évaluations, saisie en grille des notes, synthèse de classe et analytique."""

from __future__ import annotations

from datetime import date
from pathlib import Path
from tkinter import filedialog
from typing import Any

import customtkinter as ctk

from academia.config.rbac import RoleCode
from academia.config.theme import font_body, font_display, pair
from academia.services.academic_year_service import get_active_year_and_term
from academia.services.class_service import list_classes
from academia.services.grade_service import (
    ASSESSMENT_TYPES,
    create_assessment,
    delete_assessment,
    export_class_term_summary_csv,
    get_assessment_grade_sheet,
    get_class_term_summary,
    get_grades_analytics,
    get_my_published_grades,
    list_assessments,
    save_grades_bulk,
    update_assessment,
)
from academia.services.subject_service import get_class_curriculum
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import ConfirmDialog, ModalWindow, PageHeader, execute_with_feedback


class GradesView(ctk.CTkFrame):
    """Évaluations, saisie des notes, moyennes pondérées et export synthèse CSV."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_write = self.actor.has_permission("grades:write")

        self.class_var = ctk.StringVar(value="")
        self.term_var = ctk.StringVar(value="")
        self._class_map: dict[str, int] = {}
        self._term_map: dict[str, int] = {}

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Notes & Évaluations", "Devoirs, saisie en grille, calcul pondéré des moyennes et classements.")
        hdr.pack(fill="x", pady=(0, 12))

        if self.can_write:
            ctk.CTkButton(hdr.actions, text="+ Nouvelle évaluation", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_assessment_modal(None)).pack(side="left")

        fbar = ctk.CTkFrame(outer, fg_color="transparent")
        fbar.pack(fill="x", pady=(0, 10))
        self.class_menu = ctk.CTkOptionMenu(fbar, variable=self.class_var, values=[""], width=190, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh_all())
        self.class_menu.pack(side="left", padx=(0, 8))
        self.term_menu = ctk.CTkOptionMenu(fbar, variable=self.term_var, values=[""], width=170, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh_all())
        self.term_menu.pack(side="left")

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

        self._tab_assess = self.tabs.add("Évaluations")
        self._tab_summary = self.tabs.add("Synthèse de classe")
        self._tab_analytics = self.tabs.add("Analytique")
        self._tab_my = None
        if set(self.actor.role_codes) & {RoleCode.STUDENT, RoleCode.PARENT}:
            self._tab_my = self.tabs.add("Mes notes publiées")

        self._build_assess_tab()
        self._build_summary_tab()
        self._build_analytics_tab()
        if self._tab_my is not None:
            self._build_my_tab()

        self._init_selectors()
        self.refresh_all()

    def on_theme_changed(self) -> None:
        self.assess_table.refresh_theme()
        self.summary_table.refresh_theme()
        self.analytics_table.refresh_theme()
        if hasattr(self, "my_table"):
            self.my_table.refresh_theme()

    def _build_assess_tab(self) -> None:
        self.assess_table = DataTable(
            self._tab_assess,
            columns=[
                TableColumn("assessment_date", "Date", 95, "center", False),
                TableColumn("subject_name", "Matière", 150),
                TableColumn("title", "Intitulé", 180),
                TableColumn("type_label", "Type", 105, "center", False),
                TableColumn("max_score", "Barème", 70, "center", False),
                TableColumn("weight", "Coef.", 65, "center", False),
                TableColumn("progress_str", "Saisie", 85, "center", False),
                TableColumn("pub_str", "Publiée", 70, "center", False),
            ],
            on_double_click=lambda r: self._open_grade_sheet_modal(r) if self.can_write else None,
            height=13,
        )
        self.assess_table.pack(fill="both", expand=True, padx=12, pady=(10, 8))

        if self.can_write:
            bar = ctk.CTkFrame(self._tab_assess, fg_color="transparent")
            bar.pack(fill="x", padx=12, pady=(0, 8))
            ctk.CTkButton(bar, text="Saisir les notes", width=130, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_grade_sheet_modal(self.assess_table.selected_row())).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Modifier", width=100, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=lambda: self._open_assessment_modal(self.assess_table.selected_row(), require=True)).pack(side="left", padx=(0, 8))
            ctk.CTkButton(bar, text="Supprimer", width=100, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), command=self._delete_assessment).pack(side="left")

    def _build_summary_tab(self) -> None:
        top = ctk.CTkFrame(self._tab_summary, fg_color="transparent")
        top.pack(fill="x", padx=12, pady=(8, 6))
        self.sum_lbl = ctk.CTkLabel(top, text="", font=font_body(12, "bold"), text_color=pair("text_secondary"))
        self.sum_lbl.pack(side="left")
        ctk.CTkButton(top, text="Exporter synthèse CSV", fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=self._export_summary_csv).pack(side="right")

        self.summary_table = DataTable(
            self._tab_summary,
            columns=[
                TableColumn("rank_str", "Rang", 65, "center", False),
                TableColumn("matricule", "Matricule", 115, "center", False),
                TableColumn("full_name", "Élève", 190),
                TableColumn("gen_avg_str", "Moy. Générale", 110, "center", False),
                TableColumn("subjects_preview", "Détail par matière", 320),
            ],
            height=13,
        )
        self.summary_table.pack(fill="both", expand=True, padx=12, pady=(0, 8))

    def _build_analytics_tab(self) -> None:
        self.analytics_table = DataTable(
            self._tab_analytics,
            columns=[
                TableColumn("class_name", "Classe", 140),
                TableColumn("level_name", "Niveau", 120),
                TableColumn("students_count", "Effectif", 80, "center", False),
                TableColumn("evaluated_count", "Évalués", 80, "center", False),
                TableColumn("avg_str", "Moyenne classe", 110, "center", False),
                TableColumn("rate_str", "Taux ≥ 10/20", 110, "center", False),
            ],
            height=14,
        )
        self.analytics_table.pack(fill="both", expand=True, padx=12, pady=10)

    def _build_my_tab(self) -> None:
        assert self._tab_my is not None
        self.my_table = DataTable(
            self._tab_my,
            columns=[
                TableColumn("assessment_date", "Date", 95, "center", False),
                TableColumn("term_name", "Période", 100),
                TableColumn("subject_name", "Matière", 150),
                TableColumn("title", "Évaluation", 180),
                TableColumn("note_str", "Note", 95, "center", False),
                TableColumn("comment", "Observation", 180),
            ],
            height=14,
        )
        self.my_table.pack(fill="both", expand=True, padx=12, pady=10)

    def _init_selectors(self) -> None:
        active_y, current_t = get_active_year_and_term()
        classes = list_classes(academic_year_id=active_y["id"]) if active_y else list_classes()
        self._class_map = {c["name"]: c["id"] for c in classes}
        c_names = list(self._class_map.keys()) or ["Aucune classe"]
        self.class_menu.configure(values=c_names)
        self.class_var.set(c_names[0])

        terms = active_y["terms"] if active_y else []
        self._term_map = {t["name"]: t["id"] for t in terms}
        t_names = list(self._term_map.keys()) or ["Aucune période"]
        self.term_menu.configure(values=t_names)
        if current_t and current_t["name"] in self._term_map:
            self.term_var.set(current_t["name"])
        else:
            self.term_var.set(t_names[0])

    def refresh_all(self) -> None:
        cid = self._class_map.get(self.class_var.get())
        tid = self._term_map.get(self.term_var.get())

        assess_rows = list_assessments(class_id=cid, term_id=tid, actor=self.actor) if (cid and tid) else []
        for a in assess_rows:
            a["progress_str"] = f"{a['graded_count']} / {a['students_count']}"
            a["pub_str"] = "Oui" if a["is_published"] else "Non"
        self.assess_table.set_rows(assess_rows)

        if cid and tid:
            summ = get_class_term_summary(cid, tid)
            gen = summ["class_general_average"]
            self.sum_lbl.configure(text=f"Moyenne générale de classe : {gen:.2f}/20" if gen is not None else "Aucune note enregistrée")
            sub_names = {s["class_subject_id"]: s["subject_code"] for s in summ["subjects"]}
            s_rows = []
            for r in summ["rows"]:
                parts = [
                    f"{sub_names[cs_id]}:{val:.1f}"
                    for cs_id, val in r["subject_averages"].items()
                    if val is not None
                ]
                s_rows.append(
                    {
                        **r,
                        "rank_str": f"{r['rank']}e" if r["rank"] else "—",
                        "gen_avg_str": f"{r['general_average']:.2f}/20" if r["general_average"] is not None else "—",
                        "subjects_preview": "  ".join(parts) or "—",
                    }
                )
            self.summary_table.set_rows(s_rows)
        else:
            self.summary_table.set_rows([])

        an_rows = get_grades_analytics(term_id=tid) if tid else []
        for item in an_rows:
            item["avg_str"] = f"{item['class_average']:.2f}/20" if item["class_average"] is not None else "—"
            item["rate_str"] = f"{item['pass_rate']:.1f}%"
        self.analytics_table.set_rows(an_rows)

        if self._tab_my is not None:
            mine = get_my_published_grades(self.actor, term_id=tid)
            flat = []
            for st in mine["students"]:
                for g in st["grades"]:
                    flat.append(
                        {
                            **g,
                            "note_str": "Absent" if g["is_absent"] else (f"{g['score']:g}/{g['max_score']:g}" if g["score"] is not None else "—"),
                        }
                    )
            self.my_table.set_rows(flat)

    def _open_assessment_modal(self, existing: dict[str, Any] | None, require: bool = False) -> None:
        if require and not existing:
            self.toast.show("Sélectionnez une évaluation.", kind="warning")
            return
        cid = self._class_map.get(self.class_var.get())
        tid = self._term_map.get(self.term_var.get())
        if not cid or not tid:
            self.toast.show("Sélectionnez une classe et une période.", kind="warning")
            return
        curr = get_class_curriculum(cid)["items"]
        if not curr:
            self.toast.show("Cette classe n’a aucune matière au programme.", kind="warning")
            return

        cs_map = {f"{i['subject_name']} ({i.get('teacher_full_name') or 'Sans prof'})": i["id"] for i in curr}
        cs_rev = {v: k for k, v in cs_map.items()}
        modal = ModalWindow(self, "Modifier l’évaluation" if existing else "Nouvelle évaluation", width=470, height=500)

        cs_v = ctk.StringVar(value=cs_rev.get(existing["class_subject_id"], list(cs_map.keys())[0]) if existing else list(cs_map.keys())[0])
        title_v = ctk.StringVar(value=existing["title"] if existing else "")
        type_v = ctk.StringVar(value=existing["assessment_type"] if existing else "TEST")
        date_v = ctk.StringVar(value=existing["assessment_date"] if existing else date.today().isoformat())
        max_v = ctk.StringVar(value=str(existing["max_score"] if existing else 20))
        weight_v = ctk.StringVar(value=str(existing["weight"] if existing else 1.0))
        pub_v = ctk.BooleanVar(value=bool(existing["is_published"]) if existing else True)

        if not existing:
            ctk.CTkLabel(modal.body, text="Matière *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkOptionMenu(modal.body, variable=cs_v, values=list(cs_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        for lbl, var in [("Intitulé *", title_v), ("Date (AAAA-MM-JJ) *", date_v), ("Note maximale *", max_v), ("Coefficient (poids) *", weight_v)]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(modal.body, text="Type", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=type_v, values=list(ASSESSMENT_TYPES.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))
        ctk.CTkCheckBox(modal.body, text="Publier aux élèves et parents", variable=pub_v, fg_color=pair("accent"), text_color=pair("text_primary")).pack(anchor="w")

        def save() -> None:
            payload = {
                "class_subject_id": cs_map[cs_v.get()],
                "term_id": tid,
                "title": title_v.get(),
                "assessment_type": type_v.get(),
                "assessment_date": date_v.get(),
                "max_score": float(max_v.get() or 20),
                "weight": float(weight_v.get() or 1.0),
                "is_published": pub_v.get(),
            }
            fn = (lambda: update_assessment(existing["id"], payload, self.actor)) if existing else (lambda: create_assessment(payload, self.actor))
            ok, _ = execute_with_feedback(modal, self.toast, fn, success_message="Évaluation enregistrée.")
            if ok:
                modal.destroy()
                self.refresh_all()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_assessment(self) -> None:
        row = self.assess_table.selected_row()
        if not row:
            self.toast.show("Sélectionnez une évaluation.", kind="warning")
            return
        if not ConfirmDialog.ask(self, "Supprimer l’évaluation", f"Supprimer « {row['title']} » et toutes ses notes ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_assessment(row["id"], self.actor), success_message="Évaluation supprimée.")
        if ok:
            self.refresh_all()

    def _open_grade_sheet_modal(self, row: dict[str, Any] | None) -> None:
        if not row:
            self.toast.show("Sélectionnez une évaluation pour saisir les notes.", kind="warning")
            return
        sheet = get_assessment_grade_sheet(row["id"])
        assess = sheet["assessment"]
        modal = ModalWindow(self, f"Notes — {assess['title']} (/{assess['max_score']:g})", width=700, height=580, scrollable=False)

        stats = sheet["stats"]
        avg_s = f"{stats['average']:.2f}" if stats["average"] is not None else "—"
        ctk.CTkLabel(
            modal.body,
            text=f"{assess['class_name']} · {assess['subject_name']} · Notés: {stats['count_graded']}/{stats['count_total']} · Moyenne: {avg_s}/{assess['max_score']:g}",
            font=font_body(12, "bold"),
            text_color=pair("text_secondary"),
        ).pack(anchor="w", pady=(0, 8))

        scroll = ctk.CTkScrollableFrame(modal.body, fg_color="transparent")
        scroll.pack(fill="both", expand=True)

        controls: list[dict[str, Any]] = []
        for entry in sheet["entries"]:
            line = ctk.CTkFrame(scroll, fg_color=pair("bg_card_alt"), corner_radius=6)
            line.pack(fill="x", pady=3)
            ctk.CTkLabel(line, text=f"{entry['full_name']} ({entry['matricule']})", font=font_body(12, "bold"), text_color=pair("text_primary"), width=230, anchor="w").pack(side="left", padx=10, pady=6)
            sc_v = ctk.StringVar(value="" if entry["score"] is None else f"{entry['score']:g}")
            ab_v = ctk.BooleanVar(value=bool(entry["is_absent"]))
            cm_v = ctk.StringVar(value=entry.get("comment", ""))
            ctk.CTkEntry(line, textvariable=sc_v, width=78, placeholder_text=f"/{assess['max_score']:g}", fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(side="left", padx=6)
            ctk.CTkCheckBox(line, text="Absent", variable=ab_v, width=80, fg_color=pair("accent"), text_color=pair("text_primary")).pack(side="left", padx=6)
            ctk.CTkEntry(line, textvariable=cm_v, placeholder_text="Commentaire...", fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(side="left", fill="x", expand=True, padx=(4, 10))
            controls.append({"student_id": entry["student_id"], "score_v": sc_v, "abs_v": ab_v, "com_v": cm_v})

        def save_sheet() -> None:
            payload = [
                {
                    "student_id": c["student_id"],
                    "score": c["score_v"].get().strip() or None,
                    "is_absent": c["abs_v"].get(),
                    "comment": c["com_v"].get().strip(),
                }
                for c in controls
            ]
            ok, _ = execute_with_feedback(modal, self.toast, lambda: save_grades_bulk(row["id"], payload, self.actor), success_message="Notes enregistrées.")
            if ok:
                modal.destroy()
                self.refresh_all()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer les notes", width=165, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=save_sheet).pack(side="right", pady=12)

    def _export_summary_csv(self) -> None:
        cid = self._class_map.get(self.class_var.get())
        tid = self._term_map.get(self.term_var.get())
        if not cid or not tid:
            self.toast.show("Sélectionnez une classe et une période.", kind="warning")
            return
        dest = filedialog.asksaveasfilename(title="Exporter la synthèse CSV", defaultextension=".csv", initialfile=f"synthese_{self.class_var.get()}.csv", filetypes=[("CSV", "*.csv")])
        if not dest:
            return
        Path(dest).write_bytes(export_class_term_summary_csv(cid, tid))
        self.toast.show("Synthèse exportée en CSV.", kind="success")
