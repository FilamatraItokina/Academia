import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sortAndNumberClassStudents } from '../src/server/modules/students/student.order.ts';
import {
  computeTaskTemporalFlags,
  isValidCalendarDate,
  normalizeAndValidateScheduledAt,
} from '../src/server/modules/tasks/task.routes.ts';
import {
  buildBatchReportCardsPdfBuffer,
  buildReportCardPdfBuffer,
} from '../src/server/modules/report-cards/report-card.pdf.ts';
import { renderClassReportCardsTwoUpPdf } from '../src/server/modules/report-cards/report-card-2up.pdf.ts';
import type { ReportCardDetail } from '../src/server/modules/report-cards/report-card.types.ts';

function countPdfPages(buffer: Buffer): number {
  const latin1 = buffer.toString('latin1');
  const matches = latin1.match(/\/Type\s*\/Page\b/g);
  return matches ? matches.length : 0;
}

function makeMockCard(subjectCount: number, overrides: Partial<ReportCardDetail> = {}): ReportCardDetail {
  const subjects = Array.from({ length: subjectCount }, (_, idx) => ({
    id: idx + 1,
    classSubjectId: idx + 10,
    subjectCode: `MAT${String(idx + 1).padStart(2, '0')}`,
    subjectName: `Matière Spécialisée ${String(idx + 1).padStart(2, '0')}`,
    teacherFullName: `PROFESSEUR ${idx + 1}`,
    coefficient: (idx % 4) + 1,
    subjectAverage: 12.5 + (idx % 6) * 0.5,
    classSubjectAverage: 11.75,
    teacherRemark: 'Travail sérieux et régulier.',
    seriesGroup: idx % 2 === 0 ? 'SCIENTIFIC' : 'GENERAL',
    displayOrder: idx + 1,
  }));

  return {
    id: 1,
    studentId: 100,
    studentMatricule: 'ELV-2026-001',
    studentFirstName: 'Aina',
    studentLastName: 'Rakoto',
    studentDateOfBirth: '2010-05-14',
    studentPhotoUrl: null,
    classId: 1,
    className: '1ère 1',
    homeroomTeacherFullName: 'RAKOTOBE Jean',
    levelId: 1,
    levelName: 'Première',
    seriesId: 1,
    seriesCode: 'S',
    seriesName: 'Scientifique',
    cohortLabel: 'Première Scientifique',
    cohortClassCount: 2,
    cohortAverage: 12.4,
    termId: 1,
    termName: 'Trimestre 1',
    termOrderIndex: 1,
    isFinalTerm: false,
    academicYearId: 1,
    academicYearName: '2026-2027',
    academicYearSlogan: 'Excellence et Discipline',
    academicYearStatus: 'ACTIVE',
    generalAverage: 14.25,
    classAverage: 12.1,
    rank: 2,
    totalStudents: 30,
    absencesCount: 1,
    latesCount: 0,
    honorMention: 'Tableau d’honneur',
    councilRemark: 'Très bon trimestre.',
    status: 'DRAFT',
    validatedAt: null,
    verificationCode: null,
    verificationSeal: null,
    verificationQrText: null,
    signatureVersion: 1,
    signingKeyId: 'legacy',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    subjects,
    progressionSeries: [
      {
        termId: 1,
        termName: 'Trimestre 1',
        orderIndex: 1,
        studentAverage: 14.25,
        cohortAverage: 12.4,
        rank: 2,
        totalStudents: 30,
        isCurrent: true,
      },
    ],
    ...overrides,
  };
}

