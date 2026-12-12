"""Vue 6 : Élèves, dossiers détaillés (photo Pillow), inscriptions et import/export CSV."""

from __future__ import annotations

from datetime import date
from pathlib import Path
from tkinter import filedialog
from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.core.security import resolve_local_photo_path
from academia.services.academic_year_service import list_academic_years
from academia.services.class_service import list_classes
from academia.services.student_service import (
    create_student,
    delete_enrollment,
    delete_student,
    enroll_student,
    export_students_csv,
    get_student_dossier,
    import_students_from_csv,
    list_students,
    update_enrollment,
    update_student,
)
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import (
    ConfirmDialog,
    ModalWindow,
    PageHeader,
    execute_delete_with_force,
    execute_with_feedback,
)


class StudentsView(ctk.CTkFrame):
    """Gestion complète des élèves, dossiers, photos, inscriptions et CSV."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_write = self.actor.has_permission("students:write")

        self.search_var = ctk.StringVar()
        self.year_var = ctk.StringVar(value="Toutes les années")
        self.class_var = ctk.StringVar(value="Toutes les classes")
        self.archived_var = ctk.BooleanVar(value=False)

        self._years: list[dict[str, Any]] = []
        self._year_map: dict[str, int] = {}
        self._classes: list[dict[str, Any]] = []
        self._class_map: dict[str, int] = {}
        self._page = 0
        self._page_size = 50
        self._total = 0
        self._selected_dossier: dict[str, Any] | None = None
        self._photo_ref: Any = None

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Élèves & Inscriptions", "Dossiers scolaires, affectations en classe, photos et imports CSV.")
        hdr.pack(fill="x", pady=(0, 12))

        ctk.CTkButton(hdr.actions, text="Exporter CSV", height=34, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=self._export_csv).pack(side="left", padx=(0, 8))
        if self.can_write:
            ctk.CTkButton(hdr.actions, text="Importer CSV", height=34, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), hover_color=pair("bg_hover"), text_color=pair("text_primary"), command=self._import_csv).pack(side="left", padx=(0, 8))
            ctk.CTkButton(hdr.actions, text="+ Nouvel élève", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=lambda: self._open_student_modal(None)).pack(side="left")

        # Barre de filtres
        fbar = ctk.CTkFrame(outer, fg_color="transparent")
        fbar.pack(fill="x", pady=(0, 10))
        e_search = ctk.CTkEntry(fbar, textvariable=self.search_var, placeholder_text="Rechercher matricule, nom, prénom...", width=240, height=34, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary"))
        e_search.pack(side="left", padx=(0, 8))
        e_search.bind("<KeyRelease>", lambda _e: self._reset_page_and_refresh())

        self.year_menu = ctk.CTkOptionMenu(fbar, variable=self.year_var, values=["Toutes les années"], width=160, height=34, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self._on_year_filter_changed())
        self.year_menu.pack(side="left", padx=(0, 8))

        self.class_menu = ctk.CTkOptionMenu(fbar, variable=self.class_var, values=["Toutes les classes"], width=160, height=34, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self._reset_page_and_refresh())
        self.class_menu.pack(side="left", padx=(0, 8))

        ctk.CTkCheckBox(fbar, text="Inclure archivés", variable=self.archived_var, fg_color=pair("accent"), text_color=pair("text_primary"), command=self._reset_page_and_refresh).pack(side="left", padx=6)

        # Grille : Liste à gauche, Dossier détaillé à droite
        grid = ctk.CTkFrame(outer, fg_color="transparent")
        grid.pack(fill="both", expand=True)
        grid.grid_columnconfigure(0, weight=3)
        grid.grid_columnconfigure(1, weight=2)
        grid.grid_rowconfigure(0, weight=1)

        left = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        left.grid(row=0, column=0, sticky="nsew", padx=(0, 10))

        self.table = DataTable(
            left,
            columns=[
                TableColumn("matricule", "Matricule", 115, "center", False),
                TableColumn("full_name", "Élève", 180),
                TableColumn("gender", "Sexe", 55, "center", False),
                TableColumn("date_of_birth", "Naissance", 95, "center", False),
                TableColumn("class_label", "Classe actuelle", 125),
            ],
            on_select=self._on_select_student,
            on_double_click=lambda _r: self._open_student_modal(self._selected_dossier) if (self.can_write and self._selected_dossier) else None,
            height=14,
        )
        self.table.pack(fill="both", expand=True, padx=12, pady=(12, 6))

        pag = ctk.CTkFrame(left, fg_color="transparent")
        pag.pack(fill="x", padx=12, pady=(0, 10))
        self.pag_lbl = ctk.CTkLabel(pag, text="0 élève(s)", font=font_body(11), text_color=pair("text_secondary"))
        self.pag_lbl.pack(side="left")
        ctk.CTkButton(pag, text="Suivant ›", width=80, height=28, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=self._next_page).pack(side="right", padx=(6, 0))
        ctk.CTkButton(pag, text="‹ Précédent", width=90, height=28, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=self._prev_page).pack(side="right")

        # Panneau droit : Dossier élève
        self.dossier_card = ctk.CTkFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        self.dossier_card.grid(row=0, column=1, sticky="nsew")
        self.dossier_scroll = ctk.CTkScrollableFrame(self.dossier_card, fg_color="transparent")
        self.dossier_scroll.pack(fill="both", expand=True, padx=14, pady=14)

        self._load_filters()
        self.refresh_list()
        if context and context.get("student_id"):
            self._select_student_by_id(int(context["student_id"]))

    def on_theme_changed(self) -> None:
        self.table.refresh_theme()

    def _load_filters(self) -> None:
        self._years = list_academic_years()
        self._year_map = {y["name"]: y["id"] for y in self._years}
        self.year_menu.configure(values=["Toutes les années", *self._year_map.keys()])
        active_y = next((y for y in self._years if y["status"] == "ACTIVE"), None)
        if active_y and self.year_var.get() == "Toutes les années":
            self.year_var.set(active_y["name"])
        self._reload_class_filter()

    def _reload_class_filter(self) -> None:
        yid = self._year_map.get(self.year_var.get())
        self._classes = list_classes(academic_year_id=yid) if yid else list_classes()
        self._class_map = {c["name"]: c["id"] for c in self._classes}
        self.class_menu.configure(values=["Toutes les classes", *self._class_map.keys()])
        if self.class_var.get() not in self._class_map:
            self.class_var.set("Toutes les classes")

    def _on_year_filter_changed(self) -> None:
        self._reload_class_filter()
        self._reset_page_and_refresh()

    def _reset_page_and_refresh(self) -> None:
        self._page = 0
        self.refresh_list()

    def _prev_page(self) -> None:
        if self._page > 0:
            self._page -= 1
            self.refresh_list()

    def _next_page(self) -> None:
        if (self._page + 1) * self._page_size < self._total:
            self._page += 1
            self.refresh_list()

    def refresh_list(self) -> None:
        yid = self._year_map.get(self.year_var.get())
        cid = self._class_map.get(self.class_var.get())
        res = list_students(
            search=self.search_var.get(),
            academic_year_id=yid,
            class_id=cid,
            include_archived=self.archived_var.get(),
            limit=self._page_size,
            offset=self._page * self._page_size,
        )
        self._total = res["total"]
        rows = []
        for s in res["items"]:
            enr = s.get("current_enrollment") or {}
            rows.append(
                {
                    **s,
                    "full_name": f"{s['last_name']} {s['first_name']}",
                    "class_label": enr.get("class_name") or ("Archivé" if s["is_archived"] else "Non inscrit"),
                }
            )
        self.table.set_rows(rows)
        start_n = self._page * self._page_size + 1 if self._total > 0 else 0
        end_n = min(self._total, (self._page + 1) * self._page_size)
        self.pag_lbl.configure(text=f"{start_n}–{end_n} sur {self._total} élève(s)")
        self._render_dossier()

    def _on_select_student(self, row: dict[str, Any] | None) -> None:
        if not row:
            return
        self._select_student_by_id(row["id"])

    def _select_student_by_id(self, student_id: int) -> None:
        ok, dossier = execute_with_feedback(self, self.toast, lambda: get_student_dossier(student_id))
        if ok:
            self._selected_dossier = dossier
            self._render_dossier()

    def _render_dossier(self) -> None:
        for w in self.dossier_scroll.winfo_children():
            w.destroy()
        d = self._selected_dossier
        if not d:
            ctk.CTkLabel(
                self.dossier_scroll,
                text="Sélectionnez un élève dans le tableau pour afficher son dossier complet.",
                font=font_body(12),
                text_color=pair("text_muted"),
                wraplength=300,
            ).pack(pady=60)
            return

        # En-tête photo + identité
        top = ctk.CTkFrame(self.dossier_scroll, fg_color="transparent")
        top.pack(fill="x", pady=(0, 10))

        photo_loaded = False
        if d.get("photo_url"):
            resolved = resolve_local_photo_path(d["photo_url"])
            if resolved and resolved.exists():
                try:
                    from PIL import Image

                    img = Image.open(resolved)
                    self._photo_ref = ctk.CTkImage(light_image=img, dark_image=img, size=(68, 68))
                    ctk.CTkLabel(top, text="", image=self._photo_ref).pack(side="left", padx=(0, 12))
                    photo_loaded = True
                except Exception:
                    photo_loaded = False
        if not photo_loaded:
            initials = f"{d['first_name'][:1]}{d['last_name'][:1]}".upper()
            badge = ctk.CTkFrame(top, width=64, height=64, fg_color=pair("accent_soft"), corner_radius=32)
            badge.pack(side="left", padx=(0, 12))
            badge.pack_propagate(False)
            ctk.CTkLabel(badge, text=initials, font=font_display(20, "bold"), text_color=pair("accent_text")).place(relx=0.5, rely=0.5, anchor="center")

        id_col = ctk.CTkFrame(top, fg_color="transparent")
        id_col.pack(side="left", fill="x", expand=True)
        ctk.CTkLabel(id_col, text=f"{d['last_name']} {d['first_name']}", font=font_display(16, "bold"), text_color=pair("text_primary")).pack(anchor="w")
        ctk.CTkLabel(id_col, text=f"{d['matricule']} · {d['gender']} · Né(e) le {d['date_of_birth']}", font=font_body(11), text_color=pair("text_secondary")).pack(anchor="w")
        if d["is_archived"]:
            ctk.CTkLabel(id_col, text="DOSSIER ARCHIVÉ", font=font_body(10, "bold"), text_color=pair("warning")).pack(anchor="w")

        if self.can_write:
            act = ctk.CTkFrame(self.dossier_scroll, fg_color="transparent")
            act.pack(fill="x", pady=(0, 10))
            ctk.CTkButton(act, text="Modifier", width=88, height=30, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(11, "bold"), command=lambda: self._open_student_modal(d)).pack(side="left", padx=(0, 6))
            ctk.CTkButton(act, text="Désarchiver" if d["is_archived"] else "Archiver", width=98, height=30, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), font=font_body(11), command=lambda: self._toggle_archive(d)).pack(side="left", padx=(0, 6))
            ctk.CTkButton(act, text="Supprimer", width=88, height=30, fg_color=pair("danger_soft"), hover_color=pair("danger"), text_color=pair("danger"), font=font_body(11), command=lambda: self._delete_student(d)).pack(side="left")

        info_box = ctk.CTkFrame(self.dossier_scroll, fg_color=pair("bg_card_alt"), corner_radius=8)
        info_box.pack(fill="x", pady=(0, 10))
        for k, v in [
            ("Lieu de naissance", d.get("place_of_birth") or "—"),
            ("Nationalité", d.get("nationality") or "—"),
            ("Téléphone", d.get("phone") or "—"),
            ("E-mail", d.get("email") or "—"),
            ("Adresse", d.get("address") or "—"),
            ("Notes médicales", d.get("medical_notes") or "Aucune"),
        ]:
            ctk.CTkLabel(info_box, text=f"{k} : {v}", font=font_body(11), text_color=pair("text_primary"), anchor="w", wraplength=310, justify="left").pack(fill="x", padx=10, pady=2)

        # Inscriptions
        enr_hdr = ctk.CTkFrame(self.dossier_scroll, fg_color="transparent")
        enr_hdr.pack(fill="x", pady=(4, 4))
        ctk.CTkLabel(enr_hdr, text="Inscriptions scolaires", font=font_body(12, "bold"), text_color=pair("text_primary")).pack(side="left")
        if self.can_write and not d["is_archived"]:
            ctk.CTkButton(enr_hdr, text="+ Inscrire", width=82, height=26, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(11, "bold"), command=lambda: self._open_enroll_modal(d)).pack(side="right")

        if not d["enrollments"]:
            ctk.CTkLabel(self.dossier_scroll, text="Aucune inscription enregistrée.", font=font_body(11), text_color=pair("text_muted")).pack(anchor="w", pady=4)
        for enr in d["enrollments"]:
            row_f = ctk.CTkFrame(self.dossier_scroll, fg_color=pair("bg_card_alt"), corner_radius=6)
            row_f.pack(fill="x", pady=2)
            ctk.CTkLabel(row_f, text=f"{enr['academic_year_name']} — {enr['class_name']} ({enr['status']})", font=font_body(11, "bold"), text_color=pair("text_primary")).pack(side="left", padx=10, pady=6)
            if self.can_write and enr["academic_year_status"] != "CLOSED":
                ctk.CTkButton(row_f, text="Suppr.", width=55, height=24, fg_color=pair("danger_soft"), text_color=pair("danger"), font=font_body(10), command=lambda eid=enr["id"]: self._delete_enrollment(eid)).pack(side="right", padx=(2, 6), pady=4)
                ctk.CTkButton(row_f, text="Changer", width=65, height=24, fg_color=pair("bg_card"), text_color=pair("text_primary"), font=font_body(10), command=lambda e=enr: self._open_edit_enrollment_modal(e)).pack(side="right", padx=2, pady=4)

        # Responsables légaux
        ctk.CTkLabel(self.dossier_scroll, text="Parents & Responsables légaux", font=font_body(12, "bold"), text_color=pair("text_primary")).pack(anchor="w", pady=(10, 4))
        if not d["guardians"]:
            ctk.CTkLabel(self.dossier_scroll, text="Aucun parent rattaché (voir module Parents).", font=font_body(11), text_color=pair("text_muted")).pack(anchor="w")
        for g in d["guardians"]:
            ctk.CTkLabel(self.dossier_scroll, text=f"• {g['last_name']} {g['first_name']} ({g['relationship']}) — {g['phone']}", font=font_body(11), text_color=pair("text_secondary"), anchor="w").pack(fill="x", pady=1)

    def _open_student_modal(self, existing: dict[str, Any] | None) -> None:
        is_edit = existing is not None
        modal = ModalWindow(self, f"Modifier — {existing['matricule']}" if is_edit else "Nouvel élève", width=540, height=580)
        fn_v = ctk.StringVar(value=existing["first_name"] if existing else "")
        ln_v = ctk.StringVar(value=existing["last_name"] if existing else "")
        gen_v = ctk.StringVar(value=existing["gender"] if existing else "M")
        dob_v = ctk.StringVar(value=existing["date_of_birth"] if existing else "2010-01-15")
        pob_v = ctk.StringVar(value=existing.get("place_of_birth", "") if existing else "")
        nat_v = ctk.StringVar(value=existing.get("nationality", "") if existing else "Française")
        ph_v = ctk.StringVar(value=existing.get("phone", "") if existing else "")
        em_v = ctk.StringVar(value=existing.get("email", "") if existing else "")
        ad_v = ctk.StringVar(value=existing.get("address", "") if existing else "")
        med_v = ctk.StringVar(value=existing.get("medical_notes", "") if existing else "")
        photo_path_var = ctk.StringVar(value="")

        for lbl, var in [
            ("Prénom *", fn_v),
            ("Nom *", ln_v),
            ("Date de naissance (AAAA-MM-JJ) *", dob_v),
            ("Lieu de naissance", pob_v),
            ("Nationalité", nat_v),
            ("Téléphone", ph_v),
            ("E-mail", em_v),
            ("Adresse", ad_v),
            ("Notes médicales", med_v),
        ]:
            ctk.CTkLabel(modal.body, text=lbl, font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(3, 2))
            ctk.CTkEntry(modal.body, textvariable=var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 4))

        ctk.CTkLabel(modal.body, text="Sexe *", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=gen_v, values=["M", "F"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 6))

        ph_row = ctk.CTkFrame(modal.body, fg_color="transparent")
        ph_row.pack(fill="x", pady=6)
        ctk.CTkButton(ph_row, text="Choisir une photo...", width=140, fg_color=pair("bg_card_alt"), text_color=pair("text_primary"), command=lambda: self._pick_photo(photo_path_var)).pack(side="left", padx=(0, 8))
        ctk.CTkLabel(ph_row, textvariable=photo_path_var, font=font_body(11), text_color=pair("text_muted")).pack(side="left", fill="x", expand=True)

        init_cls_var = ctk.StringVar(value="Aucune")
        active_y = next((y for y in self._years if y["status"] == "ACTIVE"), None)
        active_classes = list_classes(academic_year_id=active_y["id"]) if active_y else []
        cls_map = {"Aucune": None, **{c["name"]: c["id"] for c in active_classes}}
        if not is_edit and active_classes:
            ctk.CTkLabel(modal.body, text=f"Inscription immédiate ({active_y['name']})", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(6, 2))
            ctk.CTkOptionMenu(modal.body, variable=init_cls_var, values=list(cls_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x")

        def save() -> None:
            payload: dict[str, Any] = {
                "first_name": fn_v.get(),
                "last_name": ln_v.get(),
                "gender": gen_v.get(),
                "date_of_birth": dob_v.get(),
                "place_of_birth": pob_v.get(),
                "nationality": nat_v.get(),
                "phone": ph_v.get(),
                "email": em_v.get(),
                "address": ad_v.get(),
                "medical_notes": med_v.get(),
                "photo_source_path": photo_path_var.get() or None,
            }
            if not is_edit and active_y and cls_map.get(init_cls_var.get()):
                payload["initial_enrollment"] = {
                    "academic_year_id": active_y["id"],
                    "class_id": cls_map[init_cls_var.get()],
                }
            fn = (lambda: update_student(existing["id"], payload, self.actor)) if existing else (lambda: create_student(payload, self.actor))
            ok, dossier = execute_with_feedback(modal, self.toast, fn, success_message="Dossier élève enregistré.")
            if ok:
                self._selected_dossier = dossier
                modal.destroy()
                self.refresh_list()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=130, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    @staticmethod
    def _pick_photo(var: ctk.StringVar) -> None:
        path = filedialog.askopenfilename(
            title="Choisir la photo de l’élève",
            filetypes=[("Images", "*.png *.jpg *.jpeg *.webp")],
        )
        if path:
            var.set(path)

    def _toggle_archive(self, dossier: dict[str, Any]) -> None:
        new_state = not dossier["is_archived"]
        ok, updated = execute_with_feedback(
            self,
            self.toast,
            lambda: update_student(dossier["id"], {"is_archived": new_state}, self.actor),
            success_message="Dossier archivé." if new_state else "Dossier restauré.",
        )
        if ok:
            self._selected_dossier = updated
            self.refresh_list()

    def _delete_student(self, dossier: dict[str, Any]) -> None:
        label = f"{dossier['last_name']} {dossier['first_name']} ({dossier['matricule']})"
        if execute_delete_with_force(self, self.toast, label, lambda force: delete_student(dossier["id"], force, self.actor)):
            self._selected_dossier = None
            self.refresh_list()

    def _open_enroll_modal(self, dossier: dict[str, Any]) -> None:
        open_years = [y for y in self._years if y["status"] != "CLOSED"]
        if not open_years:
            self.toast.show("Aucune année scolaire ouverte disponible.", kind="warning")
            return
        modal = ModalWindow(self, f"Inscrire {dossier['last_name']} {dossier['first_name']}", width=440, height=340)
        y_map = {y["name"]: y["id"] for y in open_years}
        y_var = ctk.StringVar(value=next((y["name"] for y in open_years if y["status"] == "ACTIVE"), open_years[0]["name"]))
        c_var = ctk.StringVar(value="")
        c_map: dict[str, int] = {}

        ctk.CTkLabel(modal.body, text="Année scolaire", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        y_menu = ctk.CTkOptionMenu(modal.body, variable=y_var, values=list(y_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"))
        y_menu.pack(fill="x", pady=(0, 8))

        ctk.CTkLabel(modal.body, text="Classe", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        c_menu = ctk.CTkOptionMenu(modal.body, variable=c_var, values=[""], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"))
        c_menu.pack(fill="x", pady=(0, 8))

        date_var = ctk.StringVar(value=date.today().isoformat())
        ctk.CTkLabel(modal.body, text="Date d’inscription", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkEntry(modal.body, textvariable=date_var, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary")).pack(fill="x")

        def load_cls(_v: Any = None) -> None:
            nonlocal c_map
            cls_list = list_classes(academic_year_id=y_map[y_var.get()])
            c_map = {f"{c['name']} ({c['enrolled_count']}/{c['capacity']})": c["id"] for c in cls_list}
            vals = list(c_map.keys()) or ["Aucune classe"]
            c_menu.configure(values=vals)
            c_var.set(vals[0])

        y_menu.configure(command=load_cls)
        load_cls()

        def save() -> None:
            cid = c_map.get(c_var.get())
            if not cid:
                self.toast.show("Aucune classe disponible.", kind="warning")
                return
            ok, _ = execute_with_feedback(
                modal,
                self.toast,
                lambda: enroll_student(dossier["id"], {"academic_year_id": y_map[y_var.get()], "class_id": cid, "enrollment_date": date_var.get()}, self.actor),
                success_message="Inscription enregistrée.",
            )
            if ok:
                self._selected_dossier = get_student_dossier(dossier["id"])
                modal.destroy()
                self.refresh_list()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Inscrire", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _open_edit_enrollment_modal(self, enr: dict[str, Any]) -> None:
        cls_list = list_classes(academic_year_id=enr["academic_year_id"])
        c_map = {c["name"]: c["id"] for c in cls_list}
        modal = ModalWindow(self, f"Modifier l’inscription ({enr['academic_year_name']})", width=400, height=280, scrollable=False)
        c_var = ctk.StringVar(value=enr["class_name"])
        st_var = ctk.StringVar(value=enr["status"])

        ctk.CTkLabel(modal.body, text="Classe", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=c_var, values=list(c_map.keys()), fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x", pady=(0, 8))
        ctk.CTkLabel(modal.body, text="Statut", font=font_body(11, "bold"), text_color=pair("text_secondary")).pack(anchor="w", pady=(4, 2))
        ctk.CTkOptionMenu(modal.body, variable=st_var, values=["ACTIVE", "TRANSFERRED", "WITHDRAWN"], fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary")).pack(fill="x")

        def save() -> None:
            ok, _ = execute_with_feedback(
                modal,
                self.toast,
                lambda: update_enrollment(enr["id"], {"class_id": c_map[c_var.get()], "status": st_var.get()}, self.actor),
                success_message="Inscription mise à jour.",
            )
            if ok:
                self._selected_dossier = get_student_dossier(enr["student_id"])
                modal.destroy()
                self.refresh_list()

        ctk.CTkButton(modal.footer, text="Annuler", width=90, fg_color="transparent", border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=modal.destroy).pack(side="right", padx=(8, 20), pady=12)
        ctk.CTkButton(modal.footer, text="Enregistrer", width=120, fg_color=pair("accent"), text_color="#FFFFFF", command=save).pack(side="right", pady=12)

    def _delete_enrollment(self, enrollment_id: int) -> None:
        if not ConfirmDialog.ask(self, "Supprimer l’inscription", "Retirer cette inscription de l’élève ?", confirm_text="Supprimer", danger=True):
            return
        ok, _ = execute_with_feedback(self, self.toast, lambda: delete_enrollment(enrollment_id, self.actor), success_message="Inscription supprimée.")
        if ok and self._selected_dossier:
            self._selected_dossier = get_student_dossier(self._selected_dossier["id"])
            self.refresh_list()

    def _export_csv(self) -> None:
        dest = filedialog.asksaveasfilename(
            title="Exporter les élèves en CSV",
            defaultextension=".csv",
            initialfile="eleves_academia.csv",
            filetypes=[("Fichier CSV", "*.csv")],
        )
        if not dest:
            return
        yid = self._year_map.get(self.year_var.get())
        cid = self._class_map.get(self.class_var.get())
        content = export_students_csv(search=self.search_var.get(), academic_year_id=yid, class_id=cid, include_archived=self.archived_var.get())
        Path(dest).write_text(content, encoding="utf-8")
        self.toast.show("Export CSV enregistré.", kind="success")

    def _import_csv(self) -> None:
        src = filedialog.askopenfilename(title="Importer des élèves depuis un CSV", filetypes=[("Fichier CSV", "*.csv")])
        if not src:
            return
        content = Path(src).read_text(encoding="utf-8-sig", errors="replace")
        yid = self._year_map.get(self.year_var.get())
        cid = self._class_map.get(self.class_var.get())
        ok, res = execute_with_feedback(
            self,
            self.toast,
            lambda: import_students_from_csv(content, academic_year_id=yid, class_id=cid, actor=self.actor),
        )
        if ok and res:
            self.toast.show(f"Import terminé : {res['imported']} créé(s), {res['failed']} erreur(s).", kind="success" if res["failed"] == 0 else "warning")
            self.refresh_list()
