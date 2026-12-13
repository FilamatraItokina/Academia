"""Tests du contrôleur desktop Tkinter + SQLite et du point d'entrée CLI hors ligne."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import main as cli_main
from academia.desktop_app import AcademiaDesktopController, format_size_bytes
from academia.web_server import AcademiaLocalServer


class DesktopLauncherTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "academia_launcher.db"
        os.environ["ACADEMIA_DATA_DIR"] = self.tmp.name
        os.environ["ACADEMIA_DB_PATH"] = str(self.db_path)
        self.server = AcademiaLocalServer(db_path=self.db_path, port=0)
        self.server.start()
        self.controller = AcademiaDesktopController(self.server)

    def tearDown(self) -> None:
        self.server.stop()
        os.environ.pop("ACADEMIA_DATA_DIR", None)
        os.environ.pop("ACADEMIA_DB_PATH", None)
        self.tmp.cleanup()

    def test_controller_snapshot_seed_backup_restore_and_switch(self) -> None:
        snap = self.controller.get_status_snapshot()
        self.assertTrue(snap["url"].startswith("http://127.0.0.1:"))
        self.assertEqual(Path(snap["db_path"]).resolve(), self.db_path.resolve())
        self.assertEqual(snap["counts"]["students"], 0)
        self.assertIn("o", format_size_bytes(512))

        seed_res = self.controller.seed_demo()
        self.assertTrue(seed_res["seeded"])

        snap2 = self.controller.get_status_snapshot()
        self.assertGreater(snap2["counts"]["students"], 0)

        with patch("academia.desktop_app.webbrowser.open", return_value=True) as mock_open:
            opened_url = self.controller.open_in_browser()
            self.assertEqual(opened_url, self.server.base_url)
            mock_open.assert_called_once_with(self.server.base_url)

        backup_file = Path(self.tmp.name) / "backup_test.db"
        out = self.controller.backup_database(backup_file)
        self.assertTrue(out.exists())
        self.assertGreater(out.stat().st_size, 0)

        alt_db = Path(self.tmp.name) / "alt_school.db"
        switched = self.controller.switch_database(alt_db)
        self.assertEqual(switched.resolve(), alt_db.resolve())
        self.assertEqual(self.controller.get_status_snapshot()["counts"]["students"], 0)

        self.controller.restore_database(backup_file)
        self.assertGreater(self.controller.get_status_snapshot()["counts"]["students"], 0)

    def test_cli_seed_demo_flag(self) -> None:
        cli_db = Path(self.tmp.name) / "cli_seed.db"
        code = cli_main.main(["--db", str(cli_db), "--seed-demo"])
        self.assertEqual(code, 0)
        self.assertTrue(cli_db.exists())

    def test_tkinter_control_window_builds_and_falls_back(self) -> None:
        import sys
        import types
        from academia.desktop_app import launch_tkinter_control_window

        # 1. Fallback gracieux quand tkinter est absent
        with patch.dict(sys.modules, {"tkinter": None}), patch(
            "academia.desktop_app._run_headless_browser_loop", return_value=0
        ) as mock_headless:
            rc = launch_tkinter_control_window(self.controller, auto_open_browser=False)
            self.assertEqual(rc, 0)
            mock_headless.assert_called_once()

        # 2. Construction complète de la fenêtre Tkinter avec module simulé
        created_buttons: list[dict[str, object]] = []

        class _FakeVar:
            def __init__(self, value: str = "") -> None:
                self._v = value

            def set(self, v: str) -> None:
                self._v = v

            def get(self) -> str:
                return self._v

        class _FakeWidget:
            def __init__(self, *args: object, **kwargs: object) -> None:
                self.kwargs = kwargs

            def pack(self, *args: object, **kwargs: object) -> None:
                return None

        class _FakeButton(_FakeWidget):
            def __init__(self, *args: object, **kwargs: object) -> None:
                super().__init__(*args, **kwargs)
                created_buttons.append(kwargs)

        class _FakeTk:
            def __init__(self) -> None:
                self.protocols: dict[str, object] = {}
                self.after_calls: list[object] = []

            def title(self, *a: object) -> None:
                pass

            def configure(self, **kw: object) -> None:
                pass

            def geometry(self, *a: object) -> None:
                pass

            def minsize(self, *a: object) -> None:
                pass

            def iconphoto(self, *a: object) -> None:
                pass

            def iconbitmap(self, *a: object) -> None:
                pass

            def clipboard_clear(self) -> None:
                pass

            def clipboard_append(self, *a: object) -> None:
                pass

            def update_idletasks(self) -> None:
                pass

            def protocol(self, name: str, fn: object) -> None:
                self.protocols[name] = fn

            def after(self, ms: int, fn: object) -> None:
                self.after_calls.append(fn)

            def mainloop(self) -> None:
                for fn in self.after_calls:
                    if callable(fn):
                        fn()

            def destroy(self) -> None:
                pass

        fake_tk = types.ModuleType("tkinter")
        fake_tk.TclError = RuntimeError  # type: ignore[attr-defined]
        fake_tk.Tk = _FakeTk  # type: ignore[attr-defined]
        fake_tk.Frame = _FakeWidget  # type: ignore[attr-defined]
        fake_tk.Label = _FakeWidget  # type: ignore[attr-defined]
        fake_tk.Entry = _FakeWidget  # type: ignore[attr-defined]
        fake_tk.Button = _FakeButton  # type: ignore[attr-defined]
        fake_tk.StringVar = _FakeVar  # type: ignore[attr-defined]
        fake_tk.PhotoImage = lambda **kw: object()  # type: ignore[attr-defined]
        fake_tk.filedialog = types.SimpleNamespace(  # type: ignore[attr-defined]
            asksaveasfilename=lambda **kw: "",
            askopenfilename=lambda **kw: "",
        )
        fake_tk.messagebox = types.SimpleNamespace(  # type: ignore[attr-defined]
            showinfo=lambda *a, **kw: None,
            showerror=lambda *a, **kw: None,
            askyesno=lambda *a, **kw: False,
        )

        expected_url = self.server.base_url
        with patch.dict(
            sys.modules,
            {
                "tkinter": fake_tk,
                "tkinter.filedialog": fake_tk.filedialog,
                "tkinter.messagebox": fake_tk.messagebox,
            },
        ), patch("academia.desktop_app.webbrowser.open", return_value=True) as mock_open:
            rc = launch_tkinter_control_window(self.controller, auto_open_browser=True)
            self.assertEqual(rc, 0)
            mock_open.assert_called_once_with(expected_url)
            labels = {str(b.get("text", "")) for b in created_buttons}
            self.assertIn("Ouvrir dans le navigateur", labels)
            self.assertIn("Sauvegarder (.db)", labels)
            self.assertIn("Quitter Académia", labels)
