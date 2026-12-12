"""Fenêtre principale CustomTkinter d'Académia Desktop."""

from __future__ import annotations

import tkinter as tk
from typing import Any

import customtkinter as ctk

from academia.config.paths import get_asset_path
from academia.config.theme import apply_treeview_style
from academia.core.session import ActorContext, load_ui_preferences, save_ui_preferences
from academia.db.connection import init_database
from academia.services.auth_service import needs_initial_setup
from academia.ui.components.dialogs import ToastManager
from academia.ui.shell import AppShellFrame
from academia.ui.views.auth_views import FirstRunSetupFrame, LoginFrame


class AcademiaApp(ctk.CTk):
    """Application bureautique Académia — Gestion Scolaire."""

    def __init__(self) -> None:
        super().__init__()
        init_database()

        prefs = load_ui_preferences()
        initial_mode = "dark" if prefs.get("appearance_mode") == "dark" else "light"
        ctk.set_appearance_mode(initial_mode)
        ctk.set_default_color_theme("blue")

        self.title("Académia — Gestion Scolaire")
        self.geometry("1360x820")
        self.minsize(1160, 720)
        self._apply_window_icon()
        apply_treeview_style(initial_mode)

        self.toast = ToastManager(self)
        self._active_frame: Any = None
        self._show_initial_screen()

    def _apply_window_icon(self) -> None:
        try:
            png_path = get_asset_path("icons", "icon.png")
            if png_path.exists():
                icon_img = tk.PhotoImage(file=str(png_path))
                self.iconphoto(True, icon_img)
                self._icon_ref = icon_img
        except Exception:
            pass

    def toggle_theme(self) -> None:
        current = ctk.get_appearance_mode().lower()
        next_mode = "light" if current == "dark" else "dark"
        ctk.set_appearance_mode(next_mode)
        apply_treeview_style(next_mode)
        save_ui_preferences({"appearance_mode": next_mode})

    def _clear_active_frame(self) -> None:
        if self._active_frame is not None:
            try:
                self._active_frame.destroy()
            except Exception:
                pass
            self._active_frame = None

    def _show_initial_screen(self) -> None:
        self._clear_active_frame()
        if needs_initial_setup():
            frame = FirstRunSetupFrame(
                self,
                on_authenticated=self._on_authenticated,
                on_toggle_theme=self.toggle_theme,
            )
        else:
            frame = LoginFrame(
                self,
                on_authenticated=self._on_authenticated,
                on_toggle_theme=self.toggle_theme,
            )
        frame.pack(fill="both", expand=True)
        self._active_frame = frame

    def _on_authenticated(self, actor: ActorContext) -> None:
        self._clear_active_frame()
        shell = AppShellFrame(
            self,
            actor=actor,
            toast=self.toast,
            on_logout=self._show_initial_screen,
            on_toggle_theme=self.toggle_theme,
        )
        shell.pack(fill="both", expand=True)
        self._active_frame = shell


def run_gui() -> int:
    app = AcademiaApp()
    app.mainloop()
    return 0
