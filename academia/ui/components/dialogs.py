"""Composants de dialogue, cartes KPI, notifications Toast et états vides."""

from __future__ import annotations

from typing import Any, Callable

import customtkinter as ctk

from academia.config.theme import font_body, font_display, font_mono, get_tokens, pair
from academia.core.errors import ConflictError, DomainError


class ToastManager:
    """Gestionnaire de notifications flottantes non bloquantes."""

    def __init__(self, root: ctk.CTk) -> None:
        self.root = root
        self._active: list[ctk.CTkFrame] = []

    def show(self, message: str, kind: str = "info", duration_ms: int = 3800) -> None:
        palette = {
            "success": (("#16A34A", "#22C55E"), ("#DCFCE7", "#143521")),
            "error": (("#DC2626", "#EF4444"), ("#FEE2E2", "#3E1418")),
            "warning": (("#D97706", "#F59E0B"), ("#FEF3C7", "#3D280A")),
            "info": (pair("accent"), pair("accent_soft")),
        }
        accent_c, bg_c = palette.get(kind, palette["info"])

        toast = ctk.CTkFrame(
            self.root,
            fg_color=bg_c,
            border_color=accent_c,
            border_width=1,
            corner_radius=8,
        )
        inner = ctk.CTkFrame(toast, fg_color="transparent")
        inner.pack(fill="both", expand=True, padx=14, pady=10)

        bar = ctk.CTkFrame(inner, width=4, fg_color=accent_c, corner_radius=2)
        bar.pack(side="left", fill="y", padx=(0, 10))

        lbl = ctk.CTkLabel(
            inner,
            text=message,
            font=font_body(12, "bold"),
            text_color=pair("text_primary"),
            wraplength=340,
            justify="left",
        )
        lbl.pack(side="left", fill="x", expand=True)

        close_btn = ctk.CTkButton(
            inner,
            text="✕",
            width=24,
            height=24,
            fg_color="transparent",
            hover_color=pair("bg_hover"),
            text_color=pair("text_secondary"),
            font=font_body(11, "bold"),
            command=lambda t=toast: self._dismiss(t),
        )
        close_btn.pack(side="right", padx=(8, 0))

        self._active.append(toast)
        self._relayout()
        self.root.after(duration_ms, lambda t=toast: self._dismiss(t))

    def _dismiss(self, toast: ctk.CTkFrame) -> None:
        if toast in self._active:
            self._active.remove(toast)
        try:
            if toast.winfo_exists():
                toast.destroy()
        except Exception:
            pass
        self._relayout()

    def _relayout(self) -> None:
        offset_y = 20
        for t in reversed(self._active):
            try:
                if t.winfo_exists():
                    t.place(relx=1.0, rely=1.0, x=-20, y=-offset_y, anchor="se")
                    t.lift()
                    offset_y += 66
            except Exception:
                pass


