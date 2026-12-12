"""Tableau ttk.Treeview stylisé, triable et synchronisé avec le thème Clair / Sombre."""

from __future__ import annotations

import tkinter as tk
from dataclasses import dataclass
from tkinter import ttk
from typing import Any, Callable

import customtkinter as ctk

from academia.config.theme import get_tokens, pair


@dataclass(frozen=True)
class TableColumn:
    key: str
    heading: str
    width: int = 120
    anchor: str = "w"
    stretch: bool = True


class DataTable(ctk.CTkFrame):
    """Tableau structuré haute densité avec tri par colonne et zebra striping."""

    def __init__(
        self,
        parent: Any,
        columns: list[TableColumn],
        *,
        on_select: Callable[[dict[str, Any] | None], None] | None = None,
        on_double_click: Callable[[dict[str, Any]], None] | None = None,
        height: int = 12,
    ) -> None:
        super().__init__(
            parent,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        self.columns = columns
        self.on_select = on_select
        self.on_double_click = on_double_click
        self._rows_by_iid: dict[str, dict[str, Any]] = {}
        self._sort_reverse: dict[str, bool] = {}

        inner = ctk.CTkFrame(self, fg_color="transparent")
        inner.pack(fill="both", expand=True, padx=2, pady=2)
        inner.grid_rowconfigure(0, weight=1)
        inner.grid_columnconfigure(0, weight=1)

        col_ids = [c.key for c in columns]
        self.tree = ttk.Treeview(
            inner,
            columns=col_ids,
            show="headings",
            selectmode="browse",
            style="Academia.Treeview",
            height=height,
        )
        self.v_scroll = ttk.Scrollbar(
            inner,
            orient="vertical",
            command=self.tree.yview,
            style="Academia.Vertical.TScrollbar",
        )
        self.h_scroll = ttk.Scrollbar(
            inner,
            orient="horizontal",
            command=self.tree.xview,
            style="Academia.Horizontal.TScrollbar",
        )
        self.tree.configure(yscrollcommand=self.v_scroll.set, xscrollcommand=self.h_scroll.set)

        for col in columns:
            self.tree.heading(
                col.key,
                text=col.heading,
                anchor=col.anchor,
                command=lambda k=col.key: self._sort_by_column(k),
            )
            self.tree.column(
                col.key,
                width=col.width,
                minwidth=max(50, int(col.width * 0.6)),
                anchor=col.anchor,
                stretch=col.stretch,
            )

        self.tree.grid(row=0, column=0, sticky="nsew")
        self.v_scroll.grid(row=0, column=1, sticky="ns")
        self.h_scroll.grid(row=1, column=0, sticky="ew")

        self.tree.bind("<<TreeviewSelect>>", self._handle_select)
        self.tree.bind("<Double-1>", self._handle_double_click)
        self.refresh_theme()

    def refresh_theme(self) -> None:
        mode = ctk.get_appearance_mode().lower()
        t = get_tokens(mode)
        self.tree.tag_configure("even", background=t["table_row_even"], foreground=t["text_primary"])
        self.tree.tag_configure("odd", background=t["table_row_odd"], foreground=t["text_primary"])
        self.tree.tag_configure("warn", background=t["warning_soft"], foreground=t["text_primary"])
        self.tree.tag_configure("danger", background=t["danger_soft"], foreground=t["danger"])

    def set_rows(
        self,
        rows: list[dict[str, Any]],
        *,
        row_tag_fn: Callable[[dict[str, Any], int], str] | None = None,
    ) -> None:
        for iid in self.tree.get_children():
            self.tree.delete(iid)
        self._rows_by_iid.clear()

        for idx, row in enumerate(rows):
            iid = f"r_{idx}"
            values = [row.get(c.key, "") if row.get(c.key) is not None else "" for c in self.columns]
            tag = row_tag_fn(row, idx) if row_tag_fn else ("even" if idx % 2 == 0 else "odd")
            self.tree.insert("", tk.END, iid=iid, values=values, tags=(tag,))
            self._rows_by_iid[iid] = row
        self.refresh_theme()

    def selected_row(self) -> dict[str, Any] | None:
        sel = self.tree.selection()
        if not sel:
            return None
        return self._rows_by_iid.get(sel[0])

    def _handle_select(self, _event: Any) -> None:
        if self.on_select:
            self.on_select(self.selected_row())

    def _handle_double_click(self, _event: Any) -> None:
        row = self.selected_row()
        if row is not None and self.on_double_click:
            self.on_double_click(row)

    def _sort_by_column(self, col_key: str) -> None:
        reverse = self._sort_reverse.get(col_key, False)
        items = list(self._rows_by_iid.values())

        def sort_key(item: dict[str, Any]) -> tuple[int, Any]:
            val = item.get(col_key, "")
            if val is None or val == "":
                return (1, "")
            try:
                num = float(str(val).replace(",", ".").replace("/20", "").strip())
                return (0, num)
            except ValueError:
                return (0, str(val).lower())

        items.sort(key=sort_key, reverse=reverse)
        self._sort_reverse[col_key] = not reverse
        self.set_rows(items)
