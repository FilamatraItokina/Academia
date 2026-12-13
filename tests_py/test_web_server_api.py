"""Tests HTTP de bout en bout pour AcademiaLocalServer (HTML/CSS/JS, RBAC, CRUD, exports)."""

from __future__ import annotations

import base64
import importlib.util
import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from typing import Any
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from academia.web_server import AcademiaLocalServer

# PNG 1x1 valide
PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


class WebServerApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "academia_http_test.db"
        os.environ["ACADEMIA_DATA_DIR"] = self.tmp.name
        self.server = AcademiaLocalServer(db_path=self.db_path, port=0)
        self.base_url = self.server.start()
        self.launch_token = self.server.launch_token

    def tearDown(self) -> None:
        self.server.stop()
        os.environ.pop("ACADEMIA_DATA_DIR", None)
        self.tmp.cleanup()

    def _raw(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        token: str | None = None,
        with_launch: bool = True,
    ) -> tuple[int, bytes, str]:
        headers: dict[str, str] = {}
        if with_launch:
            headers["X-Academia-Launch"] = self.launch_token
        if token:
            headers["Authorization"] = f"Bearer {token}"
        data: bytes | None = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        req = Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with urlopen(req, timeout=10) as resp:
                return resp.status, resp.read(), resp.headers.get("Content-Type", "")
        except HTTPError as err:
            return err.code, err.read(), err.headers.get("Content-Type", "")

    def _api(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        token: str | None = None,
        with_launch: bool = True,
    ) -> tuple[int, Any]:
        status, raw, _ = self._raw(method, path, body=body, token=token, with_launch=with_launch)
        return status, json.loads(raw.decode("utf-8")) if raw else None

    def test_static_assets_and_launch_token_security(self) -> None:
        # 1. Index injecte le jeton de lancement et charge CSS / JS
        status, raw, ctype = self._raw("GET", "/", with_launch=False)
        self.assertEqual(status, 200)
        self.assertIn("text/html", ctype)
        html = raw.decode("utf-8")
        m = re.search(r'<meta name="academia-launch" content="([^"]+)"', html)
        self.assertIsNotNone(m)
        self.assertEqual(m.group(1), self.launch_token)

        for static_path, expected_ctype in (
            ("/css/tokens.css", "text/css"),
            ("/css/app.css", "text/css"),
            ("/js/main.js", "application/javascript"),
            ("/js/views/report_cards.js", "application/javascript"),
        ):
            st, sraw, sct = self._raw("GET", static_path, with_launch=False)
            self.assertEqual(st, 200, static_path)
            self.assertIn(expected_ctype, sct)
            self.assertGreater(len(sraw), 50)

        # 2. Protection contre appel API sans jeton de lancement
        st, data = self._api("GET", "/api/bootstrap", with_launch=False)
        self.assertEqual(st, 403)
        self.assertIn("error", data)

        # 3. Bootstrap initial indique needs_setup=True
        st, boot = self._api("GET", "/api/bootstrap")
        self.assertEqual(st, 200)
        self.assertTrue(boot["needs_setup"])

    def test_end_to_end_http_workflows_and_exports(self) -> None:
        # 1. Setup initial admin
        st, setup_res = self._api(
            "POST",
            "/api/auth/setup",
            body={
                "school_name": "Lycée WebView",
                "school_type": "LYCEE",
                "academic_system": "TRIMESTER",
                "grading_scale": 20,
                "first_name": "Admin",
                "last_name": "Principal",
                "email": "admin@webview.local",
                "password": "Password123!",
            },
        )
        self.assertEqual(st, 201)
        token = setup_res["token"]

        # 2. Connexion et préférence thème
        st, login_res = self._api(
            "POST",
            "/api/auth/login",
            body={"email": "admin@webview.local", "password": "Password123!"},
        )
        self.assertEqual(st, 200)
        token = login_res["token"]

        st, pref = self._api("POST", "/api/preferences", body={"appearance_mode": "dark"}, token=token)
        self.assertEqual(st, 200)
        self.assertEqual(pref["appearance_mode"], "dark")

        # 3. Année scolaire -> activer, clôturer, réouvrir, dupliquer, supprimer
        st, year = self._api(
            "POST",
            "/api/academic-years",
            body={"name": "2026-2027", "start_date": "2026-09-01", "end_date": "2027-06-30"},
            token=token,
        )
        self.assertEqual(st, 201)
        yid = year["id"]
        term_id = year["terms"][0]["id"]

        st, _ = self._api("POST", f"/api/academic-years/{yid}/activate", body={}, token=token)
        self.assertEqual(st, 200)
        st, _ = self._api("POST", f"/api/academic-years/{yid}/close", body={}, token=token)
        self.assertEqual(st, 200)
        st, _ = self._api("POST", f"/api/academic-years/{yid}/reopen", body={"target_status": "ACTIVE"}, token=token)
        self.assertEqual(st, 200)

        st, dup = self._api(
            "POST",
            f"/api/academic-years/{yid}/duplicate",
            body={"name": "2027-2028", "start_date": "2027-09-01", "end_date": "2028-06-30"},
            token=token,
        )
        self.assertEqual(st, 201)
        st, _ = self._api("DELETE", f"/api/academic-years/{dup['year']['id']}?force=true", token=token)
        self.assertEqual(st, 200)

        # 4. Niveaux, salles, classe, matière, enseignant
        st, lvls = self._api("POST", "/api/levels/init-defaults", body={}, token=token)
        self.assertEqual(st, 200)
        level_id = lvls[0]["id"]

        st, room = self._api(
            "POST",
            "/api/classrooms",
            body={"code": "S101", "name": "Salle 101", "capacity": 35},
            token=token,
        )
        self.assertEqual(st, 201)

        st, cls = self._api(
            "POST",
            "/api/classes",
            body={
                "name": "6e A",
                "academic_year_id": yid,
                "level_id": level_id,
                "classroom_id": room["id"],
                "capacity": 35,
            },
            token=token,
        )
        self.assertEqual(st, 201)
        cid = cls["id"]

        st, teacher = self._api(
            "POST",
            "/api/teachers",
            body={"first_name": "Luc", "last_name": "Prof", "email": "luc@webview.local", "specialty": "Maths"},
            token=token,
        )
        self.assertEqual(st, 201)

        st, subj = self._api(
            "POST",
            "/api/subjects",
            body={"code": "MATH", "name": "Mathématiques", "category": "SCIENCES"},
            token=token,
        )
        self.assertEqual(st, 201)

        st, cs = self._api(
            "POST",
            f"/api/classes/{cid}/curriculum",
            body={
                "subject_id": subj["id"],
                "teacher_id": teacher["id"],
                "coefficient": 4,
                "weekly_hours": 4,
            },
            token=token,
        )
        self.assertEqual(st, 201)

        # 5. Élève avec photo PNG + inscription + service photo + recherche globale
        st, student = self._api(
            "POST",
            "/api/students",
            body={
                "first_name": "Nadia",
                "last_name": "Diallo",
                "gender": "F",
                "date_of_birth": "2014-05-10",
                "photo_base64": base64.b64encode(PNG_1X1).decode("ascii"),
                "photo_ext": ".png",
                "initial_enrollment": {"academic_year_id": yid, "class_id": cid},
            },
            token=token,
        )
        self.assertEqual(st, 201)
        sid = student["id"]

        st, photo_bytes, photo_ct = self._raw("GET", f"/api/students/{sid}/photo", token=token)
        self.assertEqual(st, 200)
        self.assertIn("image/", photo_ct)
        self.assertEqual(photo_bytes, PNG_1X1)

        st, search_res = self._api("GET", "/api/search?q=Nadia", token=token)
        self.assertEqual(st, 200)
        self.assertTrue(any(s["id"] == sid for s in search_res["students"]))

        # 6. Emploi du temps + conflit 409
        st, slot = self._api(
            "POST",
            "/api/timetables/slots",
            body={
                "class_id": cid,
                "class_subject_id": cs["id"],
                "classroom_id": room["id"],
                "day_of_week": 1,
                "start_time": "08:00",
                "end_time": "09:30",
            },
            token=token,
        )
        self.assertEqual(st, 201)
        st, conflict = self._api(
            "POST",
            "/api/timetables/slots",
            body={
                "class_id": cid,
                "class_subject_id": cs["id"],
                "classroom_id": room["id"],
                "day_of_week": 1,
                "start_time": "08:30",
                "end_time": "10:00",
            },
            token=token,
        )
        self.assertEqual(st, 409)
        self.assertIn("error", conflict)

        # 7. Évaluation, note, export CSV, bulletin + appréciation + validation + PDF & DOCX
        st, assess = self._api(
            "POST",
            "/api/assessments",
            body={
                "class_id": cid,
                "term_id": term_id,
                "class_subject_id": cs["id"],
                "title": "Devoir 1",
                "assessment_type": "EXAM",
                "max_score": 20,
                "weight": 1,
                "assessment_date": "2026-10-15",
            },
            token=token,
        )
        self.assertEqual(st, 201)

        st, _ = self._api(
            "POST",
            f"/api/assessments/{assess['id']}/grades",
            body={"entries": [{"student_id": sid, "score": 16.5, "is_absent": False, "comment": "Très bien"}]},
            token=token,
        )
        self.assertEqual(st, 200)

        st, csv_bytes, csv_ct = self._raw("GET", f"/api/grades/summary/csv?class_id={cid}&term_id={term_id}", token=token)
        self.assertEqual(st, 200)
        self.assertIn("text/csv", csv_ct)
        self.assertIn("Diallo", csv_bytes.decode("utf-8"))

        st, gen = self._api("POST", "/api/report-cards/generate", body={"class_id": cid, "term_id": term_id}, token=token)
        self.assertEqual(st, 200)
        self.assertEqual(gen["generated_count"], 1)

        st, rcs = self._api("GET", f"/api/report-cards?class_id={cid}&term_id={term_id}", token=token)
        self.assertEqual(st, 200)
        rc_id = rcs[0]["id"]

        st, _ = self._api(
            "POST",
            f"/api/report-cards/{rc_id}/remarks",
            body={
                "honor_mention": "Félicitations",
                "council_remark": "Excellent trimestre",
                "subject_remarks": [{"class_subject_id": cs["id"], "teacher_remark": "Solide"}],
            },
            token=token,
        )
        self.assertEqual(st, 200)

        st, _ = self._api("POST", f"/api/report-cards/{rc_id}/validate", body={}, token=token)
        self.assertEqual(st, 200)

        st, pdf_bytes, pdf_ct = self._raw("GET", f"/api/report-cards/{rc_id}/export?fmt=pdf", token=token)
        if importlib.util.find_spec("reportlab") is not None:
            self.assertEqual(st, 200)
            self.assertIn("application/pdf", pdf_ct)
            self.assertTrue(pdf_bytes.startswith(b"%PDF"))
        else:
            self.assertEqual(st, 400)

        st, docx_bytes, docx_ct = self._raw("GET", f"/api/report-cards/{rc_id}/export?fmt=docx", token=token)
        if importlib.util.find_spec("docx") is not None:
            self.assertEqual(st, 200)
            self.assertIn("wordprocessingml", docx_ct)
            self.assertTrue(docx_bytes.startswith(b"PK"))
        else:
            self.assertEqual(st, 400)

        if importlib.util.find_spec("reportlab") is not None:
            st, zip_pdf_bytes, zip_ct = self._raw(
                "GET", f"/api/report-cards/export-batch?class_id={cid}&term_id={term_id}&fmt=pdf", token=token
            )
            self.assertEqual(st, 200)
            self.assertIn("application/zip", zip_ct)
            self.assertTrue(zip_pdf_bytes.startswith(b"PK"))
        else:
            from unittest.mock import patch as mock_patch

            def _fake_pdf(detail: dict[str, Any], target: Path | str) -> Path:
                p = Path(target)
                p.write_bytes(b"%PDF-1.4\n%fake\n")
                return p

            with mock_patch("academia.services.report_card_service.export_report_card_pdf_to_path", side_effect=_fake_pdf):
                st, zip_pdf_bytes, zip_ct = self._raw(
                    "GET", f"/api/report-cards/export-batch?class_id={cid}&term_id={term_id}&fmt=pdf", token=token
                )
                self.assertEqual(st, 200)
                self.assertIn("application/zip", zip_ct)
                self.assertTrue(zip_pdf_bytes.startswith(b"PK"))

        st, reopened = self._api("POST", f"/api/report-cards/{rc_id}/reopen", body={}, token=token)
        self.assertEqual(st, 200)
        self.assertEqual(reopened["status"], "DRAFT")

        # 8. Dashboard, sauvegarde SQLite & contrôle RBAC 403 pour compte élève
        st, dash = self._api("GET", "/api/dashboard", token=token)
        self.assertEqual(st, 200)
        self.assertEqual(dash["overview"]["kpis"]["students_count"], 1)

        st, bk_bytes, _ = self._raw("GET", "/api/settings/backup", token=token)
        self.assertEqual(st, 200)
        self.assertTrue(bk_bytes.startswith(b"SQLite format 3"))

        st, stu_user = self._api(
            "POST",
            "/api/users",
            body={
                "first_name": "Nadia",
                "last_name": "Diallo",
                "email": "nadia@webview.local",
                "local_password": "Password123!",
                "role_codes": ["STUDENT"],
            },
            token=token,
        )
        self.assertEqual(st, 201)
        st, stu_login = self._api(
            "POST",
            "/api/auth/login",
            body={"email": "nadia@webview.local", "password": "Password123!"},
        )
        self.assertEqual(st, 200)
        stu_token = stu_login["token"]

        st, _ = self._api("GET", "/api/users", token=stu_token)
        self.assertEqual(st, 403)
