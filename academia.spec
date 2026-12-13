# -*- mode: python ; coding: utf-8 -*-
"""Spécification PyInstaller multi-OS (Windows, macOS, Linux) pour Académia."""

import os
import sys
from pathlib import Path
from PyInstaller.utils.hooks import collect_all

block_cipher = None
ROOT = Path(SPECPATH)

datas = [
    (str(ROOT / "assets"), "assets"),
    (str(ROOT / "academia" / "webui"), "academia/webui"),
]
binaries = []
hiddenimports = [
    "sqlite3",
    "tkinter",
    "tkinter.ttk",
    "tkinter.filedialog",
    "tkinter.messagebox",
    "reportlab",
    "docx",
    "lxml",
]

for pkg in ("reportlab", "docx"):
    try:
        pkg_datas, pkg_bins, pkg_hidden = collect_all(pkg)
        datas += pkg_datas
        binaries += pkg_bins
        hiddenimports += pkg_hidden
    except Exception:
        pass

if sys.platform == "win32":
    icon_file = str(ROOT / "assets" / "icons" / "icon.ico")
elif sys.platform == "darwin":
    icon_file = str(ROOT / "assets" / "icons" / "icon.icns")
else:
    icon_file = str(ROOT / "assets" / "icons" / "icon.png")

if not os.path.exists(icon_file):
    icon_file = None

a = Analysis(
    [str(ROOT / "main.py")],
    pathex=[str(ROOT)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="Academia",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=icon_file,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="Academia",
)

if sys.platform == "darwin":
    app = BUNDLE(
        coll,
        name="Academia.app",
        icon=icon_file,
        bundle_identifier="fr.academia.gestion-scolaire",
        info_plist={
            "CFBundleName": "Académia",
            "CFBundleDisplayName": "Académia — Gestion Scolaire",
            "CFBundleShortVersionString": "2.0.0",
            "NSHighResolutionCapable": True,
        },
    )
