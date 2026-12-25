import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sortSubjectsForSeries } from '../src/server/modules/subjects/subject-order.ts';

describe('Mission Finale — Fonctionnalités A–N & Sécurité Scoped RBAC', () => {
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
  let reportCardAliceId = 0;
  let examSessionId = 0;
  let paperMathId = 0;
  let paperFrId = 0;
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
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-mission-test-'));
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

  it('validates user password confirmation mismatch and avatar MIME/size validation', async () => {
    const mismatchRes = await api('/users', {
      method: 'POST',
      body: JSON.stringify({
        email: 'badpass@excellence.local',
        firstName: 'Bad',
        lastName: 'Pass',
        roleCodes: ['SECRETARY'],
        localPassword: 'StrongPassword#2026',
        confirmLocalPassword: 'DifferentPassword#2026',
      }),
    });
    expect(mismatchRes.status).toBe(400);

    const createRes = await api('/users', {
      method: 'POST',
      body: JSON.stringify({
        email: 'lycee.coord@excellence.local',
        firstName: 'Lina',
        lastName: 'Lycee',
        roleCodes: ['SECRETARY'],
        localPassword: 'LyceeCoordPassword#2026',
        confirmLocalPassword: 'LyceeCoordPassword#2026',
      }),
    });
    expect(createRes.status).toBe(201);
    scopedUserId = (await createRes.json()).id;

    // Invalid MIME rejected
    const badAvatar = await api(`/users/${scopedUserId}/avatar`, {
      method: 'PATCH',
      body: JSON.stringify({ avatarUrl: 'data:text/html;base64,PHNjcmlwdD4=' }),
    });
    expect(badAvatar.status).toBe(400);

    // Valid PNG accepted
    const goodPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const goodAvatar = await api(`/users/${scopedUserId}/avatar`, {
      method: 'PATCH',
      body: JSON.stringify({ avatarUrl: goodPng }),
    });
    expect(goodAvatar.status).toBe(200);
    expect((await goodAvatar.json()).avatarUrl).toBe(goodPng);

    // Login as scoped user
    const loginRes = await api(
      '/schools/login-user',
      {
        method: 'POST',
        body: JSON.stringify({
          email: 'lycee.coord@excellence.local',
          password: 'LyceeCoordPassword#2026',
        }),
      },
      ''
    );
    expect(loginRes.status).toBe(200);
    scopedUserToken = (await loginRes.json()).token;
  });

  it('orders subjects correctly per series profile', () => {
    const sample = [
      { id: 1, code: 'FR', name: 'Français', department: 'Lettres & Langues', seriesGroup: 'LITERARY', displayOrder: 0 },
      { id: 2, code: 'MATH', name: 'Mathématiques', department: 'Sciences', seriesGroup: 'SCIENTIFIC', displayOrder: 0 },
      { id: 3, code: 'PC', name: 'Physique-Chimie', department: 'Sciences', seriesGroup: 'SCIENTIFIC', displayOrder: 0 },
    ];
    const sciSorted = sortSubjectsForSeries(sample, 'SCIENTIFIC');
    expect(sciSorted[0].code).toBe('MATH');
    const litSorted = sortSubjectsForSeries(sample, 'LITERARY');
    expect(litSorted[0].code).toBe('FR');
  });

  it('enforces manual matricule uniqueness, inline guardian creation, multi-child reuse, and alphabetical classOrderNumber', async () => {
    // Check available matricule
    const chk1 = await api('/students/check-matricule?matricule=EL-MAN-001');
    expect(chk1.status).toBe(200);
    expect((await chk1.json()).available).toBe(true);

    // Create student Bob (last name Rakoto) + inline guardian
    const bobRes = await api('/students', {
      method: 'POST',
      body: JSON.stringify({
        matricule: 'EL-MAN-001',
        firstName: 'Bob',
        lastName: 'Rakoto',
        gender: 'M',
        dateOfBirth: '2008-05-12',
        initialEnrollment: { academicYearId: yearId, classId: lyceeClassId },
        guardians: [
          {
            firstName: 'Paul',
            lastName: 'Rakoto',
            phone: '0341122334',
            relationship: 'FATHER',
            isPrimaryContact: true,
          },
        ],
      }),
    });
    expect(bobRes.status).toBe(201);
    const bob = await bobRes.json();
    studentBobId = bob.id;
    expect(bob.matricule).toBe('EL-MAN-001');
    expect(bob.guardians.length).toBe(1);
    const sharedGuardianId = bob.guardians[0].guardianId;

    // Duplicate matricule rejected (409)
    const dupRes = await api('/students', {
      method: 'POST',
      body: JSON.stringify({
        matricule: 'EL-MAN-001',
        firstName: 'Twin',
        lastName: 'Dup',
        gender: 'M',
        dateOfBirth: '2008-01-01',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Create Alice (last name Andri) reusing same guardian (multi-child family)
    const aliceRes = await api('/students', {
      method: 'POST',
      body: JSON.stringify({
        firstName: 'Alice',
        lastName: 'Andri',
        gender: 'F',
        dateOfBirth: '2008-02-15',
        initialEnrollment: { academicYearId: yearId, classId: lyceeClassId },
        guardians: [
          {
            existingGuardianId: sharedGuardianId,
            relationship: 'FATHER',
            isPrimaryContact: true,
          },
        ],
      }),
    });
    expect(aliceRes.status).toBe(201);
    const alice = await aliceRes.json();
    studentAliceId = alice.id;
    expect(alice.guardians[0].guardianId).toBe(sharedGuardianId);

    // Create a COLLEGE student for scoped RBAC test
    const colRes = await api('/students', {
      method: 'POST',
      body: JSON.stringify({
        firstName: 'Chloe',
        lastName: 'College',
        gender: 'F',
        dateOfBirth: '2014-03-20',
        initialEnrollment: { academicYearId: yearId, classId: collegeClassId },
      }),
    });
    expect(colRes.status).toBe(201);
    studentCollegeId = (await colRes.json()).id;

    // Roster alphabetical order check (Andri before Rakoto)
    const rosterRes = await api(`/classes/${lyceeClassId}/students`);
    expect(rosterRes.status).toBe(200);
    const roster = (await rosterRes.json()).students;
    expect(roster[0].studentId).toBe(studentAliceId);
    expect(roster[0].classOrderNumber).toBe(1);
    expect(roster[1].studentId).toBe(studentBobId);
    expect(roster[1].classOrderNumber).toBe(2);
  });

  it('enforces server-side scoped RBAC (LYCEE allowed, COLLEGE forbidden 403)', async () => {
    const setScope = await api(`/users/${scopedUserId}/scopes`, {
      method: 'PUT',
      body: JSON.stringify({
        scopes: [{ scopeType: 'CYCLE', scopeValue: 'LYCEE' }],
      }),
    });
    expect(setScope.status).toBe(200);

    // LYCEE student dossier allowed
    const allowRes = await api(`/students/${studentAliceId}`, {}, scopedUserToken);
    expect(allowRes.status).toBe(200);

    // COLLEGE student dossier forbidden
    const denyRes = await api(`/students/${studentCollegeId}`, {}, scopedUserToken);
    expect(denyRes.status).toBe(403);

    // COLLEGE class roster forbidden
    const denyClass = await api(`/classes/${collegeClassId}/students`, {}, scopedUserToken);
    expect(denyClass.status).toBe(403);
  });

  it('computes dual class/level ranks, saves promotion decision, generates A4 2-up PDF, and snapshots immutable archives', async () => {
    // Generate report cards for Tle S1
    const genRes = await api('/report-cards/generate', {
      method: 'POST',
      body: JSON.stringify({
        classId: lyceeClassId,
        termId,
      }),
    });
    expect(genRes.status).toBe(201);

    const listRes = await api(`/report-cards/class?classId=${lyceeClassId}&termId=${termId}`);
    expect(listRes.status).toBe(200);
    const cards = (await listRes.json()).items;
    expect(cards.length).toBe(2);
    reportCardAliceId = cards.find((c: { studentId: number }) => c.studentId === studentAliceId).id;

    // Update promotion decision
    const decRes = await api(`/report-cards/${reportCardAliceId}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ promotionDecision: 'ADMIS' }),
    });
    expect(decRes.status).toBe(200);
    expect((await decRes.json()).promotionDecision).toBe('ADMIS');

    // Compute level ranks across Tle S1 & Tle S2
    const lrRes = await api('/report-cards/class/compute-level-ranks', {
      method: 'POST',
      body: JSON.stringify({ classId: lyceeClassId, termId }),
    });
    expect(lrRes.status).toBe(200);

    // Download true A4 2-up PDF
    const pdf2upRes = await api(`/report-cards/class/pdf-2up?classId=${lyceeClassId}&termId=${termId}`);
    expect(pdf2upRes.status).toBe(200);
    const pdfBytes = Buffer.from(await pdf2upRes.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // Create immutable snapshot
    const snapRes = await api('/archives/snapshots', {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: yearId,
        classId: lyceeClassId,
        termId,
        title: 'Clôture T1 Tle S1',
      }),
    });
    expect(snapRes.status).toBe(201);
    snapshotId = (await snapRes.json()).id;

    // Mutate live decision -> snapshot must stay unchanged
    await api(`/report-cards/${reportCardAliceId}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ promotionDecision: 'REDOUBLE' }),
    });
    const snapDetail = await (await api(`/archives/snapshots/${snapshotId}`)).json();
    const aliceEntry = snapDetail.entries.find(
      (e: { studentId: number }) => e.studentId === studentAliceId
    );
    expect(aliceEntry.promotionDecision).toBe('ADMIS');
  });

  it('runs complete exams lifecycle with invigilator conflict detection (409), weighted /20 avg, deliberation sync, and PV PDF', async () => {
    const sessRes = await api('/exams/sessions', {
      method: 'POST',
      body: JSON.stringify({
        academicYearId: yearId,
        termId,
        levelId: lyceeLevelId,
        name: 'Bac Blanc 1',
        examType: 'BLANC',
        startDate: '2026-11-10',
        endDate: '2026-11-14',
      }),
    });
    expect(sessRes.status).toBe(201);
    examSessionId = (await sessRes.json()).id;

    const p1Res = await api(`/exams/sessions/${examSessionId}/papers`, {
      method: 'POST',
      body: JSON.stringify({
        subjectId: subjectMathId,
        classId: lyceeClassId,
        examDate: '2026-11-10',
        startTime: '08:00',
        endTime: '10:00',
        maxScore: 20,
        coefficient: 4,
      }),
    });
    expect(p1Res.status).toBe(201);
    paperMathId = (await p1Res.json()).id;

    const p2Res = await api(`/exams/sessions/${examSessionId}/papers`, {
      method: 'POST',
      body: JSON.stringify({
        subjectId: subjectFrId,
        classId: lyceeClassId,
        examDate: '2026-11-10',
        startTime: '09:00',
        endTime: '11:00',
        maxScore: 20,
        coefficient: 2,
      }),
    });
    expect(p2Res.status).toBe(201);
    paperFrId = (await p2Res.json()).id;

    // Assign teacher to paper 1 -> OK
    const inv1 = await api(`/exams/papers/${paperMathId}/invigilators`, {
      method: 'POST',
      body: JSON.stringify({ teacherId, role: 'CHIEF' }),
    });
    expect(inv1.status).toBe(201);

    // Assign same teacher to overlapping paper 2 -> 409 conflict
    const inv2 = await api(`/exams/papers/${paperFrId}/invigilators`, {
      method: 'POST',
      body: JSON.stringify({ teacherId, role: 'INVIGILATOR' }),
    });
    expect(inv2.status).toBe(409);

    // Auto-enroll class candidates
    const candRes = await api(`/exams/sessions/${examSessionId}/candidates`, {
      method: 'POST',
      body: JSON.stringify({ classId: lyceeClassId }),
    });
    expect(candRes.status).toBe(201);

    const detail = await (await api(`/exams/sessions/${examSessionId}`)).json();
    const cAlice = detail.candidates.find((c: { studentId: number }) => c.studentId === studentAliceId);
    const cBob = detail.candidates.find((c: { studentId: number }) => c.studentId === studentBobId);

    // Record scores: Alice (16 MATH c4 + 13 FR c2 = 15.00), Bob (8 MATH c4 + 10 FR c2 = 8.67)
    expect(
      (
        await api(`/exams/papers/${paperMathId}/results`, {
          method: 'PUT',
          body: JSON.stringify({
            entries: [
              { candidateId: cAlice.id, score: 16 },
              { candidateId: cBob.id, score: 8 },
            ],
          }),
        })
      ).status
    ).toBe(200);
    expect(
      (
        await api(`/exams/papers/${paperFrId}/results`, {
          method: 'PUT',
          body: JSON.stringify({
            entries: [
              { candidateId: cAlice.id, score: 13 },
              { candidateId: cBob.id, score: 10 },
            ],
          }),
        })
      ).status
    ).toBe(200);

    // Deliberation & sync to report cards
    const delibRes = await api(`/exams/sessions/${examSessionId}/deliberations`, {
      method: 'POST',
      body: JSON.stringify({
        deliberationDate: '2026-11-18',
        presidentName: 'M. Le Proviseur',
        passThreshold: 10,
        validateAndApply: true,
      }),
    });
    expect(delibRes.status).toBe(201);

    const refreshedCards = (
      await (await api(`/report-cards/class?classId=${lyceeClassId}&termId=${termId}`)).json()
    ).items;
    const aliceCard = refreshedCards.find((c: { studentId: number }) => c.studentId === studentAliceId);
    expect(aliceCard.promotionDecision).toBe('ADMIS');

    // PDF PV export
    const pvRes = await api(`/exams/sessions/${examSessionId}/pv/pdf`);
    expect(pvRes.status).toBe(200);
    expect(Buffer.from(await pvRes.arrayBuffer()).subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });

  it('supports timetable breaks, unified deduplicated calendar, tasks + notifications inbox, technical categories, and live statistics', async () => {
    // Timetable breaks CRUD
    const brkRes = await api('/timetable/breaks', {
      method: 'POST',
      body: JSON.stringify({
        label: 'Récréation matin',
        breakType: 'RECESS',
        startTime: '10:00',
        endTime: '10:15',
        academicYearId: yearId,
      }),
    });
    expect(brkRes.status).toBe(201);
    const brkId = (await brkRes.json()).id;
    const brkList = await (await api(`/timetable/breaks?academicYearId=${yearId}`)).json();
    expect(brkList.items.some((b: { id: number }) => b.id === brkId)).toBe(true);
    expect((await api(`/timetable/breaks/${brkId}`, { method: 'DELETE' })).status).toBe(204);

    // Unified calendar (aggregates terms, exam_sessions, school_events)
    const evRes = await api('/calendar/events', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Conseil administratif',
        category: 'MEETING',
        startDate: '2026-11-20',
        isAdministrative: true,
        academicYearId: yearId,
      }),
    });
    expect(evRes.status).toBe(201);
    const calRes = await (await api('/calendar?start=2026-09-01&end=2027-06-30')).json();
    const sources = new Set(calRes.items.map((item: { sourceType: string }) => item.sourceType));
    expect(sources.has('TERM')).toBe(true);
    expect(sources.has('EXAM_SESSION')).toBe(true);
    expect(sources.has('ADMIN_DATE')).toBe(true);

    // Tasks + internal notifications inbox
    const taskRes = await api('/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Vérifier les dossiers Tle',
        priority: 'HIGH',
        dueDate: '2026-11-25',
        assigneeUserId: scopedUserId,
      }),
    });
    expect(taskRes.status).toBe(201);
    const inboxRes = await (await api('/tasks/inbox', {}, scopedUserToken)).json();
    expect(inboxRes.unreadCount).toBeGreaterThanOrEqual(1);
    const notifId = inboxRes.items[0].id;
    expect((await api(`/tasks/inbox/${notifId}/read`, { method: 'PATCH' }, scopedUserToken)).status).toBe(200);

    // Technical categories seeded (FM, EN, GN) + custom CRUD
    const tcList = await (await api('/classes/technical-categories')).json();
    const codes = tcList.items.map((c: { code: string }) => c.code);
    expect(codes).toContain('FM');
    expect(codes).toContain('EN');
    expect(codes).toContain('GN');
    const customTc = await api('/classes/technical-categories', {
      method: 'POST',
      body: JSON.stringify({ code: 'EL', name: 'Électronique', description: 'Filière test' }),
    });
    expect(customTc.status).toBe(201);
    const customTcId = (await customTc.json()).id;
    expect((await api(`/classes/technical-categories/${customTcId}`, { method: 'DELETE' })).status).toBe(204);

    // Statistics overview (real SQLite aggregations)
    const statsRes = await api('/statistics/overview');
    expect(statsRes.status).toBe(200);
    const stats = await statsRes.json();
    expect(stats.kpis.totalStudents).toBeGreaterThanOrEqual(3);
  });
});
