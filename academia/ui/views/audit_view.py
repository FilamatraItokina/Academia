"""Vue 13 : Journal d'audit des opérations sensibles."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_mono, pair
from academia.services.audit_service import list_audit_logs
from academia.ui.components.data_table import DataTable, TableColumn
from academia.ui.components.dialogs import PageHeader


class AuditView(ctk.CTkFrame):
    """Consultation filtrée du journal d'audit local."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.search_var = ctk.StringVar()
        self.action_var = ctk.StringVar(value="Toutes les actions")
        self.entity_var = ctk.StringVar(value="Toutes les entités")

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        PageHeader(outer, "Journal d’audit", "Historique horodaté des actions administratives, pédagogiques et de sécurité.").pack(fill="x", pady=(0, 12))

        fbar = ctk.CTkFrame(outer, fg_color="transparent")
        fbar.pack(fill="x", pady=(0, 10))
        entry = ctk.CTkEntry(fbar, textvariable=self.search_var, placeholder_text="Rechercher e-mail, action, détail...", width=260, height=34, fg_color=pair("bg_input"), border_color=pair("border_strong"), text_color=pair("text_primary"))
        entry.pack(side="left", padx=(0, 8))
        entry.bind("<KeyRelease>", lambda _e: self.refresh())

        self.action_menu = ctk.CTkOptionMenu(fbar, variable=self.action_var, values=["Toutes les actions"], width=190, height=34, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh())
        self.action_menu.pack(side="left", padx=(0, 8))
        self.entity_menu = ctk.CTkOptionMenu(fbar, variable=self.entity_var, values=["Toutes les entités"], width=170, height=34, fg_color=pair("bg_input"), button_color=pair("accent"), text_color=pair("text_primary"), command=lambda _v: self.refresh())
        self.entity_menu.pack(side="left", padx=(0, 8))
        ctk.CTkButton(fbar, text="Actualiser", width=95, height=34, fg_color=pair("bg_card"), border_width=1, border_color=pair("border_strong"), text_color=pair("text_primary"), command=self.refresh).pack(side="left")

        self.table = DataTable(
            outer,
            columns=[
                TableColumn("date_str", "Horodatage", 145, "center", False),
                TableColumn("actor_email", "Utilisateur", 180),
                TableColumn("action", "Action", 190),
                TableColumn("entity_type", "Entité", 120, "center", False),
                TableColumn("entity_id", "ID", 65, "center", False),
                TableColumn("details_preview", "Détails", 280),
            ],
            on_select=self._on_select,
            height=13,
        )
        self.table.pack(fill="both", expand=True, pady=(0, 10))

        self.detail_box = ctk.CTkTextbox(outer, height=96, font=font_mono(11), fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, text_color=pair("text_primary"))
        self.detail_box.pack(fill="x")
        self.detail_box.configure(state="disabled")

        self.refresh()

    def on_theme_changed(self) -> None:
        self.table.refresh_theme()

    def refresh(self) -> None:
        act = "" if self.action_var.get() == "Toutes les actions" else self.action_var.get()
        ent = "" if self.entity_var.get() == "Toutes les entités" else self.entity_var.get()
        res = list_audit_logs(search=self.search_var.get(), action=act, entity_type=ent, limit=200)

        self.action_menu.configure(values=["Toutes les actions", *res["actions"]])
        self.entity_menu.configure(values=["Toutes les entités", *res["entity_types"]])

        rows = []
        for item in res["items"]:
            dt_str = datetime.fromtimestamp(item["created_at"] / 1000.0).strftime("%Y-%m-%d %H:%M:%S")
            det = item.get("details")
            prev = json.dumps(det, ensure_ascii=False) if isinstance(det, dict) else (str(det) if det else "—")
            rows.append({**item, "date_str": dt_str, "details_preview": prev})
        self.table.set_rows(rows)

    def _on_select(self, row: dict[str, Any] | None) -> None:
        self.detail_box.configure(state="normal")
        self.detail_box.delete("1.0", "end")
        if row:
            payload = json.dumps(row.get("details"), indent=2, ensure_ascii=False) if row.get("details") is not None else "Aucun détail complémentaire."
            self.detail_box.insert("1.0", f"[{row['date_str']}] {row['action']} par {row['actor_email']}\n{payload}")
        self.detail_box.configure(state="disabled")