describe('Finalisation des fonctionnalités manquantes (A–F)', () => {
  let tempDir: string;
  let dbPath: string;
  let server: http.Server;
  let baseUrl: string;
  let closeDbFn: (() => Promise<void>) | undefined;
  let adminToken = '';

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
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-finalize-test-'));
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

    const regRes = await api(
      '/schools/register',
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Lycée Test Finalisation',
          adminFirstName: 'Admin',
          adminLastName: 'Test',
          adminEmail: 'admin@test-final.local',
          password: 'StrongPassword123!',
        }),
      },
      ''
    );
    if (!regRes.ok) {
      throw new Error(`Register failed: ${regRes.status} ${await regRes.text()}`);
    }
    const regData = (await regRes.json()) as { token?: string };
    adminToken = regData.token ?? '';
    expect(adminToken.length).toBeGreaterThan(10);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (closeDbFn) await closeDbFn();
    process.env.SQLITE_DB_PATH = previousEnv.SQLITE_DB_PATH;
    process.env.ACADEMIA_DESKTOP_ELECTRON = previousEnv.ACADEMIA_DESKTOP_ELECTRON;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('A. Numérotation alphabétique déterministe avec gestion des homonymes distincte du matricule', async () => {
    const ordered = sortAndNumberClassStudents([
      { studentId: 4, matricule: 'MAT-099', lastName: 'Martin', firstName: 'Luc', dateOfBirth: '2010-05-01' },
      { studentId: 2, matricule: 'MAT-002', lastName: 'Martin', firstName: 'Luc', dateOfBirth: '2010-01-15' },
      { studentId: 3, matricule: 'MAT-001', lastName: 'Martin', firstName: 'Luc', dateOfBirth: '2010-01-15' },
      { studentId: 1, matricule: 'MAT-050', lastName: 'Bernard', firstName: 'Zoé', dateOfBirth: '2010-03-03' },
    ]);
    expect(ordered.map((s) => s.classOrderNumber)).toEqual([1, 2, 3, 4]);
    expect(ordered.map((s) => s.studentId)).toEqual([1, 3, 2, 4]);
    expect(ordered[0].matricule).toBe('MAT-050');

    // End-to-end via API on a real class roster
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
    const yr = (await yrRes.json()) as { id: number };

    const lvlRes = await api('/classes/levels', {
      method: 'POST',
      body: JSON.stringify({ code: '1ERE', name: 'Première', cycle: 'LYCEE', orderIndex: 1 }),
    });
    const lvl = (await lvlRes.json()) as { id: number };

    const serSRes = await api('/classes/series', {
      method: 'POST',
      body: JSON.stringify({ code: 'S', name: 'Scientifique', description: 'Série S' }),
    });
    const serS = (await serSRes.json()) as { id: number };

    const clsRes = await api('/classes', {
      method: 'POST',
      body: JSON.stringify({
        name: '1ère 1',
        academicYearId: yr.id,
        levelId: lvl.id,
        seriesId: serS.id,
        capacity: 40,
      }),
    });
    const cls = (await clsRes.json()) as { id: number };

    // Create two homonyms with different birth dates & matricules
    await api('/students', {
      method: 'POST',
      body: JSON.stringify({
        matricule: 'PERM-900',
        firstName: 'Jean',
        lastName: 'Dupont',
        gender: 'M',
        dateOfBirth: '2010-08-20',
        initialEnrollment: { academicYearId: yr.id, classId: cls.id },
      }),
    });
    await api('/students', {
      method: 'POST',
      body: JSON.stringify({
        matricule: 'PERM-100',
        firstName: 'Jean',
        lastName: 'Dupont',
        gender: 'M',
        dateOfBirth: '2010-02-10',
        initialEnrollment: { academicYearId: yr.id, classId: cls.id },
      }),
    });

    const rosterRes = await api(`/classes/${cls.id}/students`);
    expect(rosterRes.status).toBe(200);
    const roster = (await rosterRes.json()) as {
      students: Array<{ matricule: string; classOrderNumber: number; dateOfBirth: string }>;
    };
    expect(roster.students.length).toBe(2);
    expect(roster.students[0].classOrderNumber).toBe(1);
    expect(roster.students[0].matricule).toBe('PERM-100');
    expect(roster.students[1].classOrderNumber).toBe(2);
    expect(roster.students[1].matricule).toBe('PERM-900');
  });

  it('B. Tri des matières selon le vrai code de série (même avec un nom de classe neutre) sans doublons', async () => {
    const yearsRes = await api('/academic-years');
    const years = (await yearsRes.json()) as { items: Array<{ id: number; terms: Array<{ id: number }> }> };
    const yr = years.items[0];
    const termId = yr.terms[0].id;

    const classesRes = await api('/classes');
    const cls = ((await classesRes.json()) as { items: Array<{ id: number; name: string }> }).items[0];
    expect(cls.name).toBe('1ère 1'); // Neutral name without 'S' token!

    const subLitRes = await api('/subjects', {
      method: 'POST',
      body: JSON.stringify({
        code: 'PHILO',
        name: 'Philosophie',
        department: 'Lettres',
        seriesGroup: 'LITERARY',
        displayOrder: 1,
        defaultCoefficient: 2,
      }),
    });
    const subLit = (await subLitRes.json()) as { id: number };

    const subSciRes = await api('/subjects', {
      method: 'POST',
      body: JSON.stringify({
        code: 'MATHS',
        name: 'Mathématiques',
        department: 'Sciences',
        seriesGroup: 'SCIENTIFIC',
        displayOrder: 2,
        defaultCoefficient: 5,
      }),
    });
    const subSci = (await subSciRes.json()) as { id: number };

    // Assign literary first, scientific second
    const a1 = await api(`/subjects/classes/${cls.id}`, {
      method: 'POST',
      body: JSON.stringify({ subjectId: subLit.id, coefficient: 2, weeklyHours: 3, isOptional: false }),
    });
    expect(a1.status).toBe(201);
    const a2 = await api(`/subjects/classes/${cls.id}`, {
      method: 'POST',
      body: JSON.stringify({ subjectId: subSci.id, coefficient: 5, weeklyHours: 6, isOptional: false }),
    });
    expect(a2.status).toBe(201);

    // Verify class term summary orders SCIENTIFIC before LITERARY
    const summaryRes = await api(`/grades/class-summary?classId=${cls.id}&termId=${termId}`);
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as { subjects: Array<{ subjectCode: string }> };
    expect(summary.subjects.map((s) => s.subjectCode)).toEqual(['MATHS', 'PHILO']);

    // Verify generated report card detail preserves series order and zero duplicates
    const genRes = await api('/report-cards/generate', {
      method: 'POST',
      body: JSON.stringify({ classId: cls.id, termId }),
    });
    expect(genRes.status).toBe(201);

    const listCardsRes = await api(`/report-cards/class?classId=${cls.id}&termId=${termId}`);
    const listCards = (await listCardsRes.json()) as { items: Array<{ id: number }> };
    expect(listCards.items.length).toBeGreaterThan(0);

    const detailRes = await api(`/report-cards/${listCards.items[0].id}`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as { subjects: Array<{ subjectCode: string }> };
    expect(detail.subjects.map((s) => s.subjectCode)).toEqual(['MATHS', 'PHILO']);
  });

  it('C. Gestion multi-parents/tuteurs : création multiple, contact principal unique, modification, dissociation', async () => {
    const createRes = await api('/students', {
      method: 'POST',
      body: JSON.stringify({
        firstName: 'Sofia',
        lastName: 'Rabe',
        gender: 'F',
        dateOfBirth: '2011-04-02',
        guardians: [
          {
            firstName: 'Paul',
            lastName: 'Rabe',
            phone: '0341111111',
            email: 'paul@exemple.local',
            address: 'Lot II A',
            profession: 'Ingénieur',
            relationship: 'FATHER',
            isPrimaryContact: true,
          },
          {
            firstName: 'Claire',
            lastName: 'Rabe',
            phone: '0342222222',
            email: 'claire@exemple.local',
            address: 'Lot II A',
            profession: 'Médecin',
            relationship: 'MOTHER',
            isPrimaryContact: false,
          },
        ],
      }),
    });
    expect(createRes.status).toBe(201);
    const student = (await createRes.json()) as {
      id: number;
      guardians: Array<{
        guardianId: number;
        firstName: string;
        relationship: string;
        isPrimaryContact: boolean;
        profession?: string;
        address?: string;
      }>;
    };
    expect(student.guardians.length).toBe(2);
    expect(student.guardians.filter((g) => g.isPrimaryContact).length).toBe(1);
    expect(student.guardians[0].firstName).toBe('Paul');
    expect(student.guardians[0].profession).toBe('Ingénieur');

    const mother = student.guardians.find((g) => g.relationship === 'MOTHER')!;
    expect(mother).toBeDefined();

    // Switch primary contact atomically to Mother
    const switchRes = await api(`/guardians/${mother.guardianId}/students`, {
      method: 'POST',
      body: JSON.stringify({
        studentId: student.id,
        relationship: 'MOTHER',
        isPrimaryContact: true,
        hasLegalCustody: true,
        canPickup: true,
      }),
    });
    expect(switchRes.status).toBe(200);

    // Edit guardian contact details
    const patchRes = await api(`/guardians/${mother.guardianId}`, {
      method: 'PATCH',
      body: JSON.stringify({ secondaryPhone: '0339999999', profession: 'Chirurgienne' }),
    });
    expect(patchRes.status).toBe(200);

    const refreshed = (await (await api(`/students/${student.id}`)).json()) as {
      id: number;
      guardians: Array<{
        guardianId: number;
        firstName: string;
        relationship: string;
        isPrimaryContact: boolean;
        profession?: string;
        address?: string;
        secondaryPhone?: string;
      }>;
    };
    const primaries = refreshed.guardians.filter((g) => g.isPrimaryContact);
    expect(primaries.length).toBe(1);
    expect(primaries[0].guardianId).toBe(mother.guardianId);
    expect(primaries[0].profession).toBe('Chirurgienne');
    expect(primaries[0].secondaryPhone).toBe('0339999999');

    // Unlink father cleanly
    const father = refreshed.guardians.find((g) => g.relationship === 'FATHER')!;
    const unlinkRes = await api(`/guardians/${father.guardianId}/students/${student.id}`, {
      method: 'DELETE',
    });
    expect(unlinkRes.status).toBe(200);

    const afterUnlink = (await (await api(`/students/${student.id}`)).json()) as typeof student;
    expect(afterUnlink.guardians.length).toBe(1);
    expect(afterUnlink.guardians[0].guardianId).toBe(mother.guardianId);
  });

  it('D. Planification des tâches : validation date/heure, non-perte en PATCH et vues À venir / En retard', async () => {
    expect(isValidCalendarDate('2026-02-28')).toBe(true);
    expect(isValidCalendarDate('2026-02-30')).toBe(false);
    expect(normalizeAndValidateScheduledAt('2026-12-30T14:30')).toBe('2026-12-30T14:30');
    expect(normalizeAndValidateScheduledAt('2026-12-30')).toBe('2026-12-30');
    expect(normalizeAndValidateScheduledAt('2026-12-30T25:00')).toBe('__INVALID__');
    expect(normalizeAndValidateScheduledAt('')).toBeNull();

    const overdueFlags = computeTaskTemporalFlags(
      { status: 'TODO', dueDate: '2020-01-01', scheduledAt: '2020-01-01T08:00' },
      new Date('2026-06-15T12:00:00')
    );
    expect(overdueFlags.isOverdue).toBe(true);
    expect(overdueFlags.isUpcoming).toBe(false);

    // Reject invalid scheduledAt
    const badRes = await api('/tasks', {
      method: 'POST',
      body: JSON.stringify({ title: 'Mauvaise date', scheduledAt: '2026-02-31T09:00' }),
    });
    expect(badRes.status).toBe(400);

    // Create task with distinct scheduledAt and dueDate
    const createRes = await api('/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Conseil de classe T1',
        priority: 'HIGH',
        scheduledAt: '2027-01-15T09:30',
        dueDate: '2027-01-20',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; scheduledAt: string; dueDate: string };
    expect(created.scheduledAt).toBe('2027-01-15T09:30');
    expect(created.dueDate).toBe('2027-01-20');

    // Partial PATCH must NOT wipe scheduledAt or dueDate
    const patchRes = await api(`/tasks/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'IN_PROGRESS' }),
    });
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()) as { status: string; scheduledAt: string; dueDate: string };
    expect(updated.status).toBe('IN_PROGRESS');
    expect(updated.scheduledAt).toBe('2027-01-15T09:30');
    expect(updated.dueDate).toBe('2027-01-20');

    // Create overdue task & check view filters
    await api('/tasks', {
      method: 'POST',
      body: JSON.stringify({ title: 'Tâche en retard', dueDate: '2020-01-10' }),
    });

    const overdueList = (await (await api('/tasks?view=overdue')).json()) as {
      items: Array<{ title: string }>;
    };
    expect(overdueList.items.some((t) => t.title === 'Tâche en retard')).toBe(true);
    expect(overdueList.items.some((t) => t.title === 'Conseil de classe T1')).toBe(false);

    const upcomingList = (await (await api('/tasks?view=upcoming')).json()) as {
      items: Array<{ title: string }>;
    };
    expect(upcomingList.items.some((t) => t.title === 'Conseil de classe T1')).toBe(true);

    // Notifications still generated
    const inbox = (await (await api('/tasks/inbox')).json()) as { unreadCount: number };
    expect(inbox.unreadCount).toBeGreaterThanOrEqual(2);
  });

  it('E. Bulletins PDF (2-up portrait & paysage) : sans fond bleu, devise centrée, gestion multi-pages pour >20 matières', async () => {
    const header = {
      schoolName: 'Lycée Test Finalisation',
      schoolSlogan: 'Excellence et Discipline',
      headerSubtitle: 'Enseignement secondaire',
      address: '10 Avenue de la République',
      phone: '020 22 000 00',
      email: 'contact@test.local',
    };

    const manyCard = makeMockCard(24, { isFinalTerm: false });
    const twoUpBuf = await renderClassReportCardsTwoUpPdf([manyCard, makeMockCard(8)], header);
    expect(twoUpBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(countPdfPages(twoUpBuf)).toBeGreaterThanOrEqual(2); // Overflow continuation page emitted!

    const finalCard = makeMockCard(24, {
      isFinalTerm: true,
      termName: 'Trimestre 3',
      annualSummary: {
        periods: [
          {
            termId: 1,
            termName: 'Trimestre 1',
            orderIndex: 1,
            studentAverage: 14,
            cohortAverage: 12,
            rank: 2,
            totalStudents: 30,
            absencesCount: 0,
            latesCount: 0,
            honorMention: 'Tableau d’honneur',
          },
          {
            termId: 2,
            termName: 'Trimestre 2',
            orderIndex: 2,
            studentAverage: 14.5,
            cohortAverage: 12.2,
            rank: 2,
            totalStudents: 30,
            absencesCount: 1,
            latesCount: 0,
            honorMention: 'Tableau d’honneur',
          },
        ],
        annualAverage: 14.25,
        cohortAnnualAverage: 12.1,
        annualRank: 2,
        cohortTotalStudents: 30,
        annualHonorMention: 'Tableau d’honneur',
        subjectAnnualAverages: makeMockCard(24).subjects.map((s) => ({
          subjectCode: s.subjectCode,
          subjectName: s.subjectName,
          coefficient: s.coefficient,
          periodAverages: [
            { termId: 1, termName: 'Trimestre 1', average: 14 },
            { termId: 2, termName: 'Trimestre 2', average: 14.5 },
          ],
          annualAverage: 14.25,
          cohortAnnualAverage: 12.1,
        })),
      },
    });
    const landscapeSingle = await buildReportCardPdfBuffer(finalCard, header);
    expect(landscapeSingle.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(countPdfPages(landscapeSingle)).toBeGreaterThanOrEqual(2);

    const landscapeBatch = await buildBatchReportCardsPdfBuffer([manyCard, makeMockCard(10)], header);
    expect(landscapeBatch.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(countPdfPages(landscapeBatch)).toBeGreaterThanOrEqual(2);

    // Ensure no unwanted blue header fills remain in either PDF renderer source
    const pdf2upSrc = fs.readFileSync('src/server/modules/report-cards/report-card-2up.pdf.ts', 'utf8');
    expect(pdf2upSrc).not.toContain('#eef4ff');
    expect(pdf2upSrc).not.toContain('#1e4ed8');
    expect(pdf2upSrc).not.toContain('Math.min(card.subjects.length, 13)');
    expect(pdf2upSrc).toContain('« ${clean} »');

    const pdfLandSrc = fs.readFileSync('src/server/modules/report-cards/report-card.pdf.ts', 'utf8');
    expect(pdfLandSrc).not.toContain('#EEF2FF');
    expect(pdfLandSrc).not.toContain('#E0E7FF');
    expect(pdfLandSrc).not.toContain('#818CF8');
    expect(pdfLandSrc).toContain('« ${clean} »');
  });

  it('F. Transitions de navigation sortie -> entrée branchées dans App.tsx', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    expect(appSrc).toContain('animate-page-out');
    expect(appSrc).toContain('animate-page-in');
    expect(appSrc).toContain('prefers-reduced-motion: reduce');
  });
});
