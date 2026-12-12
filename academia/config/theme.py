"""Tokens visuels, polices système et thèmes Clair / Sombre pour CustomTkinter et ttk.Treeview."""

from __future__ import annotations

import sys
from typing import Any

# Palette institutionnelle Académia (60% neutre, 30% surfaces, 10% accent Indigo)
THEME_TOKENS: dict[str, dict[str, str]] = {
    "light": {
        "bg_canvas": "#F7F6F2",
        "bg_header": "#FAF9F5",
        "bg_card": "#FFFFFF",
        "bg_card_alt": "#F1EFE9",
        "bg_input": "#FFFFFF",
        "bg_hover": "#F0EEE8",
        "border": "#E5E2D9",
        "border_strong": "#CBD5E1",
        "text_primary": "#14181F",
        "text_secondary": "#526071",
        "text_muted": "#64748B",
        "accent": "#4F46E5",
        "accent_hover": "#4338CA",
        "accent_soft": "#EEF2FF",
        "accent_text": "#3730A3",
        "sidebar_bg": "#11151D",
        "sidebar_card": "#1A202C",
        "sidebar_hover": "#1F2633",
        "sidebar_active": "#262D4D",
        "sidebar_text": "#CBD5E1",
        "sidebar_text_active": "#FFFFFF",
        "sidebar_muted": "#64748B",
        "sidebar_border": "#232A38",
        "success": "#16A34A",
        "success_soft": "#DCFCE7",
        "warning": "#D97706",
        "warning_soft": "#FEF3C7",
        "danger": "#DC2626",
        "danger_hover": "#B91C1C",
        "danger_soft": "#FEE2E2",
        "table_row_even": "#FFFFFF",
        "table_row_odd": "#F9F8F5",
        "table_header_bg": "#F1EFE9",
        "table_select_bg": "#E0E7FF",
        "table_select_fg": "#1E1B4B",
    },
    "dark": {
        "bg_canvas": "#0B0E14",
        "bg_header": "#0E1219",
        "bg_card": "#121721",
        "bg_card_alt": "#181F2C",
        "bg_input": "#151B26",
        "bg_hover": "#1C2331",
        "border": "#232B3B",
        "border_strong": "#334155",
        "text_primary": "#F1F5F9",
        "text_secondary": "#94A3B8",
        "text_muted": "#64748B",
        "accent": "#6366F1",
        "accent_hover": "#4F46E5",
        "accent_soft": "#1E1B4B",
        "accent_text": "#C7D2FE",
        "sidebar_bg": "#080B10",
        "sidebar_card": "#111622",
        "sidebar_hover": "#151B28",
        "sidebar_active": "#1E2547",
        "sidebar_text": "#94A3B8",
        "sidebar_text_active": "#FFFFFF",
        "sidebar_muted": "#475569",
        "sidebar_border": "#19202D",
        "success": "#22C55E",
        "success_soft": "#143521",
        "warning": "#F59E0B",
        "warning_soft": "#3D280A",
        "danger": "#EF4444",
        "danger_hover": "#DC2626",
        "danger_soft": "#3E1418",
        "table_row_even": "#121721",
        "table_row_odd": "#161C28",
        "table_header_bg": "#192130",
        "table_select_bg": "#2B326B",
        "table_select_fg": "#F8FAFC",
    },
}


def get_tokens(mode: str = "light") -> dict[str, str]:
    key = "dark" if str(mode).lower() == "dark" else "light"
    return THEME_TOKENS[key]


def pair(token_name: str) -> tuple[str, str]:
    """Retourne un tuple (light_hex, dark_hex) compatible CustomTkinter."""
    return (THEME_TOKENS["light"][token_name], THEME_TOKENS["dark"][token_name])


def resolve_font_families() -> tuple[str, str]:
    """Retourne (police_sans_principale, police_monospace_tabulaire) adaptée à l'OS."""
    if sys.platform == "win32":
        return ("Segoe UI", "Consolas")
    if sys.platform == "darwin":
        return ("SF Pro Display", "SF Mono")
    return ("DejaVu Sans", "DejaVu Sans Mono")


SANS_FONT, MONO_FONT = resolve_font_families()


def font_display(size: int = 20, weight: str = "bold") -> tuple[str, int, str]:
    return (SANS_FONT, size, weight)


def font_body(size: int = 13, weight: str = "normal") -> tuple[str, int, str]:
    return (SANS_FONT, size, weight)


def font_mono(size: int = 12, weight: str = "normal") -> tuple[str, int, str]:
    return (MONO_FONT, size, weight)


def apply_treeview_style(ctk_mode: str = "light") -> None:
    """Synchronise le style ttk.Treeview avec le mode Clair / Sombre CustomTkinter."""
    from tkinter import ttk

    t = get_tokens(ctk_mode)
    style = ttk.Style()
    try:
        style.theme_use("clam")
    except Exception:
        pass

    style.configure(
        "Academia.Treeview",
        background=t["table_row_even"],
        foreground=t["text_primary"],
        fieldbackground=t["table_row_even"],
        bordercolor=t["border"],
        borderwidth=0,
        rowheight=34,
        font=font_body(12),
    )
    style.map(
        "Academia.Treeview",
        background=[("selected", t["table_select_bg"])],
        foreground=[("selected", t["table_select_fg"])],
    )
    style.configure(
        "Academia.Treeview.Heading",
        background=t["table_header_bg"],
        foreground=t["text_secondary"],
        bordercolor=t["border"],
        borderwidth=1,
        relief="flat",
        padding=(8, 7),
        font=font_body(12, "bold"),
    )
    style.map(
        "Academia.Treeview.Heading",
        background=[("active", t["bg_hover"])],
        foreground=[("active", t["text_primary"])],
    )
    style.configure(
        "Academia.Vertical.TScrollbar",
        background=t["bg_card_alt"],
        troughcolor=t["bg_card"],
        bordercolor=t["border"],
        arrowcolor=t["text_secondary"],
        relief="flat",
    )
    style.configure(
        "Academia.Horizontal.TScrollbar",
        background=t["bg_card_alt"],
        troughcolor=t["bg_card"],
        bordercolor=t["border"],
        arrowcolor=t["text_secondary"],
        relief="flat",
    )
