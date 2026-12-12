"""Vue 12 : Rôles système et matrice granulaire des 32 permissions."""

from __future__ import annotations

from typing import Any

import customtkinter as ctk

from academia.config.theme import font_body, font_display, pair
from academia.services.user_service import list_permissions, list_roles, update_role_permissions
from academia.ui.components.dialogs import PageHeader, execute_with_feedback


class RolesView(ctk.CTkFrame):
    """Matrice interactive des permissions par rôle."""

    def __init__(self, parent: Any, shell: Any, context: dict[str, Any] | None = None) -> None:
        super().__init__(parent, fg_color=pair("bg_canvas"), corner_radius=0)
        self.shell = shell
        self.actor = shell.actor
        self.toast = shell.toast
        self.can_manage = self.actor.has_permission("roles:manage")

        self._roles: list[dict[str, Any]] = []
        self._perms: list[dict[str, Any]] = []
        self._selected_role: dict[str, Any] | None = None
        self._perm_vars: dict[str, ctk.BooleanVar] = {}

        outer = ctk.CTkFrame(self, fg_color="transparent")
        outer.pack(fill="both", expand=True, padx=22, pady=18)

        hdr = PageHeader(outer, "Rôles & Permissions", "Consultez et ajustez les droits d’accès par rôle métier.")
        hdr.pack(fill="x", pady=(0, 12))
        if self.can_manage:
            ctk.CTkButton(hdr.actions, text="Enregistrer la matrice", height=34, fg_color=pair("accent"), text_color="#FFFFFF", font=font_body(12, "bold"), command=self._save_matrix).pack(side="left")

        grid = ctk.CTkFrame(outer, fg_color="transparent")
        grid.pack(fill="both", expand=True)
        grid.grid_columnconfigure(0, weight=1)
        grid.grid_columnconfigure(1, weight=2)
        grid.grid_rowconfigure(0, weight=1)

        self.roles_scroll = ctk.CTkScrollableFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        self.roles_scroll.grid(row=0, column=0, sticky="nsew", padx=(0, 10))

        self.perms_scroll = ctk.CTkScrollableFrame(grid, fg_color=pair("bg_card"), border_color=pair("border"), border_width=1, corner_radius=10)
        self.perms_scroll.grid(row=0, column=1, sticky="nsew")

        self.refresh()

    def on_theme_changed(self) -> None:
        pass

    def refresh(self) -> None:
        prev_id = self._selected_role["id"] if self._selected_role else None
        self._roles = list_roles()
        self._perms = list_permissions()
        if prev_id:
            self._selected_role = next((r for r in self._roles if r["id"] == prev_id), None)
        if not self._selected_role and self._roles:
            self._selected_role = self._roles[0]
        self._render_roles()
        self._render_permissions()

    def _render_roles(self) -> None:
        for w in self.roles_scroll.winfo_children():
            w.destroy()
        ctk.CTkLabel(self.roles_scroll, text="Rôles système", font=font_display(14, "bold"), text_color=pair("text_primary")).pack(anchor="w", padx=12, pady=(10, 8))
        for r in self._roles:
            is_sel = self._selected_role is not None and r["id"] == self._selected_role["id"]
            card = ctk.CTkButton(
                self.roles_scroll,
                text=f"{r['name']} ({len(r['permissions'])} perm.)\n{r['description']}",
                anchor="w",
                height=58,
                fg_color=pair("accent_soft") if is_sel else pair("bg_card_alt"),
                hover_color=pair("bg_hover"),
                text_color=pair("accent_text") if is_sel else pair("text_primary"),
                font=font_body(12, "bold" if is_sel else "normal"),
                command=lambda role=r: self._select_role(role),
            )
            card.pack(fill="x", padx=10, pady=4)

    def _select_role(self, role: dict[str, Any]) -> None:
        self._selected_role = role
        self._render_roles()
        self._render_permissions()

    def _render_permissions(self) -> None:
        for w in self.perms_scroll.winfo_children():
            w.destroy()
        self._perm_vars.clear()
        role = self._selected_role
        if not role:
            return
        ctk.CTkLabel(self.perms_scroll, text=f"Permissions — {role['name']} ({role['code']})", font=font_display(15, "bold"), text_color=pair("text_primary")).pack(anchor="w", padx=14, pady=(12, 8))

        active_set = set(role["permissions"])
        grouped: dict[str, list[dict[str, Any]]] = {}
        for p in self._perms:
            grouped.setdefault(p["module"], []).append(p)

        for mod, plist in grouped.items():
            box = ctk.CTkFrame(self.perms_scroll, fg_color=pair("bg_card_alt"), corner_radius=8)
            box.pack(fill="x", padx=12, pady=5)
            ctk.CTkLabel(box, text=mod.upper(), font=font_body(11, "bold"), text_color=pair("accent")).pack(anchor="w", padx=12, pady=(8, 4))
            for p in plist:
                v = ctk.BooleanVar(value=p["code"] in active_set)
                self._perm_vars[p["code"]] = v
                cb = ctk.CTkCheckBox(
                    box,
                    text=f"{p['code']} — {p['description']}",
                    variable=v,
                    fg_color=pair("accent"),
                    text_color=pair("text_primary"),
                    state="normal" if self.can_manage else "disabled",
                )
                cb.pack(anchor="w", padx=12, pady=3)
            ctk.CTkFrame(box, height=6, fg_color="transparent").pack()

    def _save_matrix(self) -> None:
        if not self._selected_role:
            return
        codes = [c for c, v in self._perm_vars.items() if v.get()]
        ok, _ = execute_with_feedback(
            self,
            self.toast,
            lambda: update_role_permissions(self._selected_role["id"], codes, self.actor),
            success_message=f"Permissions de « {self._selected_role['name']} » mises à jour.",
        )
        if ok:
            self.shell.reload_actor()
            self.refresh()
