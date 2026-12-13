"""Lanceur bureautique natif Tkinter (+ serveur local SQLite et ouverture navigateur hors ligne)."""

from __future__ import annotations

import os
import sys
import time
import webbrowser
from pathlib import Path
from typing import Any

from academia.config.paths import get_asset_path, get_backups_dir, get_database_path
from academia.config.theme import MONO_FONT, SANS_FONT, get_tokens
from academia.db.connection import backup_database_file, restore_database_file
from academia.db.seed_demo import seed_demo_data
from academia.services.settings_service import get_database_stats, get_school_settings
from academia.web_server import AcademiaLocalServer


def format_size_bytes(size_bytes: int) -> str:
    size = float(max(0, size_bytes))
    for unit in ("o", "Ko", "Mo", "Go"):
        if size < 1024.0 or unit == "Go":
            return f"{int(size)} {unit}" if unit == "o" else f"{size:.1f} {unit}"
        size /= 1024.0
    return f"{size_bytes} o"


class AcademiaDesktopController:
    """Contrôleur métier du lanceur Tkinter, testable sans affichage graphique."""

    def __init__(self, server: AcademiaLocalServer) -> None:
        self.server = server

    def get_status_snapshot(self) -> dict[str, Any]:
        stats = get_database_stats(self.server.db_path)
        school = get_school_settings(self.server.db_path)
        return {
            "url": self.server.base_url,
            "port": self.server.port,
            "db_path": stats["db_path"],
            "size_bytes": stats["size_bytes"],
            "size_label": format_size_bytes(stats["size_bytes"]),
            "counts": stats["counts"],
            "school_name": school.get("school_name") or "Académia",
        }

    def open_in_browser(self) -> str:
        url = self.server.base_url
        webbrowser.open(url)
        return url

    def backup_database(self, destination: Path | str) -> Path:
        return backup_database_file(destination, self.server.db_path)

    def restore_database(self, source: Path | str) -> Path:
        target = restore_database_file(source, self.server.db_path)
        with self.server._sessions_lock:
            self.server._sessions.clear()
        return target

    def switch_database(self, new_db_path: Path | str) -> Path:
        resolved = self.server.switch_database(new_db_path)
        os.environ["ACADEMIA_DB_PATH"] = str(resolved)
        return resolved

    def seed_demo(self) -> dict[str, Any]:
        return seed_demo_data(self.server.db_path)


def _run_headless_browser_loop(server: AcademiaLocalServer, open_browser: bool = True) -> int:
    url = server.base_url
    print(f"Académia (mode navigateur hors ligne) disponible sur : {url}")
    print(f"Base SQLite active : {server.db_path or get_database_path()}")
    if open_browser:
        webbrowser.open(url)
    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        server.stop()
        return 0


