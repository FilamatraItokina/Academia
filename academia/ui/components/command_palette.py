"""Palette de commande globale (Ctrl+K / Cmd+K) pour la navigation et recherche rapide."""

from __future__ import annotations

from typing import Any, Callable

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.services.search_service import global_quick_search
from academia.ui.components.dialogs import ModalWindow


class CommandPaletteModal(ModalWindow):
    """Recherche rapide à travers les modules, élèves, enseignants et classes."""

    def __init__(
        self,
        parent: Any,
        nav_items: list[dict[str, str]],
        on_navigate: Callable[[str, dict[str, Any] | None], None],
    ) -> None:
        super().__init__(parent, "Recherche rapide (Ctrl+K)", width=600, height=440, scrollable=False)
        self.nav_items = nav_items
        self.on_navigate = on_navigate
        self._results: list[dict[str, Any]] = []
        self._selected_idx = 0

        self.search_var = ctk.StringVar()
        self.entry = ctk.CTkEntry(
            self.body,
            textvariable=self.search_var,
            placeholder_text="Rechercher un élève, un enseignant, une classe ou un module...",
            height=40,
            font=font_body(13),
            fg_color=pair("bg_input"),
            border_color=pair("accent"),
        )
        self.entry.pack(fill="x", pady=(2, 10))
        self.entry.bind("<KeyRelease>", lambda _e: self._refresh_results())
        self.entry.bind("<Down>", self._move_down)
        self.entry.bind("<Up>", self._move_up)
        self.entry.bind("<Return>", self._activate_selected)

        self.list_frame = ctk.CTkScrollableFrame(self.body, fg_color="transparent")
        self.list_frame.pack(fill="both", expand=True)

        ctk.CTkLabel(
            self.footer,
            text="↑ ↓ Naviguer   ·   Entrée Ouvrir   ·   Échap Fermer",
            font=font_body(11),
            text_color=pair("text_muted"),
        ).pack(side="left", padx=20, pady=10)

        self._refresh_results()
        self.after(60, self.entry.focus_set)

    def _refresh_results(self) -> None:
        q = self.search_var.get().strip().lower()
        entries: list[dict[str, Any]] = []

        for item in self.nav_items:
            if not q or q in item["label"].lower() or q in item["section"].lower():
                entries.append(
                    {
                        "kind": "Module",
                        "title": item["label"],
                        "subtitle": item["section"],
                        "route": item["key"],
                        "context": None,
                    }
                )

        if len(q) >= 2:
            found = global_quick_search(q, limit_per_group=5)
            for st in found["students"]:
                entries.append(
                    {
                        "kind": "Élève",
                        "title": f"{st['last_name']} {st['first_name']}",
                        "subtitle": f"{st['matricule']} · {st.get('class_name') or 'Non inscrit'}",
                        "route": "students",
                        "context": {"student_id": st["id"]},
                    }
                )
            for tc in found["teachers"]:
                entries.append(
                    {
                        "kind": "Enseignant",
                        "title": f"{tc['last_name']} {tc['first_name']}",
                        "subtitle": f"{tc['employee_code']} · {tc['specialty']}",
                        "route": "teachers",
                        "context": {"teacher_id": tc["id"]},
                    }
                )
            for cl in found["classes"]:
                entries.append(
                    {
                        "kind": "Classe",
                        "title": cl["name"],
                        "subtitle": f"{cl['level_name']} · {cl['academic_year_name']}",
                        "route": "classes",
                        "context": {"class_id": cl["id"]},
                    }
                )

        self._results = entries[:16]
        self._selected_idx = 0
        self._render_list()

    def _render_list(self) -> None:
        for w in self.list_frame.winfo_children():
            w.destroy()
        if not self._results:
            ctk.CTkLabel(
                self.list_frame,
                text="Aucun résultat correspondant.",
                font=font_body(12),
                text_color=pair("text_muted"),
            ).pack(pady=24)
            return

        for idx, res in enumerate(self._results):
            is_sel = idx == self._selected_idx
            row_btn = ctk.CTkButton(
                self.list_frame,
                text=f"[{res['kind']}]  {res['title']}  —  {res['subtitle']}",
                anchor="w",
                height=36,
                corner_radius=6,
                fg_color=pair("accent_soft") if is_sel else "transparent",
                hover_color=pair("bg_hover"),
                text_color=pair("accent_text") if is_sel else pair("text_primary"),
                font=font_body(12, "bold" if is_sel else "normal"),
                command=lambda r=res: self._trigger(r),
            )
            row_btn.pack(fill="x", pady=2)

    def _move_down(self, _event: Any) -> str:
        if self._results:
            self._selected_idx = min(len(self._results) - 1, self._selected_idx + 1)
            self._render_list()
        return "break"

    def _move_up(self, _event: Any) -> str:
        if self._results:
            self._selected_idx = max(0, self._selected_idx - 1)
            self._render_list()
        return "break"

    def _activate_selected(self, _event: Any) -> str:
        if self._results:
            self._trigger(self._results[self._selected_idx])
        return "break"

    def _trigger(self, res: dict[str, Any]) -> None:
        route = res["route"]
        ctx = res["context"]
        self.destroy()
        self.on_navigate(route, ctx)
