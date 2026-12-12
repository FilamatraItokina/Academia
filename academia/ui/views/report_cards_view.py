"""Vue 10 : Bulletins scolaires — Génération, édition des appréciations, validation et exports PDF / Word (.docx)."""

from __future__ import annotations

from tkinter import filedialog
from typing import Any

import customtkinter as ctk

from academia.config.rbac import RoleCode
from academia.config.theme import font_body, font_display, pair
from academia.services.academic_year_service import get_active_year_and_term
from academia.services.class_service import list_classes
from academia.services.report_card_service import (
    delete_report_card,
    export_class_report_cards_batch,
    export_single_report_card,
    generate_class_report_cards,
    get_report_card_detail,
    list_class_report_cards,
    list_my_validated_report_cards,
    reopen_report_card,
    update_report_card_remarks,
    validate_all_class_report_cards,
    validate_report_card,
)
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import ConfirmDialog, PageHeader, execute_with_feedback


class ReportCardsView(ctk.CTkFrame):
    """Gestion complète des bulletins scolaires et export PDF / Microsoft Word (.docx)."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast

        self.can_manage = self.actor.has_permission("report_cards:manage")
        self.is_teacher = RoleCode.TEACHER in self.actor.role_codes
        self.is_family = bool(set(self.actor.role_codes) & {RoleCode.STUDENT, RoleCode.PARENT}) and not (self.can_manage or self.is_teacher)

        self.class_var = ctk.StringVar(value="")
        self.term_var = ctk.StringVar(value="")
        self._class_map: dict[str, int] = {}
        self._term_map: dict[str, int] = {}
        self._detail: dict[str, Any] | None = None
        self._subject_remark_vars: list[tuple[int, ctk.StringVar]] = []
        self._honor_var = ctk.StringVar()
        self._council_var = ctk.StringVar()

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Bulletins scolaires (PDF & Word)", "Générez, appréciez, validez et exportez les bulletins officiels au format PDF ou Word (.docx).")
        hdr.pack(fill="x", pady=(0, 12))

        if not self.is_family:
            if self.can_manage:
                ctk.CTkButton(hdr.actions, text="Générer / Actualiser", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._generate_cards).pack(side="left", padx=(0, 8))
                ctk.CTkButton(hdr.actions, text="Valider la classe", height=34, fg_color=pair("success"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._validate_all).pack(side="left", padx=(0, 8))
            ctk.CTkButton(hdr.actions, text="Lot PDF", height=34, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=lambda: self._export_batch("pdf")).pack(side="left", padx=(0, 6))
            ctk.CTkButton(hdr.actions, text="Lot Word (.docx)", height=34, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=lambda: self._export_batch("docx")).pack(side="left")

            fbar = ctk.CTkFrame(outer, fg_color="transparent")
            fbar.pack(fill="x", pady=(0, 10))
            self.class_menu = ctk.CTkOptionMenu(fbar, variable=self.class_var, values=[""], width=200, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh_list())
            self.class_menu.pack(side="left", padx=(0, 8))
            self.term_menu = ctk.CTkOptionMenu(fbar, variable=self.term_var, values=[""], width=180, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh_list())
            self.term_menu.pack(side="left")

        grid = ctk.CTkFrame(outer, fg_color="transparent")
        grid.pack(fill="both", expand=True)
        grid.grid_columnconfigure(0, weight=5)
        grid.grid_columnconfigure(1, weight=6)
        grid.grid_rowconfigure(0, weight=1)

        left = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        left.grid(row=0, column=0, sticky="nsew", padx=(0, 10))
        self.table = DataTable(
            left,
            columns=[
                TableColumn("rank_str", "Rang", 60, "center", False),
                TableColumn("matricule", "Matricule", 110, "center", False),
                TableColumn("student_full_name", "Élève", 165),
                TableColumn("avg_str", "Moyenne", 80, "center", False),
                TableColumn("status_fr", "Statut", 90, "center", False),
            ],
            on_select=self._on_select_card,
            height=15,
        )
        self.table.pack(fill="both", expand=True, padx=12, pady=12)

        right = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        right.grid(row=0, column=1, sticky="nsew")
        self.detail_scroll = ctk.CTkScrollableFrame(right, fg_color="transparent")
        self.detail_scroll.pack(fill="both", expand=True, padx=14, pady=14)

        self._init_selectors()
        self.refresh_list()

    def on_theme_changed(self) -> None:
        self.table.refresh_theme()

    def _init_selectors(self) -> None:
        if self.is_family:
            return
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

    def refresh_list(self) -> None:
        if self.is_family:
            cards = list_my_validated_report_cards(self.actor)
        else:
            cid = self._class_map.get(self.class_var.get())
            tid = self._term_map.get(self.term_var.get())
            cards = list_class_report_cards(cid, tid) if (cid and tid) else []

        for c in cards:
            c["rank_str"] = f"{c['rank']}e" if c.get("rank") else "—"
            c["avg_str"] = f"{c['general_average']:.2f}" if c.get("general_average") is not None else "—"
            c["status_fr"] = "Validé" if c["status"] == "VALIDATED" else "Brouillon"
        self.table.set_rows(cards)

        if self._detail:
            still = next((c for c in cards if c["id"] == self._detail["id"]), None)
            if still:
                self._load_detail(still["id"])
            else:
                self._detail = None
        self._render_detail()

    def _on_select_card(self, row: dict[str, Any] | None) -> None:
        if row:
            self._load_detail(row["id"])

    def _load_detail(self, report_card_id: int) -> None:
        ok, d = execute_with_feedback(self, self.toast, lambda: get_report_card_detail(report_card_id))
        if ok:
            self._detail = d
            self._render_detail()

    def _render_detail(self) -> None:
        for w in self.detail_scroll.winfo_children():
            w.destroy()
        self._subject_remark_vars.clear()
        d = self._detail
        if not d:
            ctk.CTkLabel(
                self.detail_scroll,
                text="Sélectionnez un bulletin dans la liste pour consulter les notes, saisir les appréciations ou exporter en PDF / Word (.docx).",
                font=font_body(12),
                text_color=pair("text_muted"),
                wraplength=360,
                justify="center",
            ).pack(pady=80)
            return

        # En-tête du bulletin sélectionné
        top = ctk.CTkFrame(self.detail_scroll, fg_color=pair("bg_card_alt"), corner_radius=8)
        top.pack(fill="x", pady=(0, 10))
        ctk.CTkLabel(top, text=f"{d['student_full_name']} ({d['matricule']})", font=font_display(16, "bold"), text_color=pair("text_primary")).pack(anchor="w", padx=12, pady=(10, 2))
        gen_s = f"{d['general_average']:.2f}/20" if d.get("general_average") is not None else "—"
        cls_s = f"{d['class_average']:.2f}/20" if d.get("class_average") is not None else "—"
        rk_s = f"{d['rank']}e / {d['total_students']}" if d.get("rank") else "—"
        ctk.CTkLabel(
            top,
            text=f"{d['class_name']} · {d['term_name']} · Moyenne: {gen_s} (Classe: {cls_s}) · Rang: {rk_s} · Statut: {'VALIDÉ' if d['status'] == 'VALIDATED' else 'BROUILLON'}",
            font=font_body(11, "bold"),
            text_color=pair("success") if d["status"] == "VALIDATED" else pair("warning"),
            wraplength=480,
            justify="left",
        ).pack(anchor="w", padx=12, pady=(0, 10))

        # Barre d'exports & workflow
        act = ctk.CTkFrame(self.detail_scroll, fg_color="transparent")
        act.pack(fill="x", pady=(0, 10))
        ctk.CTkButton(act, text="Exporter PDF", width=108, height=32, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(11, "bold"), command=lambda: self._export_one("pdf")).pack(side="left", padx=(0, 6))
        ctk.CTkButton(act, text="Exporter Word (.docx)", width=142, height=32, fg_color=pair("bg_card_alt"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), font=font_body(11, "bold"), command=lambda: self._export_one("docx")).pack(side="left", padx=(0, 8))

        if self.can_manage:
            if d["status"] == "DRAFT":
                ctk.CTkButton(act, text="Valider", width=86, height=32, fg_color=pair("success"), text_color="#FFFFFF", font=font_body(11, "bold"), command=self._validate_one).pack(side="left", padx=(0, 6))
                ctk.CTkButton(act, text="Suppr.", width=70, height=32, fg_color=pair("danger_soft"), text_color=pair("danger"), font=font_body(11), command=self._delete_one).pack(side="left")
            else:
                ctk.CTkButton(act, text="Réouvrir", width=88, height=32, fg_color=pair("warning_soft"), text_color=pair("warning"), font=font_body(11, "bold"), command=self._reopen_one).pack(side="left")

        is_editable = d["status"] == "DRAFT" and (self.can_manage or self.is_teacher)

        # Liste des matières + appréciations
        ctk.CTkLabel(self.detail_scroll, text="Détail par matière & appréciations", font=font_body(12, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(4, 6))
        for sub in d["subjects"]:
            line = ctk.CTkFrame(self.detail_scroll, fg_color=pair("bg_card_alt"), corner_radius=6)
            line.pack(fill="x", pady=3)
            avg_s = f"{sub['subject_average']:.2f}" if sub.get("subject_average") is not None else "—"
            ctk.CTkLabel(
                line,
                text=f"{sub['subject_name']} (x{sub['coefficient']:g})  —  Moy: {avg_s}/20",
                font=font_body(11, "bold"),
                text_color=pair("danger") if (sub.get("subject_average") is not None and sub["subject_average"] < 10.0) else pair("text_primary"),
                anchor="w",
            ).pack(fill="x", padx=10, pady=(6, 2))
            rem_v = ctk.StringVar(value=sub.get("teacher_remark", ""))
            self._subject_remark_vars.append((sub["class_subject_id"], rem_v))
            entry = ctk.CTkEntry(
                line,
                textvariable=rem_v,
                placeholder_text="Appréciation du professeur...",
                height=30,
                fg_color=pair("bg_input"),
                border_color=pair("border_strong"),
                text_color=pair("text_primary"),
                state="normal" if is_editable else "disabled",
            )
            entry.pack(fill="x", padx=10, pady=(0, 6))

        # Mention & Conseil de classe
        self._honor_var.set(d.get("honor_mention", ""))
        self._council_var.set(d.get("council_remark", ""))

        ctk.CTkLabel(self.detail_scroll, text="Mention / Décision", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(10, 2))
        ctk.CTkEntry(
            self.detail_scroll,
            textvariable=self._honor_var,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
            state="normal" if (is_editable and self.can_manage) else "disabled",
        ).pack(fill="x", pady=(0, 6))

        ctk.CTkLabel(self.detail_scroll, text="Appréciation générale du conseil de classe", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(
            self.detail_scroll,
            textvariable=self._council_var,
            fg_color=pair("bg_input"),
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
            state="normal" if (is_editable and self.can_manage) else "disabled",
        ).pack(fill="x", pady=(0, 10))

        if is_editable:
            ctk.CTkButton(
                self.detail_scroll,
                text="Enregistrer les appréciations",
                height=34,
                fg_color=pair("accent"),
                text_color="#FFFFFF",
                font=font_body(12, "bold"),
                command=self._save_remarks,
            ).pack(anchor="e")

    def _generate_cards(self) -> None:
        cid = self._class_map.get(self.class_var.get())
        tid = self._term_map.get(self.term_var.get())
        if not cid or not tid:
            self.toast.show("Sélectionnez une classe et une période.", kind="warning")
            return
        ok, res = execute_with_feedback(self, self.toast, lambda: generate_class_report_cards(cid, tid, self.actor))
        if ok and res:
            self.toast.show(f"{res['generated_count']} bulletin(s) généré(s) / actualisé(s).", kind="success")
            self.refresh_list()

    def _validate_all(self) -> None:
        cid = self._class_map.get(self.class_var.get())
        tid = self._term_map.get(self.term_var.get())
        if not cid or not tid:
            return
        if not ConfirmDialog.ask(self, "Valider toute la classe", f"Valider tous les bulletins en brouillon de {self.class_var.get()} ?", confirm_text="Tout valider"):
            return
        ok, cnt = execute_with_feedback(self, self.toast, lambda: validate_all_class_report_cards(cid, tid, self.actor))
        if ok:
            self.toast.show(f"{cnt} bulletin(s) validé(s).", kind="success")
            self.refresh_list()

    def _save_remarks(self) -> None:
        if not self._detail:
            return
        payload: dict[str, Any] = {
            "subject_remarks": [
                {"class_subject_id": cs_id, "teacher_remark": var.get()}
                for cs_id, var in self._subject_remark_vars
            ]
        }
        if self.can_manage:
            payload["honor_mention"] = self._honor_var.get()
            payload["council_remark"] = self._council_var.get()
        ok, updated = execute_with_feedback(
            self,
            self.toast,
            lambda: update_report_card_remarks(self._detail["id"], payload, self.actor),
            success_message="Appréciations enregistrées.",
        )
        if ok:
            self._detail = updated
            self._render_detail()

    def _validate_one(self) -> None:
        if not self._detail:
            return
        ok, updated = execute_with_feedback(self, self.toast, lambda: validate_report_card(self._detail["id"], self.actor), success_message="Bulletin validé.")
        if ok:
            self._detail = updated
            self.refresh_list()

    def _reopen_one(self) -> None:
        if not self._detail:
            return
        ok, updated = execute_with_feedback(self, self.toast, lambda: reopen_report_card(self._detail["id"], self.actor), success_message="Bulletin réouvert en brouillon.")
        if ok:
            self._detail = updated
            self.refresh_list()

    def _delete_one(self) -> None:
        if not self._detail:
            return
        if not ConfirmDialog.ask(self, "Supprimer le bulletin", f"Supprimer ce brouillon de {self._detail['student_full_name']} ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_report_card(self._detail["id"], self.actor), success_message="Bulletin supprimé.")
        if ok:
            self._detail = None
            self.refresh_list()

    def _export_one(self, fmt: str) -> None:
        if not self._detail:
            return
        ext = "pdf" if fmt == "pdf" else "docx"
        default_name = f"Bulletin_{self._detail['matricule']}_{self._detail['student_last_name']}.{ext}"
        dest = filedialog.asksaveasfilename(
            title=f"Exporter le bulletin en {ext.upper()}",
            defaultextension=f".{ext}",
            initialfile=default_name,
            filetypes=[(f"Document {ext.upper()}", f"*.{ext}")],
        )
        if not dest:
            return
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: export_single_report_card(self._detail["id"], dest, ext, self.actor),
            success_message=f"Bulletin exporté au format {ext.upper()}.",
        )

    def _export_batch(self, fmt: str) -> None:
        cid = self._class_map.get(self.class_var.get())
        tid = self._term_map.get(self.term_var.get())
        if not cid or not tid:
            self.toast.show("Sélectionnez une classe et une période.", kind="warning")
            return
        folder = filedialog.askdirectory(title=f"Choisir le dossier d’export ({fmt.upper()})")
        if not folder:
            return
        ok, paths = execute_with_feedback(
            self,
            self.toast,
            lambda: export_class_report_cards_batch(cid, tid, folder, fmt, self.actor),
        )
        if ok and paths:
            self.toast.show(f"{len(paths)} bulletin(s) exporté(s) dans le dossier choisi.", kind="success")