def launch_tkinter_control_window(
    controller: AcademiaDesktopController,
    auto_open_browser: bool = True,
) -> int:
    """Affiche la fenêtre de contrôle Tkinter et ouvre l'interface HTML/CSS/JS dans le navigateur."""
    try:
        import tkinter as tk
        from tkinter import filedialog, messagebox
    except ImportError as exc:
        print(
            "Tkinter n'est pas disponible dans cet environnement Python "
            f"({exc}). Bascule en mode navigateur local."
        )
        return _run_headless_browser_loop(controller.server, open_browser=auto_open_browser)

    try:
        root = tk.Tk()
    except tk.TclError as exc:
        print(
            "Aucun affichage graphique disponible pour Tkinter "
            f"({exc}). Bascule en mode navigateur local."
        )
        return _run_headless_browser_loop(controller.server, open_browser=auto_open_browser)

    t = get_tokens("light")
    slate_bg = t["sidebar_bg"]
    slate_card = t["sidebar_card"]
    canvas_bg = "#F8FAFC"
    card_bg = "#FFFFFF"
    border_col = "#E2E8F0"
    accent = "#4F46E5"
    accent_hover = "#4338CA"

    root.title("Académia — Gestion Scolaire (Hors ligne)")
    root.configure(bg=canvas_bg)
    root.geometry("580x520")
    root.minsize(520, 480)

    icon_png = get_asset_path("icons", "icon.png")
    if icon_png.exists():
        try:
            photo = tk.PhotoImage(file=str(icon_png))
            root.iconphoto(True, photo)
            root._academia_icon = photo  # type: ignore[attr-defined]
        except Exception:
            pass

    if sys.platform == "win32":
        icon_ico = get_asset_path("icons", "icon.ico")
        if icon_ico.exists():
            try:
                root.iconbitmap(str(icon_ico))
            except Exception:
                pass

    # En-tête sombre ardoise cohérent avec la barre latérale web
    header = tk.Frame(root, bg=slate_bg, padx=20, pady=16)
    header.pack(fill="x")

    brand_row = tk.Frame(header, bg=slate_bg)
    brand_row.pack(fill="x")

    badge = tk.Label(
        brand_row,
        text="A",
        bg=accent,
        fg="#FFFFFF",
        font=(SANS_FONT, 14, "bold"),
        width=3,
        pady=4,
    )
    badge.pack(side="left")

    title_col = tk.Frame(brand_row, bg=slate_bg, padx=12)
    title_col.pack(side="left", fill="x", expand=True)

    school_var = tk.StringVar(value="Académia — Gestion Scolaire")
    tk.Label(
        title_col,
        textvariable=school_var,
        bg=slate_bg,
        fg="#F8FAFC",
        font=(SANS_FONT, 13, "bold"),
        anchor="w",
    ).pack(fill="x")
    tk.Label(
        title_col,
        text="Serveur local HTML/CSS/JS & SQLite · 100 % hors ligne",
        bg=slate_bg,
        fg="#94A3B8",
        font=(SANS_FONT, 9),
        anchor="w",
    ).pack(fill="x")

    status_pill = tk.Label(
        brand_row,
        text="● Actif",
        bg=slate_card,
        fg="#4ADE80",
        font=(SANS_FONT, 9, "bold"),
        padx=10,
        pady=4,
    )
    status_pill.pack(side="right")

    body = tk.Frame(root, bg=canvas_bg, padx=20, pady=16)
    body.pack(fill="both", expand=True)

    # Carte 1 : Accès navigateur hors ligne
    web_card = tk.Frame(
        body,
        bg=card_bg,
        highlightbackground=border_col,
        highlightthickness=1,
        padx=16,
        pady=14,
    )
    web_card.pack(fill="x", pady=(0, 12))

    tk.Label(
        web_card,
        text="Interface Web Hors Ligne",
        bg=card_bg,
        fg=t["text_primary"],
        font=(SANS_FONT, 11, "bold"),
        anchor="w",
    ).pack(fill="x")

    tk.Label(
        web_card,
        text="L'interface HTML/CSS/JS s'exécute localement dans votre navigateur sans connexion Internet.",
        bg=card_bg,
        fg=t["text_secondary"],
        font=(SANS_FONT, 9),
        anchor="w",
        wraplength=500,
        justify="left",
    ).pack(fill="x", pady=(2, 10))

    url_var = tk.StringVar(value=controller.server.base_url)
    url_entry = tk.Entry(
        web_card,
        textvariable=url_var,
        state="readonly",
        readonlybackground="#F1F5F9",
        fg=t["text_primary"],
        relief="flat",
        font=(MONO_FONT, 10),
        highlightbackground=border_col,
        highlightthickness=1,
    )
    url_entry.pack(fill="x", ipady=6, pady=(0, 10))

    feedback_var = tk.StringVar(value="Prêt. Cliquez sur « Ouvrir dans le navigateur » à tout moment.")

    def set_feedback(msg: str) -> None:
        feedback_var.set(msg)

    def handle_open_browser() -> None:
        url = controller.open_in_browser()
        set_feedback(f"Interface ouverte dans le navigateur ({url}).")

    def handle_copy_url() -> None:
        url = controller.server.base_url
        root.clipboard_clear()
        root.clipboard_append(url)
        root.update_idletasks()
        set_feedback(f"Adresse copiée : {url}")

    web_actions = tk.Frame(web_card, bg=card_bg)
    web_actions.pack(fill="x")

    tk.Button(
        web_actions,
        text="Ouvrir dans le navigateur",
        command=handle_open_browser,
        bg=accent,
        fg="#FFFFFF",
        activebackground=accent_hover,
        activeforeground="#FFFFFF",
        relief="flat",
        font=(SANS_FONT, 10, "bold"),
        padx=14,
        pady=7,
        cursor="hand2",
    ).pack(side="left")

    tk.Button(
        web_actions,
        text="Copier l'URL",
        command=handle_copy_url,
        bg="#F1F5F9",
        fg=t["text_primary"],
        activebackground="#E2E8F0",
        relief="flat",
        font=(SANS_FONT, 9),
        padx=12,
        pady=7,
        cursor="hand2",
    ).pack(side="left", padx=(8, 0))

    # Carte 2 : Base de données SQLite
    db_card = tk.Frame(
        body,
        bg=card_bg,
        highlightbackground=border_col,
        highlightthickness=1,
        padx=16,
        pady=14,
    )
    db_card.pack(fill="x", pady=(0, 12))

    db_header = tk.Frame(db_card, bg=card_bg)
    db_header.pack(fill="x", pady=(0, 6))

    tk.Label(
        db_header,
        text="Base de données SQLite locale",
        bg=card_bg,
        fg=t["text_primary"],
        font=(SANS_FONT, 11, "bold"),
        anchor="w",
    ).pack(side="left")

    db_path_var = tk.StringVar(value="")
    db_stats_var = tk.StringVar(value="")

    def refresh_stats() -> None:
        try:
            snap = controller.get_status_snapshot()
            url_var.set(snap["url"])
            school_var.set(f"{snap['school_name']} — Serveur Local")
            db_path_var.set(snap["db_path"])
            c = snap["counts"]
            db_stats_var.set(
                f"Taille : {snap['size_label']}  ·  "
                f"Élèves : {c.get('students', 0)}  ·  "
                f"Classes : {c.get('classes', 0)}  ·  "
                f"Notes/Éval. : {c.get('assessments', 0)}"
            )
        except Exception as exc:
            set_feedback(f"Erreur lors de la lecture SQLite : {exc}")

    tk.Button(
        db_header,
        text="Actualiser",
        command=refresh_stats,
        bg="#F1F5F9",
        fg=t["text_secondary"],
        activebackground="#E2E8F0",
        relief="flat",
        font=(SANS_FONT, 8),
        padx=8,
        pady=3,
        cursor="hand2",
    ).pack(side="right")

    tk.Label(
        db_card,
        textvariable=db_path_var,
        bg="#F8FAFC",
        fg=t["text_secondary"],
        font=(MONO_FONT, 8),
        anchor="w",
        padx=8,
        pady=5,
        wraplength=500,
        justify="left",
    ).pack(fill="x", pady=(2, 6))

    tk.Label(
        db_card,
        textvariable=db_stats_var,
        bg=card_bg,
        fg=t["text_primary"],
        font=(SANS_FONT, 9),
        anchor="w",
    ).pack(fill="x", pady=(0, 10))

    def handle_backup() -> None:
        dest = filedialog.asksaveasfilename(
            parent=root,
            title="Sauvegarder la base SQLite",
            initialdir=str(get_backups_dir()),
            initialfile="academia_sauvegarde.db",
            defaultextension=".db",
            filetypes=[("Base SQLite", "*.db"), ("Tous les fichiers", "*.*")],
        )
        if not dest:
            return
        try:
            out = controller.backup_database(dest)
            refresh_stats()
            set_feedback(f"Sauvegarde SQLite créée : {out.name}")
            messagebox.showinfo("Sauvegarde réussie", f"Base sauvegardée dans :\n{out}", parent=root)
        except Exception as exc:
            messagebox.showerror("Erreur de sauvegarde", str(exc), parent=root)

    def handle_restore() -> None:
        if not messagebox.askyesno(
            "Restaurer une base SQLite",
            "La base actuelle sera remplacée par le fichier sélectionné (une copie de sécurité sera créée).\n\nContinuer ?",
            parent=root,
        ):
            return
        src = filedialog.askopenfilename(
            parent=root,
            title="Sélectionner une sauvegarde SQLite (.db)",
            initialdir=str(get_backups_dir()),
            filetypes=[("Base SQLite", "*.db"), ("Tous les fichiers", "*.*")],
        )
        if not src:
            return
        try:
            controller.restore_database(src)
            refresh_stats()
            set_feedback("Base SQLite restaurée. Rechargez l'onglet navigateur.")
            messagebox.showinfo(
                "Restauration réussie",
                "La base SQLite a été restaurée.\nActualisez la page dans votre navigateur pour vous reconnecter.",
                parent=root,
            )
        except Exception as exc:
            messagebox.showerror("Erreur de restauration", str(exc), parent=root)

    def handle_switch_db() -> None:
        src = filedialog.askopenfilename(
            parent=root,
            title="Ouvrir un autre fichier SQLite (.db)",
            filetypes=[("Base SQLite", "*.db"), ("Tous les fichiers", "*.*")],
        )
        if not src:
            return
        try:
            resolved = controller.switch_database(src)
            refresh_stats()
            set_feedback(f"Base active : {resolved.name}")
        except Exception as exc:
            messagebox.showerror("Impossible d'ouvrir la base", str(exc), parent=root)

    def handle_seed_demo() -> None:
        try:
            res = controller.seed_demo()
            refresh_stats()
            msg = res.get("message") or "Données de démonstration vérifiées."
            set_feedback(msg)
            messagebox.showinfo("Données de démonstration", msg, parent=root)
        except Exception as exc:
            messagebox.showerror("Erreur", str(exc), parent=root)

    db_actions = tk.Frame(db_card, bg=card_bg)
    db_actions.pack(fill="x")

    for label, cmd in (
        ("Sauvegarder (.db)", handle_backup),
        ("Restaurer (.db)", handle_restore),
        ("Changer de base", handle_switch_db),
        ("Données démo", handle_seed_demo),
    ):
        tk.Button(
            db_actions,
            text=label,
            command=cmd,
            bg="#F1F5F9",
            fg=t["text_primary"],
            activebackground="#E2E8F0",
            relief="flat",
            font=(SANS_FONT, 9),
            padx=10,
            pady=6,
            cursor="hand2",
        ).pack(side="left", padx=(0, 6))

    # Pied de fenêtre : feedback + bouton quitter
    footer = tk.Frame(body, bg=canvas_bg)
    footer.pack(fill="x", side="bottom")

    tk.Label(
        footer,
        textvariable=feedback_var,
        bg=canvas_bg,
        fg=t["text_secondary"],
        font=(SANS_FONT, 9),
        anchor="w",
        wraplength=390,
        justify="left",
    ).pack(side="left", fill="x", expand=True)

    def shutdown_app() -> None:
        try:
            controller.server.stop()
        finally:
            root.destroy()

    tk.Button(
        footer,
        text="Quitter Académia",
        command=shutdown_app,
        bg="#FEE2E2",
        fg="#B91C1C",
        activebackground="#FECACA",
        relief="flat",
        font=(SANS_FONT, 9, "bold"),
        padx=12,
        pady=6,
        cursor="hand2",
    ).pack(side="right")

    root.protocol("WM_DELETE_WINDOW", shutdown_app)
    refresh_stats()

    if auto_open_browser:
        root.after(200, handle_open_browser)

    try:
        root.mainloop()
    finally:
        controller.server.stop()
    return 0


def run_desktop_app(
    use_browser: bool = False,
    port: int = 0,
    auto_open_browser: bool = True,
    host: str = "127.0.0.1",
) -> int:
    """Démarre le serveur local SQLite et lance la fenêtre Tkinter + navigateur hors ligne."""
    server = AcademiaLocalServer(port=port, host=host)
    server.start()

    if use_browser:
        return _run_headless_browser_loop(server, open_browser=auto_open_browser)

    controller = AcademiaDesktopController(server)
    return launch_tkinter_control_window(controller, auto_open_browser=auto_open_browser)
