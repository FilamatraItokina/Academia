"""Point d'entrée principal d'Académia — Gestion Scolaire (Desktop Python + pywebview HTML/CSS)."""

from __future__ import annotations

import argparse
import os
import sys


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="academia",
        description="Académia — Logiciel bureautique de gestion scolaire (Python + HTML/CSS + SQLite)",
    )
    parser.add_argument(
        "--db",
        dest="db_path",
        default=None,
        help="Chemin personnalisé vers le fichier SQLite (.db)",
    )
    parser.add_argument(
        "--seed-demo",
        action="store_true",
        help="Initialise la base avec les données de démonstration puis quitte.",
    )
    parser.add_argument(
        "--launch-after-seed",
        action="store_true",
        help="Ouvre l'interface graphique après --seed-demo.",
    )
    parser.add_argument(
        "--browser",
        action="store_true",
        help="Ouvre l'interface HTML/CSS dans le navigateur local au lieu de pywebview.",
    )
    args = parser.parse_args(argv)

    if args.db_path:
        os.environ["ACADEMIA_DB_PATH"] = args.db_path

    if args.seed_demo:
        from academia.db.seed_demo import DEMO_DEFAULT_PASSWORD, seed_demo_data

        res = seed_demo_data()
        print(f"Seed démo : {res} (mot de passe par défaut : {DEMO_DEFAULT_PASSWORD})")
        if not args.launch_after_seed:
            return 0

    from academia.desktop_app import run_desktop_app

    return run_desktop_app(use_browser=args.browser)


if __name__ == "__main__":
    sys.exit(main())