class ModalWindow(ctk.CTkToplevel):
    """Fenêtre modale centrée avec en-tête épuré et gestion du focus."""

    def __init__(
        self,
        parent: Any,
        title: str,
        *,
        width: int = 560,
        height: int = 520,
        scrollable: bool = True,
    ) -> None:
        super().__init__(parent)
        self.title(title)
        self.configure(fg_color=pair("bg_card"))
        self.resizable(True, True)
        self.transient(parent.winfo_toplevel())
        self.bind("<Escape>", lambda _e: self.destroy())

        # Centrage par rapport à la fenêtre parente
        top = parent.winfo_toplevel()
        top.update_idletasks()
        px = top.winfo_rootx() + max(0, (top.winfo_width() - width) // 2)
        py = top.winfo_rooty() + max(0, (top.winfo_height() - height) // 2)
        self.geometry(f"{width}x{height}+{px}+{py}")

        header = ctk.CTkFrame(self, fg_color=pair("bg_header"), corner_radius=0)
        header.pack(fill="x")
        ctk.CTkLabel(
            header,
            text=title,
            font=font_display(16, "bold"),
            text_color=pair("text_primary"),
        ).pack(side="left", padx=20, pady=14)
        ctk.CTkButton(
            header,
            text="✕",
            width=30,
            height=30,
            fg_color="transparent",
            hover_color=pair("bg_hover"),
            text_color=pair("text_secondary"),
            command=self.destroy,
        ).pack(side="right", padx=14, pady=10)

        ctk.CTkFrame(self, height=1, fg_color=pair("border")).pack(fill="x")

        if scrollable:
            self.body = ctk.CTkScrollableFrame(self, fg_color="transparent")
        else:
            self.body = ctk.CTkFrame(self, fg_color="transparent")
        self.body.pack(fill="both", expand=True, padx=20, pady=14)

        ctk.CTkFrame(self, height=1, fg_color=pair("border")).pack(fill="x")
        self.footer = ctk.CTkFrame(self, fg_color=pair("bg_header"), corner_radius=0)
        self.footer.pack(fill="x")

        self.after(40, self._focus_modal)

    def _focus_modal(self) -> None:
        try:
            self.lift()
            self.focus_set()
            self.grab_set()
        except Exception:
            pass


class ConfirmDialog(ModalWindow):
    """Dialogue de confirmation explicite (standard ou destructif)."""

    def __init__(
        self,
        parent: Any,
        title: str,
        message: str,
        *,
        confirm_text: str = "Confirmer",
        cancel_text: str = "Annuler",
        danger: bool = False,
    ) -> None:
        super().__init__(parent, title, width=460, height=230, scrollable=False)
        self.confirmed = False

        ctk.CTkLabel(
            self.body,
            text=message,
            font=font_body(13),
            text_color=pair("text_primary"),
            wraplength=410,
            justify="left",
        ).pack(anchor="w", pady=(8, 4))

        btn_cancel = ctk.CTkButton(
            self.footer,
            text=cancel_text,
            width=110,
            height=34,
            fg_color="transparent",
            border_width=1,
            border_color=pair("border_strong"),
            text_color=pair("text_primary"),
            hover_color=pair("bg_hover"),
            command=self._on_cancel,
        )
        btn_cancel.pack(side="right", padx=(8, 20), pady=12)

        btn_confirm = ctk.CTkButton(
            self.footer,
            text=confirm_text,
            width=140,
            height=34,
            fg_color=pair("danger") if danger else pair("accent"),
            hover_color=pair("danger_hover") if danger else pair("accent_hover"),
            text_color="#FFFFFF",
            font=font_body(13, "bold"),
            command=self._on_confirm,
        )
        btn_confirm.pack(side="right", pady=12)

    def _on_confirm(self) -> None:
        self.confirmed = True
        self.destroy()

    def _on_cancel(self) -> None:
        self.confirmed = False
        self.destroy()

    @classmethod
    def ask(
        cls,
        parent: Any,
        title: str,
        message: str,
        *,
        confirm_text: str = "Confirmer",
        danger: bool = False,
    ) -> bool:
        dlg = cls(parent, title, message, confirm_text=confirm_text, danger=danger)
        parent.winfo_toplevel().wait_window(dlg)
        return dlg.confirmed


def execute_with_feedback(
    parent: Any,
    toast: ToastManager,
    action_fn: Callable[[], Any],
    *,
    success_message: str | None = None,
) -> tuple[bool, Any]:
    """Exécute un appel service en interceptant les exceptions métier proprement."""
    try:
        res = action_fn()
        if success_message:
            toast.show(success_message, kind="success")
        return True, res
    except DomainError as exc:
        toast.show(str(exc), kind="error", duration_ms=5200)
        return False, None
    except Exception as exc:
        toast.show(f"Erreur inattendue : {exc}", kind="error", duration_ms=5200)
        return False, None


def execute_delete_with_force(
    parent: Any,
    toast: ToastManager,
    item_label: str,
    delete_fn: Callable[[bool], None],
) -> bool:
    """Suppression sécurisée : demande confirmation, puis propose suppression forcée si conflit lié."""
    if not ConfirmDialog.ask(
        parent,
        "Confirmer la suppression",
        f"Voulez-vous vraiment supprimer « {item_label} » ?",
        confirm_text="Supprimer",
        danger=True,
    ):
        return False
    try:
        delete_fn(False)
        toast.show(f"« {item_label} » supprimé.", kind="success")
        return True
    except ConflictError as exc:
        if "Confirmez la suppression complète" in str(exc) or "liées" in str(exc):
            if ConfirmDialog.ask(
                parent,
                "Données liées détectées",
                f"{exc}\n\nSouhaitez-vous forcer la suppression complète ?",
                confirm_text="Forcer la suppression",
                danger=True,
            ):
                ok, _ = execute_with_feedback(
                    parent,
                    toast,
                    lambda: delete_fn(True),
                    success_message=f"« {item_label} » et ses données liées ont été supprimés.",
                )
                return ok
            return False
        toast.show(str(exc), kind="error", duration_ms=5200)
        return False
    except DomainError as exc:
        toast.show(str(exc), kind="error", duration_ms=5200)
        return False


class KpiCard(ctk.CTkFrame):
    """Carte indicateur architecturale (bordure 1px, nombre tabulaire monospace)."""

    def __init__(
        self,
        parent: Any,
        title: str,
        value: str = "0",
        subtitle: str = "",
        accent_token: str = "accent",
    ) -> None:
        super().__init__(
            parent,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        top = ctk.CTkFrame(self, fg_color="transparent")
        top.pack(fill="x", padx=16, pady=(14, 4))

        dot = ctk.CTkFrame(top, width=8, height=8, fg_color=pair(accent_token), corner_radius=4)
        dot.pack(side="left", padx=(0, 8))
        ctk.CTkLabel(
            top,
            text=title,
            font=font_body(12, "bold"),
            text_color=pair("text_secondary"),
        ).pack(side="left")

        self.value_label = ctk.CTkLabel(
            self,
            text=value,
            font=(font_mono(24, "bold")[0], 24, "bold"),
            text_color=pair("text_primary"),
        )
        self.value_label.pack(anchor="w", padx=16, pady=(2, 2))

        self.sub_label = ctk.CTkLabel(
            self,
            text=subtitle,
            font=font_body(11),
            text_color=pair("text_muted"),
        )
        self.sub_label.pack(anchor="w", padx=16, pady=(0, 14))

    def set_data(self, value: str, subtitle: str | None = None) -> None:
        self.value_label.configure(text=value)
        if subtitle is not None:
            self.sub_label.configure(text=subtitle)


class PageHeader(ctk.CTkFrame):
    """En-tête uniforme de vue : titre, sous-titre contextuel et zone d'actions à droite."""

    def __init__(self, parent: Any, title: str, subtitle: str = "") -> None:
        super().__init__(parent, fg_color="transparent")
        left = ctk.CTkFrame(self, fg_color="transparent")
        left.pack(side="left", fill="x", expand=True)

        ctk.CTkLabel(
            left,
            text=title,
            font=font_display(21, "bold"),
            text_color=pair("text_primary"),
        ).pack(anchor="w")
        if subtitle:
            self.subtitle_lbl = ctk.CTkLabel(
                left,
                text=subtitle,
                font=font_body(12),
                text_color=pair("text_secondary"),
            )
            self.subtitle_lbl.pack(anchor="w", pady=(2, 0))
        else:
            self.subtitle_lbl = None

        self.actions = ctk.CTkFrame(self, fg_color="transparent")
        self.actions.pack(side="right", anchor="center")


class EmptyState(ctk.CTkFrame):
    """État vide structuré avec libellé explicite."""

    def __init__(
        self,
        parent: Any,
        title: str,
        description: str,
        *,
        action_text: str | None = None,
        action_command: Callable[[], None] | None = None,
    ) -> None:
        super().__init__(
            parent,
            fg_color=pair("bg_card"),
            border_color=pair("border"),
            border_width=1,
            corner_radius=10,
        )
        box = ctk.CTkFrame(self, fg_color="transparent")
        box.pack(expand=True, padx=28, pady=36)
        ctk.CTkLabel(
            box,
            text=title,
            font=font_display(15, "bold"),
            text_color=pair("text_primary"),
        ).pack()
        ctk.CTkLabel(
            box,
            text=description,
            font=font_body(12),
            text_color=pair("text_secondary"),
            wraplength=420,
            justify="center",
        ).pack(pady=(6, 12))
        if action_text and action_command:
            ctk.CTkButton(
                box,
                text=action_text,
                height=34,
                fg_color=pair("accent"),
                hover_color=pair("accent_hover"),
                text_color="#FFFFFF",
                font=font_body(12, "bold"),
                command=action_command,
            ).pack()
