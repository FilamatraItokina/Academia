"""Gestionnaire de connexion SQLite, transactions, sauvegarde atomique et restauration."""

from __future__ import annotations

import shutil
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from academia.config.paths import get_database_path
from academia.config.rbac import ensure_foundation_seeded
from academia.core.errors import ValidationError
from academia.db.migrations import run_migrations


def now_ms() -> int:
    return int(time.time() * 1000)


def open_connection(db_path: Path | str | None = None) -> sqlite3.Connection:
    target = Path(db_path) if db_path is not None else get_database_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        conn.execute("PRAGMA journal_mode = WAL;")
    except sqlite3.DatabaseError:
        pass
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn


@contextmanager
def db_session(db_path: Path | str | None = None) -> Iterator[sqlite3.Connection]:
    conn = open_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_database(db_path: Path | str | None = None) -> Path:
    target = Path(db_path) if db_path is not None else get_database_path()
    with db_session(target) as conn:
        run_migrations(conn)
        ensure_foundation_seeded(conn)
    return target


def backup_database_file(destination: Path | str, db_path: Path | str | None = None) -> Path:
    dest = Path(destination).expanduser().resolve()
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        dest.unlink()
    with db_session(db_path) as conn:
        escaped = str(dest).replace("'", "''")
        conn.execute(f"VACUUM INTO '{escaped}';")
    return dest


def restore_database_file(source: Path | str, db_path: Path | str | None = None) -> Path:
    src = Path(source).expanduser().resolve()
    if not src.exists() or not src.is_file():
        raise ValidationError("Le fichier de sauvegarde sélectionné est introuvable.")

    # Vérification d'intégrité SQLite et présence des tables critiques
    check_conn: sqlite3.Connection | None = None
    try:
        check_conn = sqlite3.connect(str(src))
        integrity = check_conn.execute("PRAGMA integrity_check;").fetchone()
        if not integrity or str(integrity[0]).lower() != "ok":
            raise ValidationError("Le fichier sélectionné n'est pas une base SQLite valide.")
        tables = {
            r[0]
            for r in check_conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        required = {"users", "roles", "school_settings", "academic_years", "students"}
        if not required.issubset(tables):
            raise ValidationError(
                "Ce fichier SQLite ne correspond pas à une sauvegarde Académia valide."
            )
    except sqlite3.DatabaseError as exc:
        raise ValidationError(f"Base SQLite illisible : {exc}") from exc
    finally:
        if check_conn is not None:
            check_conn.close()

    target = Path(db_path) if db_path is not None else get_database_path()
    target.parent.mkdir(parents=True, exist_ok=True)

    # Sauvegarde de sécurité avant remplacement
    if target.exists():
        safety = target.with_suffix(".pre_restore.bak")
        shutil.copy2(target, safety)

    for suffix in ("-wal", "-shm"):
        sidecar = Path(str(target) + suffix)
        if sidecar.exists():
            sidecar.unlink()

    shutil.copy2(src, target)
    init_database(target)
    return target
