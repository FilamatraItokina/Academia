import 'dotenv/config';
import { and, count, eq, inArray } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import { db } from './index.ts';
import {
  academicYears,
  assessments,
  auditLogs,
  classes,
  classrooms,
  classSubjects,
  enrollments,
  grades,
  guardians,
  levels,
  reportCards,
  reportCardSubjectRemarks,
  roles,
  schoolEvents,
  schoolSettings,
  series,
  studentAttendances,
  studentGuardians,
  students,
  subjects,
  teachers,
  terms,
  userRoles,
  users,
} from './schema.ts';
import { ensureFoundationSeeded } from '../server/config/rbac.ts';
import {
  assignClassRanks,
  computeWeightedGeneralAverage,
  computeWeightedSubjectAverage,
} from '../server/modules/grades/grade.service.ts';
import { computeHonorMention } from '../server/modules/report-cards/report-card.service.ts';

// Deterministic PRNG for reproducible, natural-looking fictional data
function createRng(seed = 20261130) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDaysIso(baseIso: string, deltaDays: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function isWeekday(isoDate: string): boolean {
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function roundHalf(val: number): number {
  return Math.round(val * 2) / 2;
}

const FIRST_NAMES_M = [
  'Lucas', 'Nathan', 'Hery', 'Mamy', 'Rija', 'Tojo', 'Lanto', 'Tahiry', 'Feno', 'Nomena',
  'Sitraka', 'Andry', 'Kanto', 'Naina', 'Tantely', 'Enzo', 'Gabriel', 'Raphaël', 'Hugo', 'Théo',
  'Léo', 'Arthur', 'Jules', 'Adam', 'Noah', 'Sacha', 'Maël', 'Yanis', 'Ilyes', 'Rayan',
  'Tiana', 'Njaka', 'Hasina', 'Toky', 'Aina', 'Zo', 'Mickaël', 'Dylan', 'Kévin', 'Romain',
];

const FIRST_NAMES_F = [
  'Camille', 'Emma', 'Chloé', 'Inès', 'Léa', 'Manon', 'Jade', 'Lina', 'Mialy', 'Fanja',
  'Soa', 'Volatiana', 'Hanitra', 'Sahondra', 'Harena', 'Ny Aina', 'Mirana', 'Koloina', 'Miora', 'Rindra',
  'Zoé', 'Sarah', 'Alice', 'Clara', 'Eva', 'Juliette', 'Louna', 'Ambre', 'Nina', 'Maëlys',
  'Vola', 'Tsiky', 'Fara', 'Onja', 'Bako', 'Lova', 'Anja', 'Sariaka', 'Noro', 'Lanto',
];

const LAST_NAMES = [
  'Rakotomalala', 'Randrianarisoa', 'Razafindrakoto', 'Andrianjafy', 'Raveloson', 'Rajaonarivelo',
  'Rasolofo', 'Rakotozafy', 'Raharison', 'Ramaroson', 'Ratsimba', 'Andriamampianina',
  'Moreau', 'Lefèvre', 'Laurent', 'Bernard', 'Garnier', 'Petit', 'Durand', 'Dubois',
  'Leroy', 'Roux', 'Fournier', 'Mercier', 'Dupont', 'Lambert', 'Fontaine', 'Chevalier',
  'Benali', 'Diallo', 'Ndiaye', 'Kone', 'Boucher', 'Girard', 'Marchand', 'Morin',
  'Ranaivo', 'Rabe', 'Ramanantsoa', 'Razanakoto',
];

const CITIES = [
  'Antananarivo', 'Toamasina', 'Antsirabe', 'Fianarantsoa', 'Mahajanga', 'Lyon', 'Paris', 'Toulouse',
];

const STREETS = [
  'Rue des Lilas', 'Avenue de l’Indépendance', 'Rue Jean Jaurès', 'Allée des Flamboyants',
  'Boulevard Rainilaiarivony', 'Impasse des Jacarandas', 'Rue Pasteur', 'Avenue Victor Hugo',
  'Lot II M 45 Bis', 'Résidence Les Acacias',
];

const PROFESSIONS = [
  'Ingénieur informatique', 'Médecin généraliste', 'Commerçant(e)', 'Enseignant(e)',
  'Comptable', 'Architecte', 'Pharmacien(ne)', 'Cadre bancaire', 'Entrepreneur', 'Fonctionnaire',
  'Avocat(e)', 'Infirmier(ère)', 'Chef de projet', 'Consultant(e)',
];

const ABSENCE_REASONS = [
  'Fièvre signalée par la famille',
  'Rendez-vous médical',
  'Certificat médical transmis',
  'Contrainte familiale exceptionnelle',
  'Problème de transport scolaire',
  'Rendez-vous orthodontiste',
];

const LATE_REASONS = [
  'Retard bus ligne 4',
  'Embouteillage matinal',
  'Panne de réveil',
  'Rendez-vous infirmerie',
];

export interface SeedSummary {
  users: number;
  academicYears: number;
  classes: number;
  teachers: number;
  subjects: number;
  classSubjects: number;
  students: number;
  guardians: number;
  enrollments: number;
  attendances: number;
  events: number;
  assessments: number;
  grades: number;
  reportCards: number;
  auditLogs: number;
}

export async function seedDemoData(): Promise<SeedSummary> {
  const rng = createRng(20261130);
  const todayIso = new Date().toISOString().slice(0, 10);

  await ensureFoundationSeeded();

  // 1. Update school settings with complete contact details if still blank
  const existingSettings = await db.select().from(schoolSettings).limit(1);
  if (existingSettings[0]) {
    const s = existingSettings[0];
    if (!s.address || !s.phone || !s.email) {
      await db
        .update(schoolSettings)
        .set({
          address: s.address || '24 Avenue de l’Université, 101 Antananarivo',
          phone: s.phone || '+261 20 22 418 90',
          email: s.email || 'direction@lycee-academia.edu',
          updatedAt: new Date(),
        })
        .where(eq(schoolSettings.id, s.id));
    }
  }

  // 2. Demo staff / teacher / parent / student accounts (preserve existing Firebase accounts!)
  const allRoles = await db.select().from(roles);
  const roleIdByCode = new Map(allRoles.map((r) => [r.code, r.id]));

  const demoUsersSpec = [
    { email: 'hery.rakoto@academia.edu', firstName: 'Hery', lastName: 'Rakotomalala', phone: '034 11 204 01', role: 'PRINCIPAL' },
    { email: 'claire.moreau@academia.edu', firstName: 'Claire', lastName: 'Moreau', phone: '034 11 204 02', role: 'SECRETARY' },
    { email: 'jean.randria@academia.edu', firstName: 'Jean-Luc', lastName: 'Randrianarisoa', phone: '034 11 204 03', role: 'ACCOUNTANT' },
    { email: 'marc.delacroix@academia.edu', firstName: 'Marc', lastName: 'Delacroix', phone: '034 11 204 04', role: 'SUPERVISOR' },
    { email: 'fanja.rasoa@academia.edu', firstName: 'Fanja', lastName: 'Rasolofo', phone: '034 11 204 05', role: 'SUPERVISOR' },
    { email: 'sophie.laurent@academia.edu', firstName: 'Sophie', lastName: 'Laurent', phone: '034 22 301 01', role: 'TEACHER' },
    { email: 'tiana.andriamanana@academia.edu', firstName: 'Tiana', lastName: 'Andriamanana', phone: '034 22 301 02', role: 'TEACHER' },
    { email: 'lucas.bernard@academia.edu', firstName: 'Lucas', lastName: 'Bernard', phone: '034 22 301 03', role: 'TEACHER' },
    { email: 'nadia.benali@academia.edu', firstName: 'Nadia', lastName: 'Benali', phone: '034 22 301 04', role: 'TEACHER' },
    { email: 'tahina.razafindrakoto@academia.edu', firstName: 'Tahina', lastName: 'Razafindrakoto', phone: '034 22 301 05', role: 'TEACHER' },
    { email: 'david.lefevre@academia.edu', firstName: 'David', lastName: 'Lefèvre', phone: '034 22 301 06', role: 'TEACHER' },
    { email: 'parent.ravelo@academia.edu', firstName: 'Andry', lastName: 'Raveloson', phone: '032 45 810 11', role: 'PARENT' },
    { email: 'parent.dupont@academia.edu', firstName: 'Hélène', lastName: 'Dupont', phone: '032 45 810 12', role: 'PARENT' },
    { email: 'parent.rajaona@academia.edu', firstName: 'Miora', lastName: 'Rajaonarivelo', phone: '032 45 810 13', role: 'PARENT' },
    { email: 'eleve.lanto@academia.edu', firstName: 'Lanto', lastName: 'Raveloson', phone: '033 18 552 01', role: 'STUDENT' },
    { email: 'eleve.camille@academia.edu', firstName: 'Camille', lastName: 'Dupont', phone: '033 18 552 02', role: 'STUDENT' },
  ];

  const userIdByEmail = new Map<string, number>();
  const existingUsers = await db.select().from(users);
  for (const u of existingUsers) {
    userIdByEmail.set(u.email, u.id);
  }

  for (const spec of demoUsersSpec) {
    let uid = userIdByEmail.get(spec.email);
    if (!uid) {
      const inserted = await db
        .insert(users)
        .values({
          uid: null,
          email: spec.email,
          firstName: spec.firstName,
          lastName: spec.lastName,
          phone: spec.phone,
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });
      if (inserted[0]) {
        uid = inserted[0].id;
      } else {
        const found = await db.select({ id: users.id }).from(users).where(eq(users.email, spec.email)).limit(1);
        uid = found[0]?.id;
      }
      if (uid) userIdByEmail.set(spec.email, uid);
    }
    const roleId = roleIdByCode.get(spec.role);
    if (uid && roleId) {
      await db.insert(userRoles).values({ userId: uid, roleId }).onConflictDoNothing();
    }
  }

  const allUsersNow = await db.select().from(users);
  const adminActor = allUsersNow.find((u) => u.email === 'mirindrafilamatra@gmail.com') ?? allUsersNow[0];
  const principalId = userIdByEmail.get('hery.rakoto@academia.edu') ?? adminActor.id;
  const supervisorId = userIdByEmail.get('marc.delacroix@academia.edu') ?? adminActor.id;

  // 3. Academic Years & Terms (preserve 2026-2027 ACTIVE, add 2025-2026 CLOSED)
  let year2026 = (
    await db.select().from(academicYears).where(eq(academicYears.name, '2026-2027')).limit(1)
  )[0];

  if (!year2026) {
    const inserted = await db
      .insert(academicYears)
      .values({
        name: '2026-2027',
        startDate: '2026-09-01',
        endDate: '2027-06-30',
        status: 'ACTIVE',
      })
      .returning();
    year2026 = inserted[0];
  }

  const termDefs2026 = [
    { name: 'Trimestre 1', orderIndex: 1, startDate: '2026-09-01', endDate: '2026-12-09', isCurrent: true },
    { name: 'Trimestre 2', orderIndex: 2, startDate: '2026-12-10', endDate: '2027-03-19', isCurrent: false },
    { name: 'Trimestre 3', orderIndex: 3, startDate: '2027-03-20', endDate: '2027-06-30', isCurrent: false },
  ];
  for (const td of termDefs2026) {
    await db
      .insert(terms)
      .values({
        academicYearId: year2026.id,
        name: td.name,
        termType: 'TRIMESTER',
        orderIndex: td.orderIndex,
        startDate: td.startDate,
        endDate: td.endDate,
        isCurrent: td.isCurrent,
      })
      .onConflictDoNothing({ target: [terms.academicYearId, terms.orderIndex] });
  }

  let year2025 = (
    await db.select().from(academicYears).where(eq(academicYears.name, '2025-2026')).limit(1)
  )[0];
  if (!year2025) {
    const inserted = await db
      .insert(academicYears)
      .values({
        name: '2025-2026',
        startDate: '2025-09-01',
        endDate: '2026-06-30',
        status: 'CLOSED',
        closedAt: new Date('2026-07-10T16:00:00Z'),
      })
      .returning();
    year2025 = inserted[0];
  }

  const termDefs2025 = [
    { name: 'Trimestre 1', orderIndex: 1, startDate: '2025-09-01', endDate: '2025-12-12', isCurrent: false },
    { name: 'Trimestre 2', orderIndex: 2, startDate: '2026-01-05', endDate: '2026-03-27', isCurrent: false },
    { name: 'Trimestre 3', orderIndex: 3, startDate: '2026-04-13', endDate: '2026-06-30', isCurrent: false },
  ];
  for (const td of termDefs2025) {
    await db
      .insert(terms)
      .values({
        academicYearId: year2025.id,
        name: td.name,
        termType: 'TRIMESTER',
        orderIndex: td.orderIndex,
        startDate: td.startDate,
        endDate: td.endDate,
        isCurrent: td.isCurrent,
      })
      .onConflictDoNothing({ target: [terms.academicYearId, terms.orderIndex] });
  }

  const terms2026 = await db.select().from(terms).where(eq(terms.academicYearId, year2026.id));
  const term1 = terms2026.find((t) => t.orderIndex === 1)!;
  const term2 = terms2026.find((t) => t.orderIndex === 2)!;

  // 4. Levels, Series, Classrooms
  // Keep existing level 'T' at orderIndex 7 so Terminale sorts after 6e..1ere
  const existingLevelT = (await db.select().from(levels).where(eq(levels.code, 'T')).limit(1))[0];
  if (existingLevelT && existingLevelT.orderIndex !== 7) {
    await db.update(levels).set({ orderIndex: 7 }).where(eq(levels.id, existingLevelT.id));
  }

  const levelSpecs = [
    { code: '6E', name: 'Sixième (6e)', cycle: 'COLLEGE', orderIndex: 1 },
    { code: '5E', name: 'Cinquième (5e)', cycle: 'COLLEGE', orderIndex: 2 },
    { code: '4E', name: 'Quatrième (4e)', cycle: 'COLLEGE', orderIndex: 3 },
    { code: '3E', name: 'Troisième (3e)', cycle: 'COLLEGE', orderIndex: 4 },
    { code: '2NDE', name: 'Seconde', cycle: 'LYCEE', orderIndex: 5 },
    { code: '1ERE', name: 'Première', cycle: 'LYCEE', orderIndex: 6 },
    ...(existingLevelT ? [] : [{ code: 'TLE', name: 'Terminale', cycle: 'LYCEE', orderIndex: 7 }]),
  ];
  for (const lv of levelSpecs) {
    await db.insert(levels).values(lv).onConflictDoNothing({ target: levels.code });
  }
  const allLevels = await db.select().from(levels);
  const levelByCode = new Map(allLevels.map((l) => [l.code, l]));
  const tleLevel = levelByCode.get('T') ?? levelByCode.get('TLE')!;

  const seriesSpecs = [
    { code: 'GEN', name: 'Générale', description: 'Tronc commun général (Collège & Seconde)' },
    { code: 'L', name: 'Littéraire (L)', description: 'Série littéraire, langues et philosophie' },
    { code: 'ES', name: 'Économique & Sociale (ES)', description: 'Sciences économiques, sociales et mathématiques' },
    { code: 'S', name: 'Scientifique (S)', description: 'Mathématiques, physique-chimie et SVT' },
  ];
  for (const s of seriesSpecs) {
    await db.insert(series).values(s).onConflictDoNothing({ target: series.code });
  }
  const allSeries = await db.select().from(series);
  const seriesByCode = new Map(allSeries.map((s) => [s.code, s]));

  const classroomSpecs = [
    { code: 'A101', name: 'Salle A101', building: 'Bâtiment A (Collège)', capacity: 32, roomType: 'CLASSROOM' },
    { code: 'A102', name: 'Salle A102', building: 'Bâtiment A (Collège)', capacity: 32, roomType: 'CLASSROOM' },
    { code: 'A103', name: 'Salle A103', building: 'Bâtiment A (Collège)', capacity: 32, roomType: 'CLASSROOM' },
    { code: 'A201', name: 'Salle A201', building: 'Bâtiment A (Collège)', capacity: 34, roomType: 'CLASSROOM' },
    { code: 'A202', name: 'Salle A202', building: 'Bâtiment A (Collège)', capacity: 34, roomType: 'CLASSROOM' },
    { code: 'B101', name: 'Salle B101', building: 'Bâtiment B (Lycée)', capacity: 36, roomType: 'CLASSROOM' },
    { code: 'B102', name: 'Salle B102', building: 'Bâtiment B (Lycée)', capacity: 34, roomType: 'CLASSROOM' },
    { code: 'B201', name: 'Salle B201', building: 'Bâtiment B (Lycée)', capacity: 32, roomType: 'CLASSROOM' },
    { code: 'B202', name: 'Salle B202', building: 'Bâtiment B (Lycée)', capacity: 30, roomType: 'CLASSROOM' },
    { code: 'LAB-PHY', name: 'Labo Physique-Chimie', building: 'Pôle Sciences', capacity: 28, roomType: 'LAB' },
    { code: 'LAB-SVT', name: 'Labo Sciences & SVT', building: 'Pôle Sciences', capacity: 28, roomType: 'LAB' },
    { code: 'INFO-01', name: 'Salle Informatique NSI', building: 'Pôle Numérique', capacity: 30, roomType: 'IT_ROOM' },
    { code: 'AMPHI-01', name: 'Amphithéâtre Central', building: 'Pavillon Central', capacity: 120, roomType: 'EXAM_HALL' },
  ];
  for (const cr of classroomSpecs) {
    await db.insert(classrooms).values(cr).onConflictDoNothing({ target: classrooms.code });
  }
  const allClassrooms = await db.select().from(classrooms);
  const roomByCode = new Map(allClassrooms.map((r) => [r.code, r]));

  // 5. Classes (2026-2027 active + 2025-2026 historical)
  interface ClassSeedConfig {
    name: string;
    levelId: number;
    seriesId: number | null;
    classroomId: number | null;
    capacity: number;
    targetStudents: number;
    avgTier: number; // baseline /20 for realistic differentiation
    attendanceRate: number;
    cycle: 'COLLEGE' | 'LYCEE';
    seriesCode: string;
  }

  const activeClassConfigs: ClassSeedConfig[] = [
    {
      name: '6e A',
      levelId: levelByCode.get('6E')!.id,
      seriesId: seriesByCode.get('GEN')!.id,
      classroomId: roomByCode.get('A101')!.id,
      capacity: 20,
      targetStudents: 18,
      avgTier: 14.5,
      attendanceRate: 0.96,
      cycle: 'COLLEGE',
      seriesCode: 'GEN',
    },
    {
      name: '6e B',
      levelId: levelByCode.get('6E')!.id,
      seriesId: seriesByCode.get('GEN')!.id,
      classroomId: roomByCode.get('A102')!.id,
      capacity: 20,
      targetStudents: 15,
      avgTier: 12.3,
      attendanceRate: 0.92,
      cycle: 'COLLEGE',
      seriesCode: 'GEN',
    },
    {
      name: '5e A',
      levelId: levelByCode.get('5E')!.id,
      seriesId: seriesByCode.get('GEN')!.id,
      classroomId: roomByCode.get('A103')!.id,
      capacity: 22,
      targetStudents: 19,
      avgTier: 12.9,
      attendanceRate: 0.93,
      cycle: 'COLLEGE',
      seriesCode: 'GEN',
    },
    {
      name: '4e A',
      levelId: levelByCode.get('4E')!.id,
      seriesId: seriesByCode.get('GEN')!.id,
      classroomId: roomByCode.get('A201')!.id,
      capacity: 22,
      targetStudents: 14,
      avgTier: 9.4,
      attendanceRate: 0.87,
      cycle: 'COLLEGE',
      seriesCode: 'GEN',
    },
    {
      name: '3e A',
      levelId: levelByCode.get('3E')!.id,
      seriesId: seriesByCode.get('GEN')!.id,
      classroomId: roomByCode.get('A202')!.id,
      capacity: 24,
      targetStudents: 22,
      avgTier: 14.2,
      attendanceRate: 0.95,
      cycle: 'COLLEGE',
      seriesCode: 'GEN',
    },
    {
      name: '2nde S',
      levelId: levelByCode.get('2NDE')!.id,
      seriesId: seriesByCode.get('GEN')!.id,
      classroomId: roomByCode.get('B101')!.id,
      capacity: 25,
      targetStudents: 19,
      avgTier: 11.7,
      attendanceRate: 0.91,
      cycle: 'LYCEE',
      seriesCode: 'GEN',
    },
    {
      name: '1ère S',
      levelId: levelByCode.get('1ERE')!.id,
      seriesId: seriesByCode.get('S')!.id,
      classroomId: roomByCode.get('B102')!.id,
      capacity: 24,
      targetStudents: 21,
      avgTier: 14.4,
      attendanceRate: 0.95,
      cycle: 'LYCEE',
      seriesCode: 'S',
    },
    {
      name: '1ère ES',
      levelId: levelByCode.get('1ERE')!.id,
      seriesId: seriesByCode.get('ES')!.id,
      classroomId: roomByCode.get('B201')!.id,
      capacity: 22,
      targetStudents: 14,
      avgTier: 11.2,
      attendanceRate: 0.89,
      cycle: 'LYCEE',
      seriesCode: 'ES',
    },
    {
      name: 'TS2',
      levelId: tleLevel.id,
      seriesId: seriesByCode.get('S')!.id,
      classroomId: roomByCode.get('S-TS2')?.id ?? roomByCode.get('B101')!.id,
      capacity: 35,
      targetStudents: 24,
      avgTier: 12.8,
      attendanceRate: 0.93,
      cycle: 'LYCEE',
      seriesCode: 'S',
    },
    {
      name: 'Tle L',
      levelId: tleLevel.id,
      seriesId: seriesByCode.get('L')!.id,
      classroomId: roomByCode.get('B202')!.id,
      capacity: 20,
      targetStudents: 13,
      avgTier: 12.1,
      attendanceRate: 0.90,
      cycle: 'LYCEE',
      seriesCode: 'L',
    },
  ];

  const activeClassRowMap = new Map<string, typeof classes.$inferSelect>();
  for (const cfg of activeClassConfigs) {
    await db
      .insert(classes)
      .values({
        name: cfg.name,
        academicYearId: year2026.id,
        levelId: cfg.levelId,
        seriesId: cfg.seriesId,
        classroomId: cfg.classroomId,
        capacity: cfg.capacity,
        isArchived: false,
      })
      .onConflictDoNothing({ target: [classes.academicYearId, classes.name] });

    const row = (
      await db
        .select()
        .from(classes)
        .where(and(eq(classes.academicYearId, year2026.id), eq(classes.name, cfg.name)))
        .limit(1)
    )[0];
    if (row) activeClassRowMap.set(cfg.name, row);
  }

  // Historical closed classes in 2025-2026
  const histClassSpecs = [
    { name: '3e A (2025)', levelId: levelByCode.get('3E')!.id, seriesId: seriesByCode.get('GEN')!.id, classroomId: roomByCode.get('A202')!.id, capacity: 30 },
    { name: 'Tle S (2025)', levelId: tleLevel.id, seriesId: seriesByCode.get('S')!.id, classroomId: roomByCode.get('B101')!.id, capacity: 32 },
  ];
  const histClassRows: Array<typeof classes.$inferSelect> = [];
  for (const hc of histClassSpecs) {
    await db
      .insert(classes)
      .values({
        name: hc.name,
        academicYearId: year2025.id,
        levelId: hc.levelId,
        seriesId: hc.seriesId,
        classroomId: hc.classroomId,
        capacity: hc.capacity,
        isArchived: false,
      })
      .onConflictDoNothing({ target: [classes.academicYearId, classes.name] });
    const row = (
      await db
        .select()
        .from(classes)
        .where(and(eq(classes.academicYearId, year2025.id), eq(classes.name, hc.name)))
        .limit(1)
    )[0];
    if (row) histClassRows.push(row);
  }

  // 6. Teachers (12 realistic teachers across disciplines & contracts)
  const teacherSpecs = [
    { code: 'ENS-2026-001', firstName: 'Sophie', lastName: 'Laurent', email: 'sophie.laurent@academia.edu', phone: '034 22 301 01', specialty: 'Mathématiques', qualification: 'Agrégée de Mathématiques', contractType: 'PERMANENT', hireDate: '2018-09-01' },
    { code: 'ENS-2026-002', firstName: 'Tiana', lastName: 'Andriamanana', email: 'tiana.andriamanana@academia.edu', phone: '034 22 301 02', specialty: 'Physique-Chimie', qualification: 'CAPEN Physique-Chimie', contractType: 'PERMANENT', hireDate: '2019-09-01' },
    { code: 'ENS-2026-003', firstName: 'Lucas', lastName: 'Bernard', email: 'lucas.bernard@academia.edu', phone: '034 22 301 03', specialty: 'Français & Littérature', qualification: 'Master Lettres Modernes', contractType: 'PERMANENT', hireDate: '2020-09-01' },
    { code: 'ENS-2026-004', firstName: 'Nadia', lastName: 'Benali', email: 'nadia.benali@academia.edu', phone: '034 22 301 04', specialty: 'Histoire-Géographie', qualification: 'CAPES Histoire-Géo', contractType: 'PERMANENT', hireDate: '2021-09-01' },
    { code: 'ENS-2026-005', firstName: 'Tahina', lastName: 'Razafindrakoto', email: 'tahina.razafindrakoto@academia.edu', phone: '034 22 301 05', specialty: 'Sciences de la Vie & Terre', qualification: 'Master Biologie', contractType: 'CONTRACT', hireDate: '2023-09-04' },
    { code: 'ENS-2026-006', firstName: 'David', lastName: 'Lefèvre', email: 'david.lefevre@academia.edu', phone: '034 22 301 06', specialty: 'Langues vivantes', qualification: 'Master Anglais', contractType: 'PERMANENT', hireDate: '2017-09-01' },
    { code: 'ENS-2026-007', firstName: 'Mialy', lastName: 'Rakotozafy', email: 'mialy.rakotozafy@academia.edu', phone: '034 22 301 07', specialty: 'Philosophie', qualification: 'Doctorat Philosophie', contractType: 'PART_TIME', hireDate: '2022-09-05' },
    { code: 'ENS-2026-008', firstName: 'Thomas', lastName: 'Garnier', email: 'thomas.garnier@academia.edu', phone: '034 22 301 08', specialty: 'Sciences Économiques', qualification: 'Master Économie', contractType: 'CONTRACT', hireDate: '2024-09-02' },
    { code: 'ENS-2026-009', firstName: 'Kanto', lastName: 'Raveloson', email: 'kanto.raveloson@academia.edu', phone: '034 22 301 09', specialty: 'Informatique & NSI', qualification: 'Ingénieur Informatique', contractType: 'PERMANENT', hireDate: '2021-09-01' },
    { code: 'ENS-2026-010', firstName: 'Patrick', lastName: 'Diallo', email: 'patrick.diallo@academia.edu', phone: '034 22 301 10', specialty: 'Éducation Physique (EPS)', qualification: 'STAPS / CAPEPS', contractType: 'PERMANENT', hireDate: '2019-09-01' },
    { code: 'ENS-2026-011', firstName: 'Elena', lastName: 'Morales', email: 'elena.morales@academia.edu', phone: '034 22 301 11', specialty: 'Langues vivantes', qualification: 'Master Espagnol', contractType: 'PART_TIME', hireDate: '2025-09-01' },
    { code: 'ENS-2026-012', firstName: 'Jean-Marc', lastName: 'Petit', email: 'jeanmarc.petit@academia.edu', phone: '034 22 301 12', specialty: 'Mathématiques', qualification: 'Licence Maths Appliquées', contractType: 'CONTRACT', hireDate: '2025-09-01' },
  ];

  for (const t of teacherSpecs) {
    await db
      .insert(teachers)
      .values({
        employeeCode: t.code,
        userId: userIdByEmail.get(t.email) ?? null,
        firstName: t.firstName,
        lastName: t.lastName,
        email: t.email,
        phone: t.phone,
        specialty: t.specialty,
        qualification: t.qualification,
        contractType: t.contractType,
        hireDate: t.hireDate,
        isActive: true,
      })
      .onConflictDoNothing({ target: teachers.employeeCode });
  }
  const allTeachers = await db.select().from(teachers);
  const teacherByCode = new Map(allTeachers.map((t) => [t.employeeCode, t]));

  // 7. Subjects & ClassSubjects
  const subjectSpecs = [
    { code: 'MATH', name: 'Mathématiques', department: 'Sciences', defaultCoefficient: '4.0', description: 'Algèbre, analyse, géométrie et probabilités' },
    { code: 'PHYS', name: 'Physique-Chimie', department: 'Sciences', defaultCoefficient: '3.0', description: 'Mécanique, électricité, chimie organique et optique' },
    { code: 'SVT', name: 'Sciences de la Vie et de la Terre', department: 'Sciences', defaultCoefficient: '2.5', description: 'Biologie cellulaire, génétique et géologie' },
    { code: 'FRAN', name: 'Français & Littérature', department: 'Lettres', defaultCoefficient: '4.0', description: 'Expression écrite, analyse littéraire et grammaire' },
    { code: 'HIST', name: 'Histoire-Géographie', department: 'Sciences Humaines', defaultCoefficient: '3.0', description: 'Histoire contemporaine, géopolitique et géographie' },
    { code: 'ANG', name: 'Anglais LV1', department: 'Langues', defaultCoefficient: '3.0', description: 'Compréhension, expression orale et écrite' },
    { code: 'ESP', name: 'Espagnol LV2', department: 'Langues', defaultCoefficient: '2.0', description: 'Langue vivante 2 et culture hispanique' },
    { code: 'PHIL', name: 'Philosophie', department: 'Lettres', defaultCoefficient: '3.0', description: 'Dissertation philosophique et étude de textes' },
    { code: 'SES', name: 'Sciences Économiques & Sociales', department: 'Sciences Humaines', defaultCoefficient: '4.0', description: 'Microéconomie, macroéconomie et sociologie' },
    { code: 'INFO', name: 'Informatique & Numérique', department: 'Numérique', defaultCoefficient: '2.0', description: 'Algorithmique, Python, web et bases de données' },
    { code: 'EPS', name: 'Éducation Physique & Sportive', department: 'Sport', defaultCoefficient: '1.0', description: 'Athlétisme, sports collectifs et endurance' },
  ];

  for (const sub of subjectSpecs) {
    await db
      .insert(subjects)
      .values({ ...sub, isActive: true })
      .onConflictDoNothing({ target: subjects.code });
  }
  const allSubjects = await db.select().from(subjects);
  const subjectByCode = new Map(allSubjects.map((s) => [s.code, s]));

  interface ProgramEntry {
    subjectCode: string;
    teacherCode: string;
    coefficient: string;
    weeklyHours: string;
    isOptional?: boolean;
  }

  function buildProgramForClass(cfg: ClassSeedConfig, index: number): ProgramEntry[] {
    const mathTeacher = index % 2 === 0 ? 'ENS-2026-001' : 'ENS-2026-012';
    if (cfg.cycle === 'COLLEGE') {
      return [
        { subjectCode: 'MATH', teacherCode: mathTeacher, coefficient: '4.0', weeklyHours: '4.5' },
        { subjectCode: 'FRAN', teacherCode: 'ENS-2026-003', coefficient: '4.0', weeklyHours: '4.5' },
        { subjectCode: 'HIST', teacherCode: 'ENS-2026-004', coefficient: '3.0', weeklyHours: '3.0' },
        { subjectCode: 'ANG', teacherCode: 'ENS-2026-006', coefficient: '2.5', weeklyHours: '3.0' },
        { subjectCode: 'SVT', teacherCode: 'ENS-2026-005', coefficient: '2.0', weeklyHours: '2.0' },
        { subjectCode: 'PHYS', teacherCode: 'ENS-2026-002', coefficient: '2.0', weeklyHours: '2.0' },
        { subjectCode: 'INFO', teacherCode: 'ENS-2026-009', coefficient: '1.5', weeklyHours: '1.5' },
        { subjectCode: 'EPS', teacherCode: 'ENS-2026-010', coefficient: '1.0', weeklyHours: '2.0' },
      ];
    }
    if (cfg.seriesCode === 'S') {
      return [
        { subjectCode: 'MATH', teacherCode: 'ENS-2026-001', coefficient: '5.0', weeklyHours: '6.0' },
        { subjectCode: 'PHYS', teacherCode: 'ENS-2026-002', coefficient: '5.0', weeklyHours: '5.0' },
        { subjectCode: 'SVT', teacherCode: 'ENS-2026-005', coefficient: '4.0', weeklyHours: '4.0' },
        { subjectCode: 'FRAN', teacherCode: 'ENS-2026-003', coefficient: '2.0', weeklyHours: '3.0' },
        { subjectCode: 'PHIL', teacherCode: 'ENS-2026-007', coefficient: '2.0', weeklyHours: '3.0' },
        { subjectCode: 'ANG', teacherCode: 'ENS-2026-006', coefficient: '2.0', weeklyHours: '2.5' },
        { subjectCode: 'HIST', teacherCode: 'ENS-2026-004', coefficient: '2.0', weeklyHours: '2.5' },
        { subjectCode: 'INFO', teacherCode: 'ENS-2026-009', coefficient: '2.0', weeklyHours: '2.0', isOptional: true },
        { subjectCode: 'EPS', teacherCode: 'ENS-2026-010', coefficient: '1.0', weeklyHours: '2.0' },
      ];
    }
    if (cfg.seriesCode === 'ES') {
      return [
        { subjectCode: 'SES', teacherCode: 'ENS-2026-008', coefficient: '5.0', weeklyHours: '5.5' },
        { subjectCode: 'MATH', teacherCode: 'ENS-2026-012', coefficient: '4.0', weeklyHours: '4.0' },
        { subjectCode: 'HIST', teacherCode: 'ENS-2026-004', coefficient: '4.0', weeklyHours: '4.0' },
        { subjectCode: 'FRAN', teacherCode: 'ENS-2026-003', coefficient: '3.0', weeklyHours: '3.5' },
        { subjectCode: 'ANG', teacherCode: 'ENS-2026-006', coefficient: '3.0', weeklyHours: '3.0' },
        { subjectCode: 'ESP', teacherCode: 'ENS-2026-011', coefficient: '2.0', weeklyHours: '2.0' },
        { subjectCode: 'EPS', teacherCode: 'ENS-2026-010', coefficient: '1.0', weeklyHours: '2.0' },
      ];
    }
    if (cfg.seriesCode === 'L') {
      return [
        { subjectCode: 'PHIL', teacherCode: 'ENS-2026-007', coefficient: '5.0', weeklyHours: '6.0' },
        { subjectCode: 'FRAN', teacherCode: 'ENS-2026-003', coefficient: '4.0', weeklyHours: '5.0' },
        { subjectCode: 'HIST', teacherCode: 'ENS-2026-004', coefficient: '4.0', weeklyHours: '4.0' },
        { subjectCode: 'ANG', teacherCode: 'ENS-2026-006', coefficient: '3.0', weeklyHours: '3.5' },
        { subjectCode: 'ESP', teacherCode: 'ENS-2026-011', coefficient: '3.0', weeklyHours: '3.0' },
        { subjectCode: 'MATH', teacherCode: 'ENS-2026-012', coefficient: '2.0', weeklyHours: '2.0' },
        { subjectCode: 'EPS', teacherCode: 'ENS-2026-010', coefficient: '1.0', weeklyHours: '2.0' },
      ];
    }
    // Seconde tronc commun
    return [
      { subjectCode: 'MATH', teacherCode: 'ENS-2026-001', coefficient: '4.0', weeklyHours: '4.5' },
      { subjectCode: 'PHYS', teacherCode: 'ENS-2026-002', coefficient: '3.0', weeklyHours: '3.0' },
      { subjectCode: 'SVT', teacherCode: 'ENS-2026-005', coefficient: '2.5', weeklyHours: '2.5' },
      { subjectCode: 'FRAN', teacherCode: 'ENS-2026-003', coefficient: '3.5', weeklyHours: '4.0' },
      { subjectCode: 'HIST', teacherCode: 'ENS-2026-004', coefficient: '3.0', weeklyHours: '3.0' },
      { subjectCode: 'ANG', teacherCode: 'ENS-2026-006', coefficient: '2.5', weeklyHours: '3.0' },
      { subjectCode: 'SES', teacherCode: 'ENS-2026-008', coefficient: '2.0', weeklyHours: '2.0' },
      { subjectCode: 'INFO', teacherCode: 'ENS-2026-009', coefficient: '2.0', weeklyHours: '2.0' },
      { subjectCode: 'EPS', teacherCode: 'ENS-2026-010', coefficient: '1.0', weeklyHours: '2.0' },
    ];
  }

  for (let i = 0; i < activeClassConfigs.length; i += 1) {
    const cfg = activeClassConfigs[i];
    const clsRow = activeClassRowMap.get(cfg.name);
    if (!clsRow) continue;
    const prog = buildProgramForClass(cfg, i);
    for (const p of prog) {
      const sub = subjectByCode.get(p.subjectCode);
      const tchr = teacherByCode.get(p.teacherCode);
      if (!sub) continue;
      await db
        .insert(classSubjects)
        .values({
          classId: clsRow.id,
          subjectId: sub.id,
          teacherId: tchr?.id ?? null,
          coefficient: p.coefficient,
          weeklyHours: p.weeklyHours,
          isOptional: p.isOptional ?? false,
        })
        .onConflictDoNothing({ target: [classSubjects.classId, classSubjects.subjectId] });
    }
  }

  // 8. Students, Enrollments, Guardians & Links
  const existingEnrollments2026 = await db
    .select()
    .from(enrollments)
    .where(and(eq(enrollments.academicYearId, year2026.id), eq(enrollments.status, 'ACTIVE')));

  const enrolledCountByClass = new Map<number, number>();
  for (const en of existingEnrollments2026) {
    enrolledCountByClass.set(en.classId, (enrolledCountByClass.get(en.classId) ?? 0) + 1);
  }

  const allExistingStudents = await db.select().from(students);
  let nextSeq2026 =
    allExistingStudents
      .map((s) => {
        const m = /^ETU-2026-(\d+)$/.exec(s.matricule);
        return m ? Number(m[1]) : 0;
      })
      .reduce((a, b) => Math.max(a, b), 0) + 1;

  const birthYearForClass: Record<string, number> = {
    '6e A': 2015,
    '6e B': 2015,
    '5e A': 2014,
    '4e A': 2013,
    '3e A': 2012,
    '2nde S': 2011,
    '1ère S': 2010,
    '1ère ES': 2010,
    TS2: 2009,
    'Tle L': 2009,
  };

  const createdNewStudentIds: Array<{ id: number; lastName: string; address: string }> = [];

  for (const cfg of activeClassConfigs) {
    const clsRow = activeClassRowMap.get(cfg.name);
    if (!clsRow) continue;
    const currentCount = enrolledCountByClass.get(clsRow.id) ?? 0;
    const toCreate = Math.max(0, cfg.targetStudents - currentCount);
    const baseBirthYear = birthYearForClass[cfg.name] ?? 2011;

    for (let k = 0; k < toCreate; k += 1) {
      const seq = nextSeq2026++;
      const matricule = `ETU-2026-${String(seq).padStart(4, '0')}`;
      const gender = rng() < 0.52 ? 'F' : 'M';

      // Bind two demo student accounts to specific first entries if not already bound
      let firstName: string;
      let lastName: string;
      let userId: number | null = null;
      let email: string;

      if (seq === 2 && !allExistingStudents.some((s) => s.userId === userIdByEmail.get('eleve.lanto@academia.edu'))) {
        firstName = 'Lanto';
        lastName = 'Raveloson';
        userId = userIdByEmail.get('eleve.lanto@academia.edu') ?? null;
        email = 'eleve.lanto@academia.edu';
      } else if (seq === 3 && !allExistingStudents.some((s) => s.userId === userIdByEmail.get('eleve.camille@academia.edu'))) {
        firstName = 'Camille';
        lastName = 'Dupont';
        userId = userIdByEmail.get('eleve.camille@academia.edu') ?? null;
        email = 'eleve.camille@academia.edu';
      } else {
        firstName =
          gender === 'F'
            ? FIRST_NAMES_F[Math.floor(rng() * FIRST_NAMES_F.length)]
            : FIRST_NAMES_M[Math.floor(rng() * FIRST_NAMES_M.length)];
        lastName = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
        const slug = `${firstName}.${lastName}.${seq}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9.]/g, '');
        email = `${slug}@eleves.academia.edu`;
      }

      const month = String(1 + Math.floor(rng() * 12)).padStart(2, '0');
      const day = String(1 + Math.floor(rng() * 28)).padStart(2, '0');
      const dob = `${baseBirthYear}-${month}-${day}`;
      const streetNum = 10 + Math.floor(rng() * 140);
      const address = `${streetNum} ${STREETS[Math.floor(rng() * STREETS.length)]}, ${CITIES[0]}`;
      const phone = `03${rng() < 0.5 ? '4' : '2'} ${10 + Math.floor(rng() * 89)} ${100 + Math.floor(rng() * 899)} ${10 + Math.floor(rng() * 89)}`;
      const medicalNotes =
        rng() < 0.08
          ? 'Asthme léger (inhalateur dans le sac)'
          : rng() < 0.06
            ? 'Allergie arachides'
            : '';

      const insertedStudent = await db
        .insert(students)
        .values({
          matricule,
          userId,
          firstName,
          lastName,
          gender,
          dateOfBirth: dob,
          placeOfBirth: CITIES[Math.floor(rng() * CITIES.length)],
          nationality: rng() < 0.72 ? 'Malagasy' : 'Française',
          address,
          phone,
          email,
          medicalNotes,
          isArchived: false,
        })
        .onConflictDoNothing({ target: students.matricule })
        .returning({ id: students.id });

      if (insertedStudent[0]) {
        const studentId = insertedStudent[0].id;
        createdNewStudentIds.push({ id: studentId, lastName, address });

        const enrollDay = String(1 + Math.floor(rng() * 14)).padStart(2, '0');
        await db
          .insert(enrollments)
          .values({
            studentId,
            academicYearId: year2026.id,
            classId: clsRow.id,
            enrollmentDate: `2026-09-${enrollDay}`,
            status: 'ACTIVE',
            notes: '',
          })
          .onConflictDoNothing({
            target: [enrollments.studentId, enrollments.academicYearId],
          });
      }
    }
  }

  // Alumni / historical enrollments in 2025-2026 if none exist yet
  const existing2025Enrollments = await db
    .select({ value: count() })
    .from(enrollments)
    .where(eq(enrollments.academicYearId, year2025.id));
  if (Number(existing2025Enrollments[0]?.value ?? 0) === 0 && histClassRows.length > 0) {
    for (let a = 1; a <= 12; a += 1) {
      const matricule = `ETU-2025-${String(a).padStart(4, '0')}`;
      const gender = a % 2 === 0 ? 'F' : 'M';
      const firstName =
        gender === 'F' ? FIRST_NAMES_F[(a * 3) % FIRST_NAMES_F.length] : FIRST_NAMES_M[(a * 3) % FIRST_NAMES_M.length];
      const lastName = LAST_NAMES[(a * 5) % LAST_NAMES.length];
      const isArchived = a > 10;

      const inserted = await db
        .insert(students)
        .values({
          matricule,
          firstName,
          lastName,
          gender,
          dateOfBirth: a % 2 === 0 ? '2008-04-14' : '2011-09-22',
          placeOfBirth: 'Antananarivo',
          nationality: 'Malagasy',
          address: `${20 + a} Avenue de l’Indépendance, Antananarivo`,
          phone: `034 80 100 ${String(a).padStart(2, '0')}`,
          email: `ancien.${a}@eleves.academia.edu`,
          medicalNotes: '',
          isArchived,
          archivedAt: isArchived ? new Date('2026-07-15T10:00:00Z') : null,
        })
        .onConflictDoNothing({ target: students.matricule })
        .returning({ id: students.id });

      if (inserted[0]) {
        const histCls = histClassRows[a % histClassRows.length];
        await db
          .insert(enrollments)
          .values({
            studentId: inserted[0].id,
            academicYearId: year2025.id,
            classId: histCls.id,
            enrollmentDate: '2025-09-02',
            status: 'COMPLETED',
            notes: 'Année scolaire clôturée avec succès',
          })
          .onConflictDoNothing({
            target: [enrollments.studentId, enrollments.academicYearId],
          });
      }
    }
  }

  // Ensure EVERY student has at least one primary guardian (including pre-existing student #1)
  const allStudentsNow = await db.select().from(students).where(eq(students.isArchived, false));
  const existingGuardianLinks = await db.select().from(studentGuardians);
  const linkedStudentIds = new Set(existingGuardianLinks.map((l) => l.studentId));
  const existingGuardiansList = await db.select().from(guardians);
  const guardianPoolByLastName = new Map<string, Array<typeof guardians.$inferSelect>>();
  for (const g of existingGuardiansList) {
    const arr = guardianPoolByLastName.get(g.lastName) ?? [];
    arr.push(g);
    guardianPoolByLastName.set(g.lastName, arr);
  }

  const parentUserEntries = [
    { email: 'parent.ravelo@academia.edu', firstName: 'Andry', lastName: 'Raveloson', phone: '032 45 810 11', profession: 'Ingénieur informatique' },
    { email: 'parent.dupont@academia.edu', firstName: 'Hélène', lastName: 'Dupont', phone: '032 45 810 12', profession: 'Architecte' },
    { email: 'parent.rajaona@academia.edu', firstName: 'Miora', lastName: 'Rajaonarivelo', phone: '032 45 810 13', profession: 'Pharmacienne' },
  ];

  for (const pu of parentUserEntries) {
    const uid = userIdByEmail.get(pu.email);
    if (!uid) continue;
    const already = existingGuardiansList.find((g) => g.userId === uid);
    if (!already) {
      const inserted = await db
        .insert(guardians)
        .values({
          userId: uid,
          firstName: pu.firstName,
          lastName: pu.lastName,
          email: pu.email,
          phone: pu.phone,
          secondaryPhone: '',
          address: '14 Allée des Flamboyants, Antananarivo',
          profession: pu.profession,
        })
        .returning();
      if (inserted[0]) {
        const arr = guardianPoolByLastName.get(pu.lastName) ?? [];
        arr.push(inserted[0]);
        guardianPoolByLastName.set(pu.lastName, arr);
      }
    }
  }

  let guardianCounter = existingGuardiansList.length + 1;
  for (const st of allStudentsNow) {
    if (linkedStudentIds.has(st.id)) continue;

    // 25% chance of sharing an existing guardian with same lastName (siblings!)
    const familyPool = guardianPoolByLastName.get(st.lastName) ?? [];
    let primaryGuardian =
      familyPool.length > 0 && rng() < 0.35
        ? familyPool[0]
        : undefined;

    if (!primaryGuardian) {
      const isMother = rng() < 0.55;
      const gFirstName = isMother
        ? FIRST_NAMES_F[Math.floor(rng() * FIRST_NAMES_F.length)]
        : FIRST_NAMES_M[Math.floor(rng() * FIRST_NAMES_M.length)];
      const gLastName = st.lastName;
      const idx = guardianCounter++;
      const phone = `03${idx % 2 === 0 ? '4' : '2'} ${20 + (idx % 75)} ${100 + ((idx * 17) % 890)} ${10 + (idx % 85)}`;
      const secondaryPhone = idx % 3 === 0 ? `033 ${15 + (idx % 70)} ${200 + (idx % 700)} ${10 + (idx % 80)}` : '';
      const slug = `${gFirstName}.${gLastName}.${idx}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9.]/g, '');

      const insertedG = await db
        .insert(guardians)
        .values({
          userId: null,
          firstName: gFirstName,
          lastName: gLastName,
          email: `${slug}@parents.academia.edu`,
          phone,
          secondaryPhone,
          address: st.address || 'Antananarivo',
          profession: PROFESSIONS[idx % PROFESSIONS.length],
        })
        .returning();
      primaryGuardian = insertedG[0];
      const arr = guardianPoolByLastName.get(gLastName) ?? [];
      arr.push(primaryGuardian);
      guardianPoolByLastName.set(gLastName, arr);
    }

    await db
      .insert(studentGuardians)
      .values({
        studentId: st.id,
        guardianId: primaryGuardian.id,
        relationship: rng() < 0.5 ? 'MOTHER' : 'FATHER',
        isPrimaryContact: true,
        hasLegalCustody: true,
        canPickup: true,
      })
      .onConflictDoNothing();
    linkedStudentIds.add(st.id);
  }

  // 9. Daily Attendance across the past 28 calendar days (weekdays only) ending on todayIso
  const activeEnrollments = await db
    .select({
      studentId: enrollments.studentId,
      classId: enrollments.classId,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.studentId, students.id))
    .where(
      and(
        eq(enrollments.academicYearId, year2026.id),
        eq(enrollments.status, 'ACTIVE'),
        eq(students.isArchived, false)
      )
    );

  const classConfigById = new Map<number, ClassSeedConfig>();
  for (const cfg of activeClassConfigs) {
    const clsRow = activeClassRowMap.get(cfg.name);
    if (clsRow) classConfigById.set(clsRow.id, cfg);
  }

  const schoolDates: string[] = [];
  for (let d = 32; d >= 0; d -= 1) {
    const iso = addDaysIso(todayIso, -d);
    if (isWeekday(iso) || iso === todayIso) {
      schoolDates.push(iso);
    }
  }

  const attendanceBatch: Array<typeof studentAttendances.$inferInsert> = [];
  for (let di = 0; di < schoolDates.length; di += 1) {
    const dateIso = schoolDates[di];
    const dayWave = Math.sin(di * 0.55) * 0.02; // natural fluctuation across days

    for (const en of activeEnrollments) {
      const cfg = classConfigById.get(en.classId);
      const basePresentRate = clamp((cfg?.attendanceRate ?? 0.92) + dayWave, 0.82, 0.985);
      const roll = rng();

      let status: 'PRESENT' | 'LATE' | 'EXCUSED' | 'ABSENT' = 'PRESENT';
      let isJustified = false;
      let reason = '';

      if (roll < basePresentRate) {
        status = 'PRESENT';
      } else if (roll < basePresentRate + 0.032) {
        status = 'LATE';
        reason = LATE_REASONS[Math.floor(rng() * LATE_REASONS.length)];
      } else if (roll < basePresentRate + 0.058) {
        status = 'EXCUSED';
        isJustified = true;
        reason = ABSENCE_REASONS[Math.floor(rng() * ABSENCE_REASONS.length)];
      } else {
        status = 'ABSENT';
        isJustified = false;
        reason = rng() < 0.4 ? 'Non signalée au secrétariat' : '';
      }

      attendanceBatch.push({
        studentId: en.studentId,
        classId: en.classId,
        academicYearId: year2026.id,
        attendanceDate: dateIso,
        status,
        reason,
        isJustified,
        recordedByUserId: supervisorId,
      });
    }
  }

  for (let i = 0; i < attendanceBatch.length; i += 500) {
    await db
      .insert(studentAttendances)
      .values(attendanceBatch.slice(i, i + 500))
      .onConflictDoNothing({
        target: [studentAttendances.studentId, studentAttendances.attendanceDate],
      });
  }

  // 10. Upcoming School Events
  const upcomingEventsSpec = [
    {
      title: 'Conseils de classe — Pôle Scientifique (1ère S & TS2)',
      category: 'MEETING',
      description: 'Bilan du 1er trimestre, attribution des mentions et suivi des vœux d’orientation.',
      startDate: addDaysIso(todayIso, 1),
      endDate: null,
      startTime: '16:30',
      location: 'Salle du Conseil B102',
      targetAudience: 'TEACHERS',
    },
    {
      title: 'Devoir commun de Mathématiques (3e & Terminales)',
      category: 'EXAM',
      description: 'Épreuve harmonisée de 3 heures. Calculatrice mode examen obligatoire.',
      startDate: addDaysIso(todayIso, 3),
      endDate: null,
      startTime: '08:00',
      location: 'Amphithéâtre Central',
      targetAudience: 'ALL',
    },
    {
      title: 'Rencontre Parents-Professeurs du Trimestre 1',
      category: 'MEETING',
      description: 'Remise intermédiaire des appréciations et entretiens individuels avec les professeurs principaux.',
      startDate: addDaysIso(todayIso, 5),
      endDate: null,
      startTime: '17:30',
      location: 'Bâtiments A & B',
      targetAudience: 'STUDENTS_PARENTS',
    },
    {
      title: 'Baccalauréat Blanc — Épreuves de spécialité',
      category: 'EXAM',
      description: 'Session d’entraînement complète pour les classes de Première et Terminale.',
      startDate: addDaysIso(todayIso, 9),
      endDate: addDaysIso(todayIso, 11),
      startTime: '07:45',
      location: 'Amphithéâtre & Salles B',
      targetAudience: 'STUDENTS_PARENTS',
    },
    {
      title: 'Forum des métiers et de l’orientation post-bac',
      category: 'OTHER',
      description: 'Intervention d’anciens élèves, écoles d’ingénieurs, facultés de médecine et filières économiques.',
      startDate: addDaysIso(todayIso, 13),
      endDate: null,
      startTime: '09:00',
      location: 'Hall Principal & Salle Info',
      targetAudience: 'ALL',
    },
    {
      title: 'Commission pédagogique & validation des bulletins T1',
      category: 'MEETING',
      description: 'Relecture finale et verrouillage administratif des bulletins trimestriels.',
      startDate: addDaysIso(todayIso, 16),
      endDate: null,
      startTime: '14:00',
      location: 'Bureau de la Direction',
      targetAudience: 'STAFF',
    },
    {
      title: 'Vacances scolaires de fin d’année',
      category: 'HOLIDAY',
      description: 'Fermeture de l’établissement pour la trêve de décembre. Reprise des cours le 4 janvier.',
      startDate: addDaysIso(todayIso, 20),
      endDate: addDaysIso(todayIso, 34),
      startTime: '',
      location: 'Campus Académia',
      targetAudience: 'ALL',
    },
    {
      title: 'Olympiades inter-classes de Sciences & Algorithmique',
      category: 'OTHER',
      description: 'Épreuves par équipes de 3 élèves en mathématiques, physique et programmation Python.',
      startDate: addDaysIso(todayIso, 38),
      endDate: null,
      startTime: '10:00',
      location: 'Pôle Sciences & Salle NSI',
      targetAudience: 'ALL',
    },
  ];

  const existingEvents = await db.select().from(schoolEvents);
  const eventKeySet = new Set(existingEvents.map((e) => `${e.title}::${e.startDate}`));

  for (const ev of upcomingEventsSpec) {
    if (eventKeySet.has(`${ev.title}::${ev.startDate}`)) continue;
    await db.insert(schoolEvents).values({
      title: ev.title,
      category: ev.category,
      description: ev.description,
      startDate: ev.startDate,
      endDate: ev.endDate,
      startTime: ev.startTime,
      location: ev.location,
      targetAudience: ev.targetAudience,
      academicYearId: year2026.id,
      createdByUserId: principalId,
    });
  }

  // 11. Assessments & Grades across all active classes for Trimestre 1 (and early Trimestre 2)
  const allClassSubjects = await db
    .select({
      cs: classSubjects,
      subCode: subjects.code,
      subName: subjects.name,
      tUserId: teachers.userId,
    })
    .from(classSubjects)
    .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
    .leftJoin(teachers, eq(classSubjects.teacherId, teachers.id));

  const studentsByClass = new Map<number, number[]>();
  for (const en of activeEnrollments) {
    const arr = studentsByClass.get(en.classId) ?? [];
    arr.push(en.studentId);
    studentsByClass.set(en.classId, arr);
  }

  // Give every student a consistent personal academic aptitude offset (-2.8 to +3.4)
  const studentAptitude = new Map<number, number>();
  for (const en of activeEnrollments) {
    if (!studentAptitude.has(en.studentId)) {
      const r = (rng() + rng()) / 2; // bell-shaped 0..1
      studentAptitude.set(en.studentId, (r - 0.48) * 6.8);
    }
  }

  const existingAssessments = await db.select().from(assessments);
  const existingAssessmentKeys = new Set(
    existingAssessments.map((a) => `${a.classSubjectId}:${a.termId}:${a.title}`)
  );

  const COMMENTS_HIGH = ['Très bon raisonnement', 'Excellent travail', 'Copie rigoureuse et soignée', 'Maîtrise solide'];
  const COMMENTS_MID = ['Ensemble satisfaisant', 'Bon effort, continuez', 'Résultat correct', 'Peut encore progresser'];
  const COMMENTS_LOW = ['Notions à revoir', 'Manque de méthode', 'Devoir insuffisant', 'Approfondir le cours'];

  const activeClassIds = new Set(Array.from(activeClassRowMap.values()).map((c) => c.id));
  const gradeInsertBuffer: Array<typeof grades.$inferInsert> = [];

  for (const row of allClassSubjects) {
    if (!activeClassIds.has(row.cs.classId)) continue;
    const clsStudents = studentsByClass.get(row.cs.classId) ?? [];
    if (clsStudents.length === 0) continue;

    const cfg = classConfigById.get(row.cs.classId);
    const classBaseline = cfg?.avgTier ?? 12.0;

    const assessmentPlans = [
      {
        termId: term1.id,
        title: `Devoir Surveillé n°1 — ${row.subName}`,
        assessmentType: 'TEST',
        assessmentDate: '2026-10-14',
        maxScore: '20.00',
        weight: '2.00',
        isPublished: true,
      },
      {
        termId: term1.id,
        title:
          row.subCode === 'PHYS' || row.subCode === 'SVT' || row.subCode === 'INFO'
            ? `Travaux Pratiques — ${row.subName}`
            : row.subCode === 'ANG' || row.subCode === 'ESP'
              ? `Expression Orale — ${row.subName}`
              : `Interrogation écrite — ${row.subName}`,
        assessmentType:
          row.subCode === 'PHYS' || row.subCode === 'SVT' || row.subCode === 'INFO'
            ? 'PRACTICAL'
            : row.subCode === 'ANG' || row.subCode === 'ESP'
              ? 'ORAL'
              : 'QUIZ',
        assessmentDate: '2026-11-12',
        maxScore: '20.00',
        weight: '1.00',
        isPublished: true,
      },
    ];

    // Add a T2 preview assessment for core MATH/FRAN so Trimestre 2 filter has sample data too
    if (row.subCode === 'MATH' || row.subCode === 'FRAN') {
      assessmentPlans.push({
        termId: term2.id,
        title: `Évaluation diagnostique T2 — ${row.subName}`,
        assessmentType: 'QUIZ',
        assessmentDate: '2026-12-11',
        maxScore: '20.00',
        weight: '1.00',
        isPublished: true,
      });
    }

    for (const plan of assessmentPlans) {
      const key = `${row.cs.id}:${plan.termId}:${plan.title}`;
      if (existingAssessmentKeys.has(key)) continue;

      const inserted = await db
        .insert(assessments)
        .values({
          classSubjectId: row.cs.id,
          termId: plan.termId,
          title: plan.title,
          assessmentType: plan.assessmentType,
          assessmentDate: plan.assessmentDate,
          maxScore: plan.maxScore,
          weight: plan.weight,
          description: `Évaluation officielle de ${row.subName}`,
          isPublished: plan.isPublished,
          createdByUserId: row.tUserId ?? principalId,
        })
        .returning({ id: assessments.id });

      const assessmentId = inserted[0].id;
      existingAssessmentKeys.add(key);

      for (const studentId of clsStudents) {
        const isAbsent = rng() < 0.03;
        const aptitude = studentAptitude.get(studentId) ?? 0;
        const subjectNoise = (rng() - 0.5) * 3.4;
        const epsBoost = row.subCode === 'EPS' ? 2.1 : 0;
        const rawScore = roundHalf(clamp(classBaseline + aptitude + subjectNoise + epsBoost, 3.5, 19.5));

        const comment = isAbsent
          ? 'Absent lors de l’épreuve'
          : rawScore >= 15
            ? COMMENTS_HIGH[Math.floor(rng() * COMMENTS_HIGH.length)]
            : rawScore >= 10
              ? COMMENTS_MID[Math.floor(rng() * COMMENTS_MID.length)]
              : COMMENTS_LOW[Math.floor(rng() * COMMENTS_LOW.length)];

        gradeInsertBuffer.push({
          assessmentId,
          studentId,
          score: isAbsent ? null : rawScore.toFixed(2),
          isAbsent,
          comment,
          gradedByUserId: row.tUserId ?? principalId,
        });
      }
    }
  }

  for (let i = 0; i < gradeInsertBuffer.length; i += 500) {
    await db
      .insert(grades)
      .values(gradeInsertBuffer.slice(i, i + 500))
      .onConflictDoNothing({ target: [grades.assessmentId, grades.studentId] });
  }

  // 12. Generate consistent Report Cards + Subject Remarks for 5 flagship classes in Trimestre 1
  const reportTargetClasses = [
    { name: '6e A', validate: false },
    { name: '4e A', validate: false },
    { name: '3e A', validate: true },
    { name: '1ère S', validate: true },
    { name: 'TS2', validate: true },
  ];

  for (const rcTarget of reportTargetClasses) {
    const clsRow = activeClassRowMap.get(rcTarget.name);
    if (!clsRow) continue;

    const clsSubjects = allClassSubjects.filter((r) => r.cs.classId === clsRow.id);
    const clsStudentIds = studentsByClass.get(clsRow.id) ?? [];
    if (clsSubjects.length === 0 || clsStudentIds.length === 0) continue;

    const csIds = clsSubjects.map((s) => s.cs.id);
    const termAssessments = await db
      .select()
      .from(assessments)
      .where(and(inArray(assessments.classSubjectId, csIds), eq(assessments.termId, term1.id)));

    const termAssessmentIds = termAssessments.map((a) => a.id);
    const termGrades =
      termAssessmentIds.length > 0
        ? await db.select().from(grades).where(inArray(grades.assessmentId, termAssessmentIds))
        : [];

    const termAttendanceRows = await db
      .select({
        studentId: studentAttendances.studentId,
        status: studentAttendances.status,
      })
      .from(studentAttendances)
      .where(eq(studentAttendances.classId, clsRow.id));

    const attCountByStudent = new Map<number, { abs: number; late: number }>();
    for (const ar of termAttendanceRows) {
      const curr = attCountByStudent.get(ar.studentId) ?? { abs: 0, late: 0 };
      if (ar.status === 'ABSENT' || ar.status === 'EXCUSED') curr.abs += 1;
      else if (ar.status === 'LATE') curr.late += 1;
      attCountByStudent.set(ar.studentId, curr);
    }

    const gradeLookup = new Map<string, (typeof termGrades)[number]>();
    for (const g of termGrades) {
      gradeLookup.set(`${g.assessmentId}:${g.studentId}`, g);
    }

    const assessmentsByCs = new Map<number, typeof termAssessments>();
    for (const a of termAssessments) {
      const arr = assessmentsByCs.get(a.classSubjectId) ?? [];
      arr.push(a);
      assessmentsByCs.set(a.classSubjectId, arr);
    }

    const perStudentComputed = clsStudentIds.map((studentId) => {
      const subAvgs = clsSubjects.map((csRow) => {
        const subAssess = assessmentsByCs.get(csRow.cs.id) ?? [];
        const entries = subAssess
          .map((a) => {
            const g = gradeLookup.get(`${a.id}:${studentId}`);
            if (!g) return null;
            return {
              score: g.score !== null ? Number(g.score) : null,
              maxScore: Number(a.maxScore),
              weight: Number(a.weight),
              isAbsent: g.isAbsent,
            };
          })
          .filter((e): e is NonNullable<typeof e> => e !== null);

        return {
          classSubjectId: csRow.cs.id,
          coefficient: Number(csRow.cs.coefficient),
          averageOn20: computeWeightedSubjectAverage(entries, 20),
        };
      });

      const generalAverageOn20 = computeWeightedGeneralAverage(subAvgs);
      return {
        studentId,
        subAvgs,
        generalAverageOn20,
      };
    });

    const ranked = assignClassRanks(perStudentComputed);
    const allGenAvgs = ranked
      .map((r) => r.generalAverageOn20)
      .filter((v): v is number => v !== null);
    const classGeneralAvg =
      allGenAvgs.length > 0
        ? Math.round((allGenAvgs.reduce((a, b) => a + b, 0) / allGenAvgs.length) * 100) / 100
        : null;

    const classSubAvgMap = new Map<number, number | null>();
    for (const csRow of clsSubjects) {
      const vals = ranked
        .map((st) => st.subAvgs.find((sa) => sa.classSubjectId === csRow.cs.id)?.averageOn20 ?? null)
        .filter((v): v is number => v !== null);
      classSubAvgMap.set(
        csRow.cs.id,
        vals.length > 0
          ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
          : null
      );
    }

    for (const st of ranked) {
      const att = attCountByStudent.get(st.studentId) ?? { abs: 0, late: 0 };
      const mention = computeHonorMention(st.generalAverageOn20);
      const councilRemark =
        st.generalAverageOn20 === null
          ? 'Trimestre en cours d’évaluation.'
          : st.generalAverageOn20 >= 15
            ? 'Très bon trimestre. Sérieux exemplaire et participation active en classe.'
            : st.generalAverageOn20 >= 12
              ? 'Ensemble satisfaisant et régulier. Poursuivez vos efforts au trimestre suivant.'
              : st.generalAverageOn20 >= 10
                ? 'Résultats convenables mais perfectibles avec davantage de régularité.'
                : 'Trimestre fragile. Un travail personnel plus soutenu est attendu dès le prochain trimestre.';

      const existingCard = (
        await db
          .select()
          .from(reportCards)
          .where(and(eq(reportCards.studentId, st.studentId), eq(reportCards.termId, term1.id)))
          .limit(1)
      )[0];

      let cardId: number;
      if (existingCard) {
        // Refresh pre-existing blank/draft cards cleanly without clobbering manual validated cards
        if (existingCard.generalAverage === null || existingCard.status === 'DRAFT') {
          await db
            .update(reportCards)
            .set({
              generalAverage: st.generalAverageOn20 !== null ? st.generalAverageOn20.toFixed(2) : null,
              classAverage: classGeneralAvg !== null ? classGeneralAvg.toFixed(2) : null,
              rank: st.rank,
              totalStudents: ranked.length,
              absencesCount: att.abs,
              latesCount: att.late,
              honorMention: existingCard.honorMention || mention,
              councilRemark: existingCard.councilRemark || councilRemark,
              status: rcTarget.validate ? 'VALIDATED' : existingCard.status,
              validatedByUserId: rcTarget.validate ? principalId : existingCard.validatedByUserId,
              validatedAt: rcTarget.validate ? new Date() : existingCard.validatedAt,
              updatedAt: new Date(),
            })
            .where(eq(reportCards.id, existingCard.id));
        }
        cardId = existingCard.id;
      } else {
        const insertedCard = await db
          .insert(reportCards)
          .values({
            studentId: st.studentId,
            classId: clsRow.id,
            termId: term1.id,
            generalAverage: st.generalAverageOn20 !== null ? st.generalAverageOn20.toFixed(2) : null,
            classAverage: classGeneralAvg !== null ? classGeneralAvg.toFixed(2) : null,
            rank: st.rank,
            totalStudents: ranked.length,
            absencesCount: att.abs,
            latesCount: att.late,
            honorMention: mention,
            councilRemark,
            status: rcTarget.validate ? 'VALIDATED' : 'DRAFT',
            validatedByUserId: rcTarget.validate ? principalId : null,
            validatedAt: rcTarget.validate ? new Date() : null,
          })
          .returning({ id: reportCards.id });
        cardId = insertedCard[0].id;
      }

      for (const sa of st.subAvgs) {
        const subAvg = sa.averageOn20;
        const remark =
          subAvg === null
            ? 'Non évalué'
            : subAvg >= 15
              ? 'Excellente maîtrise des compétences.'
              : subAvg >= 12
                ? 'Bon trimestre, participation positive.'
                : subAvg >= 10
                  ? 'Résultats justes, consolidez les acquis.'
                  : 'Des difficultés persistantes, revoir les bases.';

        await db
          .insert(reportCardSubjectRemarks)
          .values({
            reportCardId: cardId,
            classSubjectId: sa.classSubjectId,
            subjectAverage: subAvg !== null ? subAvg.toFixed(2) : null,
            classSubjectAverage:
              classSubAvgMap.get(sa.classSubjectId) !== null &&
              classSubAvgMap.get(sa.classSubjectId) !== undefined
                ? classSubAvgMap.get(sa.classSubjectId)!.toFixed(2)
                : null,
            coefficient: sa.coefficient.toFixed(1),
            teacherRemark: remark,
          })
          .onConflictDoNothing({
            target: [reportCardSubjectRemarks.reportCardId, reportCardSubjectRemarks.classSubjectId],
          });
      }
    }
  }

  // 13. Realistic recent audit logs (only seed once if table has <= 15 entries)
  const currentAuditTotal = Number((await db.select({ value: count() }).from(auditLogs))[0]?.value ?? 0);
  if (currentAuditTotal <= 15) {
    const nowMs = Date.now();
    const auditSpecs = [
      {
        actorUserId: supervisorId,
        actorEmail: 'marc.delacroix@academia.edu',
        action: 'ATTENDANCE_BULK_SAVED',
        entityType: 'CLASS',
        entityId: String(activeClassRowMap.get('6e A')?.id ?? 1),
        details: { className: '6e A', date: todayIso, savedCount: 18 },
        offsetMinutes: 18,
      },
      {
        actorUserId: userIdByEmail.get('sophie.laurent@academia.edu') ?? principalId,
        actorEmail: 'sophie.laurent@academia.edu',
        action: 'GRADES_BULK_SAVED',
        entityType: 'ASSESSMENT',
        entityId: '1',
        details: { className: '1ère S', subjectCode: 'MATH', savedCount: 21 },
        offsetMinutes: 54,
      },
      {
        actorUserId: principalId,
        actorEmail: 'hery.rakoto@academia.edu',
        action: 'REPORT_CARDS_CLASS_VALIDATED',
        entityType: 'CLASS',
        entityId: String(activeClassRowMap.get('3e A')?.id ?? 1),
        details: { className: '3e A', term: 'Trimestre 1', validatedCount: 22 },
        offsetMinutes: 135,
      },
      {
        actorUserId: userIdByEmail.get('claire.moreau@academia.edu') ?? principalId,
        actorEmail: 'claire.moreau@academia.edu',
        action: 'EVENT_CREATED',
        entityType: 'SCHOOL_EVENT',
        entityId: '1',
        details: { title: 'Rencontre Parents-Professeurs du Trimestre 1' },
        offsetMinutes: 260,
      },
      {
        actorUserId: userIdByEmail.get('claire.moreau@academia.edu') ?? principalId,
        actorEmail: 'claire.moreau@academia.edu',
        action: 'STUDENT_ENROLLED',
        entityType: 'STUDENT',
        entityId: '12',
        details: { academicYear: '2026-2027', className: '2nde S' },
        offsetMinutes: 420,
      },
      {
        actorUserId: principalId,
        actorEmail: 'hery.rakoto@academia.edu',
        action: 'SUBJECTS_ASSIGNED',
        entityType: 'CLASS',
        entityId: String(activeClassRowMap.get('TS2')?.id ?? 1),
        details: { className: 'TS2', subjectsCount: 9 },
        offsetMinutes: 890,
      },
    ];

    for (const a of auditSpecs) {
      await db.insert(auditLogs).values({
        actorUserId: a.actorUserId,
        actorEmail: a.actorEmail,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        details: a.details,
        ipAddress: '127.0.0.1',
        createdAt: new Date(nowMs - a.offsetMinutes * 60_000),
      });
    }
  }

  // Final counts summary
  const countTable = async (table: Parameters<typeof db.select>[0] extends never ? never : any) =>
    Number((await db.select({ value: count() }).from(table))[0]?.value ?? 0);

  return {
    users: await countTable(users),
    academicYears: await countTable(academicYears),
    classes: await countTable(classes),
    teachers: await countTable(teachers),
    subjects: await countTable(subjects),
    classSubjects: await countTable(classSubjects),
    students: await countTable(students),
    guardians: await countTable(guardians),
    enrollments: await countTable(enrollments),
    attendances: await countTable(studentAttendances),
    events: await countTable(schoolEvents),
    assessments: await countTable(assessments),
    grades: await countTable(grades),
    reportCards: await countTable(reportCards),
    auditLogs: await countTable(auditLogs),
  };
}

const isCliEntry = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCliEntry) {
  seedDemoData()
    .then((summary) => {
      console.log('Seed Académia terminé avec succès :', JSON.stringify(summary, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error('Échec du seed Académia :', err);
      process.exit(1);
    });
}
