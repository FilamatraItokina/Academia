import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { proposeDecision } from '../src/server/modules/deliberations/deliberation.service.ts';

describe('Délibération — propositions, validation, verrouillage et permissions', () => {
  let tempDir: string;
  let dbPath: string;
  let server: http.Server;
  let baseUrl: string;
  let closeDbFn: (() => Promise<void>) | undefined;

  let adminToken = '';
  let scopedUserToken = '';
  let scopedUserId = 0;

  let yearId = 0;
  let termId = 0;
  let collegeLevelId = 0;
  let lyceeLevelId = 0;
  let collegeClassId = 0;
  let lyceeClassId = 0;
  let lyceeClass2Id = 0;
  let subjectMathId = 0;
  let subjectFrId = 0;
  let teacherId = 0;
  let studentAliceId = 0;
  let studentBobId = 0;
  let studentCollegeId = 0;
  let snapshotId = 0;

  const previousEnv = {
    SQLITE_DB_PATH: process.env.SQLITE_DB_PATH,
    ACADEMIA_DESKTOP_ELECTRON: process.env.ACADEMIA_DESKTOP_ELECTRON,
  };

  async function api(urlPath: string, init: RequestInit = {}, token = adminToken) {
    return fetch(`${baseUrl}/api/v1${urlPath}`, {
      ...init,
      headers: {
        ...(init.body && typeof init.body === 'string'
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  }

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-delib-test-'));
    dbPath = path.join(tempDir, 'academia.db');
    process.env.SQLITE_DB_PATH = dbPath;
    process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';

    const dbModule = await import('../src/db/index.ts');
    const { ensureFoundationSeeded } = await import('../src/server/config/rbac.ts');
    const { createApiApp } = await import('../src/server/app.ts');

    closeDbFn = dbModule.closeDatabase;
    await dbModule.initializeSqliteDatabase();
    await ensureFoundationSeeded();

    const app = createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Register school + ADMIN
    const regRes = await api(
      '/schools/register',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Lycée Excellence Test',
          adminFirstName: 'Jean',
          adminLastName: 'Directeur',
          adminEmail: 'dir@excellence.local',
          password: 'AdminMissionPassword#2026',
        }),
      },
      ''
    );
    expect(regRes.status).toBe(201);
    adminToken = (await regRes.json()).token;

    // 2. Academic year + Term
    const yrRes = await api('/academic-years', {
      method: 'POST',
      body: JSON.stringify({
        name: '2026-2027',
        startDate: '2026-09-01',
        endDate: '2027-06-30',
        autoGeneratePeriods: 'TRIMESTER',
      }),
    });
    expect(yrRes.status).toBe(201);
    const yrBody = await yrRes.json();
    yearId = yrBody.id;
    termId = yrBody.terms[0].id;

    // 3. Levels (COLLEGE & LYCEE) + classes
    const cLvlRes = await api('/classes/levels', {
      method: 'POST',
      body: JSON.stringify({
        name: '6ème',
        code: '6E',
        cycle: 'COLLEGE',
        orderIndex: 1,
      }),
    });
    expect(cLvlRes.status).toBe(201);
    collegeLevelId = (await cLvlRes.json()).id;

    const lLvlRes = await api('/classes/levels', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Terminale',
        code: 'TLE',
        cycle: 'LYCEE',
        orderIndex: 7,
      }),
    });
    expect(lLvlRes.status).toBe(201);
    lyceeLevelId = (await lLvlRes.json()).id;

    const cClsRes = await api('/classes', {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: yearId,
        levelId: collegeLevelId,
        name: '6ème A',
        capacity: 35,
      }),
    });
    expect(cClsRes.status).toBe(201);
    collegeClassId = (await cClsRes.json()).id;

    const lClsRes = await api('/classes', {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: yearId,
        levelId: lyceeLevelId,
        name: 'Tle S1',
        capacity: 35,
      }),
    });
    expect(lClsRes.status).toBe(201);
    lyceeClassId = (await lClsRes.json()).id;

    const lCls2Res = await api('/classes', {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: yearId,
        levelId: lyceeLevelId,
        name: 'Tle S2',
        capacity: 35,
      }),
    });
    expect(lCls2Res.status).toBe(201);
    lyceeClass2Id = (await lCls2Res.json()).id;

    // 4. Subjects + Teacher
    const mRes = await api('/subjects', {
      method: 'POST',
      body: JSON.stringify({
        code: 'MATH',
        name: 'Mathématiques',
        department: 'Sciences',
        defaultCoefficient: 5,
        seriesGroup: 'SCIENTIFIC',
        displayOrder: 1,
        color: '#2563EB',
        disciplineColor: '#1D4ED8',
      }),
    });
    expect(mRes.status).toBe(201);
    subjectMathId = (await mRes.json()).id;

    const fRes = await api('/subjects', {
      method: 'POST',
      body: JSON.stringify({
        code: 'FR',
        name: 'Français',
        department: 'Lettres & Langues',
        defaultCoefficient: 3,
        seriesGroup: 'LITERARY',
        displayOrder: 2,
        color: '#7C3AED',
        disciplineColor: '#6D28D9',
      }),
    });
    expect(fRes.status).toBe(201);
    subjectFrId = (await fRes.json()).id;

    const tRes = await api('/teachers', {
      method: 'POST',
      body: JSON.stringify({
        firstName: 'Marie',
        lastName: 'Curie',
        gender: 'F',
        specialty: 'Mathématiques',
        email: 'mcurie@excellence.local',
        phone: '0340000001',
      }),
    });
    expect(tRes.status).toBe(201);
    teacherId = (await tRes.json()).id;

    // Assign subjects to Tle S1 (cohort sync automatically propagates to sibling Tle S2)
    expect(
      (
        await api(`/subjects/classes/${lyceeClassId}`, {
          method: 'POST',
          body: JSON.stringify({
            subjectId: subjectMathId,
            teacherId,
            coefficient: 5,
            weeklyHours: 6,
          }),
        })
      ).status
    ).toBe(201);
    expect(
      (
        await api(`/subjects/classes/${lyceeClassId}`, {
          method: 'POST',
          body: JSON.stringify({
            subjectId: subjectFrId,
            coefficient: 3,
            weeklyHours: 4,
          }),
        })
      ).status
    ).toBe(201);
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (closeDbFn) {
      await closeDbFn();
    }
    if (previousEnv.SQLITE_DB_PATH === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = previousEnv.SQLITE_DB_PATH;
    if (previousEnv.ACADEMIA_DESKTOP_ELECTRON === undefined) {
      delete process.env.ACADEMIA_DESKTOP_ELECTRON;
    } else {
      process.env.ACADEMIA_DESKTOP_ELECTRON = previousEnv.ACADEMIA_DESKTOP_ELECTRON;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });


  let secretaryToken = '';
  let mathClassSubjectId = 0;
  let bobScores = 0;

  const q = () => `classId=${lyceeClassId}&termId=${termId}`;
  const send = (path: string, body: object, method = 'POST', token = adminToken) =>
    api(path, { method, body: JSON.stringify({ classId: lyceeClassId, termId, ...body }) }, token);
  const state = async () => (await api(`/deliberations?${q()}`)).json();
  const row = async (studentId: number) =>
    (await state()).items.find((i: { studentId: number }) => i.studentId === studentId);
  const cards = async () => (await (await api(`/report-cards/class?${q()}`)).json()).items;
  const generateCards = () => send('/report-cards/generate', {});
  async function setScores(alice: number, bob: number | null) {
    const res = await api(`/grades/assessments/${bobScores}/scores`, {
      method: 'PUT',
      body: JSON.stringify({
        entries: [
          { studentId: studentAliceId, score: alice },
          ...(bob === null ? [] : [{ studentId: studentBobId, score: bob }]),
        ],
      }),
    });
    expect(res.status).toBe(200);
  }

  it('prépare les élèves, une évaluation et un secrétaire', async () => {
    for (const [first, last, set] of [
      ['Alice', 'Andri', (id: number) => (studentAliceId = id)],
      ['Bob', 'Rakoto', (id: number) => (studentBobId = id)],
    ] as const) {
      const res = await api('/students', {
        method: 'POST',
        body: JSON.stringify({
          firstName: first,
          lastName: last,
          gender: 'F',
          dateOfBirth: '2008-02-15',
          initialEnrollment: { academicYearId: yearId, classId: lyceeClassId },
        }),
      });
      expect(res.status).toBe(201);
      set((await res.json()).id);
    }
    const curriculum = await (await api(`/subjects/classes/${lyceeClassId}`)).json();
    mathClassSubjectId = (curriculum.subjects ?? curriculum.items).find(
      (s: { subjectId: number }) => s.subjectId === subjectMathId
    ).id;
    const assessment = await api('/grades/assessments', {
      method: 'POST',
      body: JSON.stringify({
        classSubjectId: mathClassSubjectId,
        termId,
        title: 'Composition',
        assessmentDate: '2026-10-10',
      }),
    });
    expect(assessment.status).toBe(201);
    bobScores = (await assessment.json()).id;

    const password = 'SecretairePassword#2026';
    await api('/users', {
      method: 'POST',
      body: JSON.stringify({
        email: 'sec@excellence.local',
        firstName: 'Sara',
        lastName: 'Sec',
        roleCodes: ['SECRETARY'],
        localPassword: password,
        confirmLocalPassword: password,
      }),
    });
    const login = await api(
      '/schools/login-user',
      { method: 'POST', body: JSON.stringify({ email: 'sec@excellence.local', password }) },
      ''
    );
    secretaryToken = (await login.json()).token;
  });

  it('applique le seuil, y compris à égalité et sans moyenne', () => {
    expect(proposeDecision(10, 10)).toBe('ADMIS');
    expect(proposeDecision(9.99, 10)).toBe('REDOUBLE');
    expect(proposeDecision(11, 12)).toBe('REDOUBLE');
    expect(proposeDecision(null, 0)).toBe('A_DELIBERER');
  });

  it('propose à partir des moyennes officielles et classe les élèves', async () => {
    await setScores(10, null);
    expect((await send('/deliberations/generate', {})).status).toBe(200);
    expect(await row(studentAliceId)).toMatchObject({ generalAverage: 10, rank: 1, proposedDecision: 'ADMIS' });
    expect(await row(studentBobId)).toMatchObject({ generalAverage: null, proposedDecision: 'A_DELIBERER' });
    await generateCards();
    const res = await send('/deliberations/validate', { version: (await state()).version });
    expect(res.status).toBe(400);
    expect((await state()).status).toBe('DRAFT');
    // Aucune synchronisation partielle
    expect((await cards()).every((c: { promotionDecision: string }) => c.promotionDecision === 'A_DELIBERER')).toBe(true);
  });

  it('refuse une validation si des décisions manquent ou si les moyennes ont changé', async () => {
    await setScores(14, 8);
    const stale = await send('/deliberations/validate', { version: (await state()).version });
    expect(stale.status).toBe(400);
    await send('/deliberations/generate', { passThreshold: 12 });
    await generateCards();
    expect((await row(studentBobId)).proposedDecision).toBe('REDOUBLE');
    let version = (await state()).version;
    await send('/deliberations/decisions', { version, studentIds: [studentBobId], decision: 'A_DELIBERER', justification: 'En attente du conseil' }, 'PATCH');
    const res = await send('/deliberations/validate', { version: (await state()).version });
    expect(res.status).toBe(400);
  });

  it('exige une justification et trace la modification manuelle', async () => {
    const version = (await state()).version;
    const bad = await send('/deliberations/decisions', { version, studentIds: [studentBobId], decision: 'ORIENTE', justification: '' }, 'PATCH');
    expect(bad.status).toBe(400);
    const ok = await send('/deliberations/decisions', { version, studentIds: [studentBobId], decision: 'ORIENTE', justification: 'Avis du conseil' }, 'PATCH');
    expect(ok.status).toBe(200);
    const bob = await row(studentBobId);
    expect(bob).toMatchObject({ finalDecision: 'ORIENTE', isManual: true, justification: 'Avis du conseil' });
    expect(bob.modifiedAt).toBeTruthy();
    // La régénération conserve la décision manuelle
    await send('/deliberations/generate', {});
    expect((await row(studentBobId)).finalDecision).toBe('ORIENTE');
  });

  it('applique les permissions et le périmètre côté serveur', async () => {
    expect((await api(`/deliberations?${q()}`, {}, secretaryToken)).status).toBe(403);
    for (const [path, method] of [['generate', 'POST'], ['decisions', 'PATCH'], ['validate', 'POST'], ['reopen', 'POST']]) {
      expect((await send(`/deliberations/${path}`, {}, method, secretaryToken)).status).toBe(403);
    }
    expect((await api(`/deliberations/export.csv?${q()}`, {}, secretaryToken)).status).toBe(403);
    const oldRoute = await api('/report-cards/1/decision', { method: 'PATCH', body: JSON.stringify({ promotionDecision: 'ADMIS' }) });
    expect(oldRoute.status).toBe(404);
    expect((await api('/exams/sessions')).status).toBe(404);

    // Lecture accordée, mais classe hors périmètre
    const { sqliteClient } = await import('../src/db/index.ts');
    await sqliteClient.execute(`INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = 'SECRETARY' AND p.code = 'deliberation:read'`);
    await sqliteClient.execute(`INSERT INTO user_access_scopes (user_id, scope_type, scope_value)
      SELECT id, 'CLASS', '${collegeClassId}' FROM users WHERE email = 'sec@excellence.local'`);
    expect((await api(`/deliberations?${q()}`, {}, secretaryToken)).status).toBe(403);
    expect((await send('/deliberations/validate', { version: 1 }, 'POST', secretaryToken)).status).toBe(403);
  });

  it('annule toute la validation si une écriture échoue', async () => {
    const { sqliteClient } = await import('../src/db/index.ts');
    await sqliteClient.execute(`CREATE TRIGGER fail_delib BEFORE UPDATE OF promotion_decision ON report_cards
      WHEN NEW.student_id = ${studentBobId} BEGIN SELECT RAISE(ABORT, 'SIMULATED'); END`);
    const res = await send('/deliberations/validate', { version: (await state()).version });
    expect(res.status).toBe(500);
    await sqliteClient.execute('DROP TRIGGER fail_delib');
    expect((await state()).status).toBe('DRAFT');
    expect((await cards()).every((c: { promotionDecision: string }) => c.promotionDecision === 'A_DELIBERER')).toBe(true);
  });

  it('valide une seule fois, synchronise les bulletins et verrouille', async () => {
    const version = (await state()).version;
    const results = await Promise.all([
      send('/deliberations/validate', { version }),
      send('/deliberations/validate', { version }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const data = await state();
    expect(data).toMatchObject({ status: 'VALIDATED', stats: { total: 2, admitted: 1, successRate: 50 } });
    expect(data.validatedBy).toBeTruthy();
    const list = await cards();
    expect(list.find((c: { studentId: number }) => c.studentId === studentBobId).promotionDecision).toBe('ORIENTE');
    expect((await send('/deliberations/generate', {})).status).toBe(409);
    const locked = await send('/deliberations/decisions', { version: data.version, studentIds: [studentBobId], decision: 'ADMIS', justification: 'Tentative' }, 'PATCH');
    expect(locked.status).toBe(409);

    const pdf = await api(`/report-cards/${list[0].id}/pdf`);
    expect(pdf.status).toBe(200);
    const csv = await (await api(`/deliberations/export.csv?${q()}`)).text();
    expect(csv).toContain('VALIDÉE');
    expect(csv).toContain('Orienté(e)');

    // Un bulletin recréé reprend la décision officielle
    const bobCard = list.find((c: { studentId: number }) => c.studentId === studentBobId);
    expect((await api(`/report-cards/${bobCard.id}`, { method: 'DELETE' })).status).toBe(204);
    await generateCards();
    expect((await cards()).find((c: { studentId: number }) => c.studentId === studentBobId).promotionDecision).toBe('ORIENTE');
  });

  it('rouvre avec motif sans écraser un bulletin validé', async () => {
    const bobCard = (await cards()).find((c: { studentId: number }) => c.studentId === studentBobId);
    expect((await api(`/report-cards/${bobCard.id}/validate`, { method: 'POST' })).status).toBe(200);
    expect((await send('/deliberations/reopen', { reason: 'court' })).status).toBe(400);
    expect((await send('/deliberations/reopen', { reason: 'Erreur constatée par le conseil' })).status).toBe(200);
    await send('/deliberations/decisions', { version: (await state()).version, studentIds: [studentBobId], decision: 'ADMIS', justification: 'Correction du conseil' }, 'PATCH');
    const blocked = await send('/deliberations/validate', { version: (await state()).version });
    expect(blocked.status).toBe(400);
    expect((await cards()).find((c: { studentId: number }) => c.studentId === studentBobId).promotionDecision).toBe('ORIENTE');
    expect((await api(`/report-cards/${bobCard.id}/reopen`, { method: 'POST' })).status).toBe(200);
    expect((await send('/deliberations/validate', { version: (await state()).version })).status).toBe(200);

    const { sqliteClient } = await import('../src/db/index.ts');
    const audit = await sqliteClient.execute("SELECT action FROM audit_logs WHERE entity_type = 'DELIBERATION'");
    const actions = audit.rows.map((r) => String(r.action));
    for (const action of ['PROPOSALS_GENERATED', 'DECISION_CHANGED', 'VALIDATED', 'REOPENED']) {
      expect(actions).toContain(`DELIBERATION_${action}`);
    }
  });
});
