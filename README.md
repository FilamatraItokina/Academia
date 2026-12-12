# Académia — Gestion Scolaire (Desktop Python + pywebview HTML/CSS + SQLite)

Logiciel bureautique autonome de gestion d’établissement scolaire, conçu pour fonctionner **100 % hors ligne** avec base SQLite locale, interface moderne **HTML5 / CSS3 / JS** affichée dans une fenêtre native **`pywebview`** (mode Clair / Sombre épuré type Linear/Notion), et export officiel des bulletins en **PDF** et **Microsoft Word (`.docx`)**.

## Fonctionnalités principales

- **Assistant de premier lancement & Sécurité locale** : configuration de l’établissement, création du compte Administrateur (`scrypt`), gestion de 8 rôles système et matrice granulaire des 32 permissions, journal d’audit complet.
- **Tableau de bord & Vie scolaire** : indicateurs clés, feuille d’appel journalière par classe, justification/modification/suppression des pointages, taux d’assiduité sur 7 jours et agenda des événements.
- **Années scolaires & Périodes** : création, activation, clôture, **réouverture** d’une année clôturée, **suppression sécurisée**, duplication d’année (classes et programmes inclus), gestion des trimestres/semestres.
- **Classes, Niveaux, Séries & Salles** : capacité contrôlée, initialisation des niveaux/séries standards, suppression protégée.
- **Élèves, Enseignants & Parents** : fiches élèves avec photo locale, inscriptions annuelles, import/export CSV (UTF-8 BOM, protection contre l’injection de formules), liens parents-élèves.
- **Matières & Emplois du temps** : programmes par classe, vue hebdomadaire Lundi–Samedi en grille ou liste, détection automatique des conflits (classe, enseignant, salle), copie/vidage d’emploi du temps.
- **Évaluations, Notes & Bulletins PDF / Word** : devoirs, saisie en grille, calcul pondéré des moyennes et classement avec ex aequo, appréciations par matière et conseil de classe, validation/réouverture, export unitaire ou par lot en **PDF** et **Word (`.docx`)**.
- **Palette rapide `Ctrl+K`** : recherche instantanée d’élèves, d’enseignants, de classes et navigation entre modules.
- **Sauvegarde & Restauration SQLite** : export atomique (`VACUUM INTO`) et restauration contrôlée (compatible avec les sauvegardes `.db` existantes).

## Prérequis (exécution depuis les sources)

- **Python 3.10+** et moteur WebView natif du système (pour `pywebview`) :
  - **Windows** : Microsoft Edge WebView2 (inclus par défaut sur Windows 10/11).
  - **macOS** : WebKit système (inclus par défaut).
  - **Ubuntu / Debian** : `sudo apt install python3-venv python3-gi python3-gi-cairo gir1.2-gtk-3.0 gir1.2-webkit2-4.1` (ou utilisez `--browser` sans dépendance GTK).
  - **Fedora** : `sudo dnf install python3-gobject gtk3 webkit2gtk4.1`

## Lancer l’application en développement

```bash
python3 -m venv .venv
# Linux / macOS :
source .venv/bin/activate
# Windows PowerShell :
# .\.venv\Scripts\Activate.ps1

pip install -r requirements.txt
python main.py
```

### Options en ligne de commande

```bash
# Initialiser une base de démonstration complète et ouvrir l'application :
python main.py --seed-demo --launch-after-seed

# Ouvrir l'interface HTML/CSS dans votre navigateur local (solution de secours sans WebView) :
python main.py --browser

# Utiliser un fichier SQLite spécifique :
python main.py --db ./data/mon_ecole.db
```

Mot de passe par défaut des comptes de démonstration (`admin@academia.local`, `directeur@academia.local`, `prof.maths@academia.local`, `eleve.demo@academia.local`, `parent.demo@academia.local`) : `Academia2026!`.

## Tests unitaires

```bash
python3 -m unittest discover -s tests_py -v
```

## Construire l’exécutable et l’installeur par OS

### Windows (`.exe` + installeur Inno Setup)
1. Installer [Inno Setup 6](https://jrsoftware.org/isinfo.php) (optionnel pour l'installeur `.exe`).
2. Exécuter dans PowerShell :
   ```powershell
   .\scripts\build_windows.ps1
   ```
   L’application autonome se trouve dans `dist\Academia\Academia.exe` et l’installeur dans `dist\installers\Academia_Setup_2.0.0_Windows.exe`.

### macOS (`.app` + `.dmg`)
```bash
chmod +x scripts/build_macos.sh
./scripts/build_macos.sh
```
L’image disque installable est générée dans `dist/installers/Academia_2.0.0_macOS.dmg`.

### Linux (Bundle + `.desktop` + AppImage optionnel)
```bash
chmod +x scripts/build_linux.sh
./scripts/build_linux.sh
```
L’archive installable (incluant `install.sh` et le raccourci bureau) est générée dans `dist/installers/Academia_2.0.0_Linux_x64.tar.gz` (et `.AppImage` si `appimagetool` est installé).
