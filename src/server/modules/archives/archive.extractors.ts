import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../../db/index.ts';
import {
  academicYears,
  assessmentGroups,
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
  roles,
  schoolEvents,
  series,
  studentAttendances,
  studentGuardians,
  students,
  subjects,
  teachers,
  terms,
  timetableSlots,
  userRoles,
  users,
} from '../../../db/schema.ts';
import {
  ARCHIVE_MODULE_MAP,
  type ArchiveModuleKey,
  type ArchiveModulePayload,
  type ArchiveScope,
} from './archive.types.ts';

const DAY_LABELS: Record<number, string> = {
  1: 'Lundi',
  2: 'Mardi',
  3: 'Mercredi',
  4: 'Jeudi',
  5: 'Vendredi',
  6: 'Samedi',
  7: 'Dimanche',
};

const YEAR_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  DRAFT: 'Brouillon',
  CLOSED: 'Clôturée',
};

const TERM_TYPE_LABELS: Record<string, string> = {
  TRIMESTER: 'Trimestre',
  SEMESTER: 'Semestre',
  BIMESTER: 'Bimestre',
};

const ENROLL_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Actif',
  TRANSFERRED: 'Transféré',
  WITHDRAWN: 'Retiré',
  COMPLETED: 'Terminé',
};

const ATTENDANCE_LABELS: Record<string, string> = {
  PRESENT: 'Présent',
  ABSENT: 'Absent',
  LATE: 'Retard',
  EXCUSED: 'Excusé',
};

const ASSESSMENT_TYPE_LABELS: Record<string, string> = {
  QUIZ: 'Interrogation',
  TEST: 'Devoir',
  EXAM: 'Examen',
  ORAL: 'Oral',
  PRACTICAL: 'TP',
};

const CONTRACT_LABELS: Record<string, string> = {
  PERMANENT: 'Titulaire',
  CONTRACT: 'Contractuel',
  PART_TIME: 'Vacataire',
};

const ROOM_TYPE_LABELS: Record<string, string> = {
  CLASSROOM: 'Salle de cours',
  LAB: 'Laboratoire',
  IT_ROOM: 'Informatique',
  EXAM_HALL: 'Salle d’examen',
};

const EVENT_CAT_LABELS: Record<string, string> = {
  EXAM: 'Examen',
  MEETING: 'Réunion',
  HOLIDAY: 'Congé / Férié',
  OTHER: 'Autre',
};

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'Tous',
  STAFF: 'Personnel',
  TEACHERS: 'Enseignants',
  STUDENTS_PARENTS: 'Élèves & Parents',
};

const SLOT_TYPE_LABELS: Record<string, string> = {
  COURSE: 'Cours',
  LAB: 'TP',
  TUTORIAL: 'TD',
  EXAM_PREP: 'Prépa. examen',
};

const REL_LABELS: Record<string, string> = {
  FATHER: 'Père',
  MOTHER: 'Mère',
  LEGAL_GUARDIAN: 'Tuteur légal',
  OTHER: 'Autre',
};

function fmtDate(val: Date | string | null | undefined): string {
  if (!val) return '—';
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? '—' : val.toISOString().slice(0, 10);
  }
  return String(val).slice(0, 10) || '—';
}

function fmtDateTime(val: Date | null | undefined): string {
  if (!val || !(val instanceof Date) || Number.isNaN(val.getTime())) return '—';
  const iso = val.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

function cleanText(val: string | null | undefined, max = 140): string {
  const s = (val ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '—';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export async function describeArchiveScope(scope: ArchiveScope): Promise<string> {
  const parts: string[] = [];
  if (scope.academicYearId) {
    const [yr] = await db
      .select({ name: academicYears.name })
      .from(academicYears)
      .where(eq(academicYears.id, scope.academicYearId));
    if (yr) parts.push(`Année ${yr.name}`);
  } else {
    parts.push('Toutes les années');
  }
  if (scope.termId) {
    const [t] = await db.select({ name: terms.name }).from(terms).where(eq(terms.id, scope.termId));
    if (t) parts.push(t.name);
  }
  if (scope.classId) {
    const [c] = await db
      .select({ name: classes.name })
      .from(classes)
      .where(eq(classes.id, scope.classId));
    if (c) parts.push(`Classe ${c.name}`);
  }
  return parts.join(' · ');
}

export async function getArchiveModuleCounts(
  allowedKeys: ArchiveModuleKey[],
  scope: ArchiveScope,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const key of allowedKeys) {
    const payload = await extractArchiveModule(key, scope);
    counts[key] = payload.recordCount;
  }
  return counts;
}

export async function getArchiveModuleCountsFast(
  allowedKeys: ArchiveModuleKey[],
  scope: ArchiveScope,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const countTable = async (q: Promise<{ value: number }[]>) => Number((await q)[0]?.value ?? 0);

  for (const key of allowedKeys) {
    switch (key) {
      case 'academic_years':
        counts[key] = await countTable(
          scope.academicYearId
            ? db
                .select({ value: sql<number>`count(*)` })
                .from(academicYears)
                .where(eq(academicYears.id, scope.academicYearId))
            : db.select({ value: sql<number>`count(*)` }).from(academicYears),
        );
        break;
      case 'classes':
        counts[key] = await countTable(
          scope.academicYearId
            ? db
                .select({ value: sql<number>`count(*)` })
                .from(classes)
                .where(eq(classes.academicYearId, scope.academicYearId))
            : db.select({ value: sql<number>`count(*)` }).from(classes),
        );
        break;
      case 'students':
        if (scope.classId || scope.academicYearId) {
          counts[key] = await countTable(
            scope.classId
              ? db
                  .select({ value: sql<number>`count(*)` })
                  .from(enrollments)
                  .where(eq(enrollments.classId, scope.classId))
              : db
                  .select({ value: sql<number>`count(*)` })
                  .from(enrollments)
                  .where(eq(enrollments.academicYearId, scope.academicYearId!)),
          );
        } else {
          counts[key] = await countTable(db.select({ value: sql<number>`count(*)` }).from(students));
        }
        break;
      case 'teachers':
        counts[key] = await countTable(db.select({ value: sql<number>`count(*)` }).from(teachers));
        break;
      case 'guardians':
        counts[key] = await countTable(db.select({ value: sql<number>`count(*)` }).from(guardians));
        break;
      case 'subjects': {
        if (scope.classId) {
          counts[key] = await countTable(
            db
              .select({ value: sql<number>`count(*)` })
              .from(classSubjects)
              .where(eq(classSubjects.classId, scope.classId)),
          );
        } else {
          counts[key] = await countTable(db.select({ value: sql<number>`count(*)` }).from(subjects));
        }
        break;
      }
      case 'timetable': {
        if (scope.classId) {
          const csRows = await db
            .select({ id: classSubjects.id })
            .from(classSubjects)
            .where(eq(classSubjects.classId, scope.classId));
          if (csRows.length === 0) {
            counts[key] = 0;
          } else {
            counts[key] = await countTable(
              db
                .select({ value: sql<number>`count(*)` })
                .from(timetableSlots)
                .where(inArray(timetableSlots.classSubjectId, csRows.map((r) => r.id))),
            );
          }
        } else {
          counts[key] = await countTable(
            db.select({ value: sql<number>`count(*)` }).from(timetableSlots),
          );
        }
        break;
      }
      case 'attendance':
        counts[key] = await countTable(
          scope.classId
            ? db
                .select({ value: sql<number>`count(*)` })
                .from(studentAttendances)
                .where(eq(studentAttendances.classId, scope.classId))
            : scope.academicYearId
              ? db
                  .select({ value: sql<number>`count(*)` })
                  .from(studentAttendances)
                  .where(eq(studentAttendances.academicYearId, scope.academicYearId))
              : db.select({ value: sql<number>`count(*)` }).from(studentAttendances),
        );
        break;
      case 'grades':
        counts[key] = await countTable(
          scope.termId
            ? db
                .select({ value: sql<number>`count(*)` })
                .from(assessments)
                .where(eq(assessments.termId, scope.termId))
            : db.select({ value: sql<number>`count(*)` }).from(assessments),
        );
        break;
      case 'report_cards':
        counts[key] = await countTable(
          scope.termId
            ? db
                .select({ value: sql<number>`count(*)` })
                .from(reportCards)
                .where(eq(reportCards.termId, scope.termId))
            : scope.classId
              ? db
                  .select({ value: sql<number>`count(*)` })
                  .from(reportCards)
                  .where(eq(reportCards.classId, scope.classId))
              : db.select({ value: sql<number>`count(*)` }).from(reportCards),
        );
        break;
      case 'events':
        counts[key] = await countTable(
          scope.academicYearId
            ? db
                .select({ value: sql<number>`count(*)` })
                .from(schoolEvents)
                .where(eq(schoolEvents.academicYearId, scope.academicYearId))
            : db.select({ value: sql<number>`count(*)` }).from(schoolEvents),
        );
        break;
      case 'audit':
        counts[key] = await countTable(db.select({ value: sql<number>`count(*)` }).from(auditLogs));
        break;
      case 'users':
        counts[key] = await countTable(db.select({ value: sql<number>`count(*)` }).from(users));
        break;
    }
  }
  return counts;
}

export async function extractArchiveModule(
  key: ArchiveModuleKey,
  scope: ArchiveScope,
): Promise<ArchiveModulePayload> {
  const meta = ARCHIVE_MODULE_MAP.get(key)!;
  const scopeLabel = await describeArchiveScope(scope);

  switch (key) {
    case 'academic_years': {
      const yearRows = scope.academicYearId
        ? await db
            .select()
            .from(academicYears)
            .where(eq(academicYears.id, scope.academicYearId))
            .orderBy(desc(academicYears.startDate))
        : await db.select().from(academicYears).orderBy(desc(academicYears.startDate));
      const termRows =
        yearRows.length > 0
          ? await db
              .select()
              .from(terms)
              .where(inArray(terms.academicYearId, yearRows.map((y) => y.id)))
              .orderBy(asc(terms.academicYearId), asc(terms.orderIndex))
          : [];
      const yearNameMap = new Map(yearRows.map((y) => [y.id, y.name]));

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: yearRows.length + termRows.length,
        landscape: false,
        metrics: [
          { label: 'Années scolaires', value: String(yearRows.length) },
          { label: 'Périodes', value: String(termRows.length) },
          {
            label: 'Années actives',
            value: String(yearRows.filter((y) => y.status === 'ACTIVE').length),
          },
        ],
        tables: [
          {
            title: 'Années scolaires',
            columns: [
              { label: 'Année', widthRatio: 0.25 },
              { label: 'Début', widthRatio: 0.18 },
              { label: 'Fin', widthRatio: 0.18 },
              { label: 'Statut', widthRatio: 0.18 },
              { label: 'Clôturée le', widthRatio: 0.21 },
            ],
            rows: yearRows.map((y) => [
              y.name,
              fmtDate(y.startDate),
              fmtDate(y.endDate),
              YEAR_STATUS_LABELS[y.status] ?? y.status,
              fmtDate(y.closedAt),
            ]),
          },
          {
            title: 'Périodes (Trimestres / Semestres / Bimestres)',
            columns: [
              { label: 'Année', widthRatio: 0.2 },
              { label: 'Période', widthRatio: 0.24 },
              { label: 'Type', widthRatio: 0.16 },
              { label: 'Début', widthRatio: 0.15 },
              { label: 'Fin', widthRatio: 0.15 },
              { label: 'Courante', widthRatio: 0.1, align: 'center' },
            ],
            rows: termRows.map((t) => [
              yearNameMap.get(t.academicYearId) ?? '—',
              t.name,
              TERM_TYPE_LABELS[t.termType] ?? t.termType,
              fmtDate(t.startDate),
              fmtDate(t.endDate),
              t.isCurrent ? 'Oui' : 'Non',
            ]),
          },
        ],
      };
    }

    case 'classes': {
      const [yearRows, levelRows, seriesRows, roomRows, teacherRows, classRows, enrollRows] =
        await Promise.all([
          db.select().from(academicYears),
          db.select().from(levels).orderBy(asc(levels.orderIndex)),
          db.select().from(series).orderBy(asc(series.name)),
          db.select().from(classrooms).orderBy(asc(classrooms.name)),
          db.select().from(teachers),
          scope.academicYearId
            ? db
                .select()
                .from(classes)
                .where(eq(classes.academicYearId, scope.academicYearId))
                .orderBy(asc(classes.name))
            : db.select().from(classes).orderBy(asc(classes.name)),
          db.select({ classId: enrollments.classId, status: enrollments.status }).from(enrollments),
        ]);

      const yearMap = new Map(yearRows.map((y) => [y.id, y.name]));
      const levelMap = new Map(levelRows.map((l) => [l.id, l.name]));
      const seriesMap = new Map(seriesRows.map((s) => [s.id, s.name]));
      const roomMap = new Map(roomRows.map((r) => [r.id, r.name]));
      const teacherMap = new Map(
        teacherRows.map((t) => [t.id, `${t.lastName} ${t.firstName}`.trim()]),
      );
      const enrolledCount = new Map<number, number>();
      for (const e of enrollRows) {
        if (e.status === 'ACTIVE') {
          enrolledCount.set(e.classId, (enrolledCount.get(e.classId) ?? 0) + 1);
        }
      }

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: classRows.length,
        landscape: true,
        metrics: [
          { label: 'Classes', value: String(classRows.length) },
          { label: 'Niveaux', value: String(levelRows.length) },
          { label: 'Séries', value: String(seriesRows.length) },
          { label: 'Salles', value: String(roomRows.length) },
        ],
        tables: [
          {
            title: 'Liste des classes',
            columns: [
              { label: 'Classe', widthRatio: 0.14 },
              { label: 'Année', widthRatio: 0.13 },
              { label: 'Niveau', widthRatio: 0.15 },
              { label: 'Série', widthRatio: 0.12 },
              { label: 'Titulaire', widthRatio: 0.2 },
              { label: 'Salle', widthRatio: 0.12 },
              { label: 'Effectif / Cap.', widthRatio: 0.08, align: 'right' },
              { label: 'Statut', widthRatio: 0.06, align: 'center' },
            ],
            rows: classRows.map((c) => [
              c.name,
              yearMap.get(c.academicYearId) ?? '—',
              levelMap.get(c.levelId) ?? '—',
              c.seriesId ? seriesMap.get(c.seriesId) ?? '—' : '—',
              c.homeroomTeacherId ? teacherMap.get(c.homeroomTeacherId) ?? '—' : '—',
              c.classroomId ? roomMap.get(c.classroomId) ?? '—' : '—',
              `${enrolledCount.get(c.id) ?? 0}/${c.capacity}`,
              c.isArchived ? 'Arch.' : 'Act.',
            ]),
          },
          {
            title: 'Salles de classe',
            columns: [
              { label: 'Code', widthRatio: 0.15 },
              { label: 'Nom', widthRatio: 0.27 },
              { label: 'Bâtiment', widthRatio: 0.24 },
              { label: 'Type', widthRatio: 0.18 },
              { label: 'Capacité', widthRatio: 0.08, align: 'right' },
              { label: 'Active', widthRatio: 0.08, align: 'center' },
            ],
            rows: roomRows.map((r) => [
              r.code,
              r.name,
              r.building,
              ROOM_TYPE_LABELS[r.roomType] ?? r.roomType,
              String(r.capacity),
              r.isActive ? 'Oui' : 'Non',
            ]),
          },
        ],
      };
    }

    case 'students': {
      const [allStudents, allEnrollments, allClasses, allYears] = await Promise.all([
        db.select().from(students).orderBy(asc(students.lastName), asc(students.firstName)),
        db.select().from(enrollments),
        db.select().from(classes),
        db.select().from(academicYears),
      ]);

      const classMap = new Map(allClasses.map((c) => [c.id, c]));
      const yearMap = new Map(allYears.map((y) => [y.id, y.name]));

      let scopedEnrollments = allEnrollments;
      if (scope.classId) {
        scopedEnrollments = scopedEnrollments.filter((e) => e.classId === scope.classId);
      } else if (scope.academicYearId) {
        scopedEnrollments = scopedEnrollments.filter(
          (e) => e.academicYearId === scope.academicYearId,
        );
      }

      const studentById = new Map(allStudents.map((s) => [s.id, s]));
      const hasEnrollFilter = Boolean(scope.classId || scope.academicYearId);
      const rows = hasEnrollFilter
        ? scopedEnrollments
            .map((e) => {
              const s = studentById.get(e.studentId);
              if (!s) return null;
              const cls = classMap.get(e.classId);
              return [
                s.matricule,
                `${s.lastName} ${s.firstName}`.trim(),
                s.gender,
                fmtDate(s.dateOfBirth),
                cls?.name ?? '—',
                yearMap.get(e.academicYearId) ?? '—',
                cleanText(s.phone || s.email, 45),
                ENROLL_STATUS_LABELS[e.status] ?? e.status,
              ];
            })
            .filter((r): r is string[] => r !== null)
        : allStudents.map((s) => {
            const latest = allEnrollments
              .filter((e) => e.studentId === s.id)
              .sort((a, b) => b.academicYearId - a.academicYearId)[0];
            const cls = latest ? classMap.get(latest.classId) : undefined;
            return [
              s.matricule,
              `${s.lastName} ${s.firstName}`.trim(),
              s.gender,
              fmtDate(s.dateOfBirth),
              cls?.name ?? 'Non inscrit',
              latest ? yearMap.get(latest.academicYearId) ?? '—' : '—',
              cleanText(s.phone || s.email, 45),
              s.isArchived
                ? 'Archivé'
                : latest
                  ? ENROLL_STATUS_LABELS[latest.status] ?? latest.status
                  : 'Actif',
            ];
          });

      const girls = hasEnrollFilter
        ? scopedEnrollments.filter((e) => studentById.get(e.studentId)?.gender === 'F').length
        : allStudents.filter((s) => s.gender === 'F').length;
      const boys = hasEnrollFilter
        ? scopedEnrollments.filter((e) => studentById.get(e.studentId)?.gender === 'M').length
        : allStudents.filter((s) => s.gender === 'M').length;

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: rows.length,
        landscape: true,
        metrics: [
          { label: 'Élèves', value: String(rows.length) },
          { label: 'Filles', value: String(girls) },
          { label: 'Garçons', value: String(boys) },
        ],
        tables: [
          {
            title: 'Registre des élèves & inscriptions',
            columns: [
              { label: 'Matricule', widthRatio: 0.12 },
              { label: 'Nom & Prénom', widthRatio: 0.23 },
              { label: 'Sexe', widthRatio: 0.05, align: 'center' },
              { label: 'Naissance', widthRatio: 0.11 },
              { label: 'Classe', widthRatio: 0.11 },
              { label: 'Année', widthRatio: 0.1 },
              { label: 'Contact', widthRatio: 0.18 },
              { label: 'Statut', widthRatio: 0.1, align: 'center' },
            ],
            rows,
          },
        ],
      };
    }

    case 'teachers': {
      const teacherRows = await db
        .select()
        .from(teachers)
        .orderBy(asc(teachers.lastName), asc(teachers.firstName));
      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: teacherRows.length,
        landscape: true,
        metrics: [
          { label: 'Enseignants', value: String(teacherRows.length) },
          { label: 'Actifs', value: String(teacherRows.filter((t) => t.isActive).length) },
          {
            label: 'Titulaires',
            value: String(teacherRows.filter((t) => t.contractType === 'PERMANENT').length),
          },
        ],
        tables: [
          {
            title: 'Corps enseignant',
            columns: [
              { label: 'Code', widthRatio: 0.11 },
              { label: 'Nom & Prénom', widthRatio: 0.21 },
              { label: 'Spécialité', widthRatio: 0.16 },
              { label: 'E-mail', widthRatio: 0.22 },
              { label: 'Téléphone', widthRatio: 0.12 },
              { label: 'Contrat', widthRatio: 0.1 },
              { label: 'Statut', widthRatio: 0.08, align: 'center' },
            ],
            rows: teacherRows.map((t) => [
              t.employeeCode,
              `${t.lastName} ${t.firstName}`.trim(),
              t.specialty,
              cleanText(t.email, 45),
              cleanText(t.phone, 24),
              CONTRACT_LABELS[t.contractType] ?? t.contractType,
              t.isActive ? 'Actif' : 'Inactif',
            ]),
          },
        ],
      };
    }

    case 'guardians': {
      const [guardianRows, links, studentRows] = await Promise.all([
        db.select().from(guardians).orderBy(asc(guardians.lastName), asc(guardians.firstName)),
        db.select().from(studentGuardians),
        db.select({ id: students.id, firstName: students.firstName, lastName: students.lastName }).from(students),
      ]);
      const studentMap = new Map(
        studentRows.map((s) => [s.id, `${s.lastName} ${s.firstName}`.trim()]),
      );
      const linksByGuardian = new Map<number, string[]>();
      for (const l of links) {
        const list = linksByGuardian.get(l.guardianId) ?? [];
        const name = studentMap.get(l.studentId);
        if (name) {
          list.push(`${name} (${REL_LABELS[l.relationship] ?? l.relationship})`);
        }
        linksByGuardian.set(l.guardianId, list);
      }

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: guardianRows.length,
        landscape: true,
        metrics: [
          { label: 'Parents & tuteurs', value: String(guardianRows.length) },
          { label: 'Liens familiaux', value: String(links.length) },
        ],
        tables: [
          {
            title: 'Répertoire des parents et responsables légaux',
            columns: [
              { label: 'Nom & Prénom', widthRatio: 0.2 },
              { label: 'Téléphone', widthRatio: 0.14 },
              { label: 'E-mail', widthRatio: 0.2 },
              { label: 'Profession', widthRatio: 0.14 },
              { label: 'Élèves rattachés', widthRatio: 0.32 },
            ],
            rows: guardianRows.map((g) => [
              `${g.lastName} ${g.firstName}`.trim(),
              cleanText(g.phone, 24),
              cleanText(g.email, 45),
              cleanText(g.profession, 30),
              cleanText((linksByGuardian.get(g.id) ?? []).join(', '), 90),
            ]),
          },
        ],
      };
    }

    case 'subjects': {
      const [subjectRows, csRows, classRows, teacherRows] = await Promise.all([
        db.select().from(subjects).orderBy(asc(subjects.department), asc(subjects.name)),
        db.select().from(classSubjects),
        db.select().from(classes),
        db.select().from(teachers),
      ]);
      const classMap = new Map(classRows.map((c) => [c.id, c]));
      const subjectMap = new Map(subjectRows.map((s) => [s.id, s]));
      const teacherMap = new Map(
        teacherRows.map((t) => [t.id, `${t.lastName} ${t.firstName}`.trim()]),
      );

      let scopedCs = csRows;
      if (scope.classId) {
        scopedCs = scopedCs.filter((cs) => cs.classId === scope.classId);
      } else if (scope.academicYearId) {
        scopedCs = scopedCs.filter(
          (cs) => classMap.get(cs.classId)?.academicYearId === scope.academicYearId,
        );
      }

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: subjectRows.length + scopedCs.length,
        landscape: true,
        metrics: [
          { label: 'Matières catalogue', value: String(subjectRows.length) },
          { label: 'Affectations classe', value: String(scopedCs.length) },
        ],
        tables: [
          {
            title: 'Programme par classe',
            columns: [
              { label: 'Classe', widthRatio: 0.16 },
              { label: 'Code', widthRatio: 0.1 },
              { label: 'Matière', widthRatio: 0.26 },
              { label: 'Enseignant', widthRatio: 0.24 },
              { label: 'Coeff.', widthRatio: 0.08, align: 'right' },
              { label: 'H/sem.', widthRatio: 0.08, align: 'right' },
              { label: 'Opt.', widthRatio: 0.08, align: 'center' },
            ],
            rows: scopedCs.map((cs) => [
              classMap.get(cs.classId)?.name ?? '—',
              subjectMap.get(cs.subjectId)?.code ?? '—',
              subjectMap.get(cs.subjectId)?.name ?? '—',
              cs.teacherId ? teacherMap.get(cs.teacherId) ?? '—' : 'Non affecté',
              String(cs.coefficient),
              `${cs.weeklyHours}h`,
              cs.isOptional ? 'Oui' : 'Non',
            ]),
          },
          {
            title: 'Catalogue des matières',
            columns: [
              { label: 'Code', widthRatio: 0.14 },
              { label: 'Nom', widthRatio: 0.34 },
              { label: 'Pôle', widthRatio: 0.26 },
              { label: 'Coeff. défaut', widthRatio: 0.14, align: 'right' },
              { label: 'Active', widthRatio: 0.12, align: 'center' },
            ],
            rows: subjectRows.map((s) => [
              s.code,
              s.name,
              s.department,
              String(s.defaultCoefficient),
              s.isActive ? 'Oui' : 'Non',
            ]),
          },
        ],
      };
    }

    case 'timetable': {
      const [slots, csRows, classRows, subjectRows, teacherRows, roomRows] = await Promise.all([
        db
          .select()
          .from(timetableSlots)
          .orderBy(asc(timetableSlots.dayOfWeek), asc(timetableSlots.startTime)),
        db.select().from(classSubjects),
        db.select().from(classes),
        db.select().from(subjects),
        db.select().from(teachers),
        db.select().from(classrooms),
      ]);
      const csMap = new Map(csRows.map((cs) => [cs.id, cs]));
      const classMap = new Map(classRows.map((c) => [c.id, c]));
      const subjectMap = new Map(subjectRows.map((s) => [s.id, s.name]));
      const teacherMap = new Map(
        teacherRows.map((t) => [t.id, `${t.lastName} ${t.firstName}`.trim()]),
      );
      const roomMap = new Map(roomRows.map((r) => [r.id, r.name]));

      let scopedSlots = slots;
      if (scope.classId) {
        scopedSlots = scopedSlots.filter((sl) => csMap.get(sl.classSubjectId)?.classId === scope.classId);
      } else if (scope.academicYearId) {
        scopedSlots = scopedSlots.filter((sl) => {
          const cs = csMap.get(sl.classSubjectId);
          return cs && classMap.get(cs.classId)?.academicYearId === scope.academicYearId;
        });
      }

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: scopedSlots.length,
        landscape: true,
        metrics: [{ label: 'Créneaux planifiés', value: String(scopedSlots.length) }],
        tables: [
          {
            title: 'Grille horaire hebdomadaire',
            columns: [
              { label: 'Jour', widthRatio: 0.11 },
              { label: 'Horaire', widthRatio: 0.13 },
              { label: 'Classe', widthRatio: 0.13 },
              { label: 'Matière', widthRatio: 0.22 },
              { label: 'Enseignant', widthRatio: 0.2 },
              { label: 'Salle', widthRatio: 0.12 },
              { label: 'Type', widthRatio: 0.09 },
            ],
            rows: scopedSlots.map((sl) => {
              const cs = csMap.get(sl.classSubjectId);
              const cls = cs ? classMap.get(cs.classId) : undefined;
              return [
                DAY_LABELS[sl.dayOfWeek] ?? `J${sl.dayOfWeek}`,
                `${sl.startTime}–${sl.endTime}`,
                cls?.name ?? '—',
                cs ? subjectMap.get(cs.subjectId) ?? '—' : '—',
                cs?.teacherId ? teacherMap.get(cs.teacherId) ?? '—' : '—',
                sl.classroomId
                  ? roomMap.get(sl.classroomId) ?? '—'
                  : cls?.classroomId
                    ? roomMap.get(cls.classroomId) ?? '—'
                    : '—',
                SLOT_TYPE_LABELS[sl.slotType] ?? sl.slotType,
              ];
            }),
          },
        ],
      };
    }

    case 'attendance': {
      const [attRows, studentRows, classRows] = await Promise.all([
        db
          .select()
          .from(studentAttendances)
          .orderBy(desc(studentAttendances.attendanceDate))
          .limit(2000),
        db.select({ id: students.id, matricule: students.matricule, firstName: students.firstName, lastName: students.lastName }).from(students),
        db.select({ id: classes.id, name: classes.name }).from(classes),
      ]);
      const studentMap = new Map(studentRows.map((s) => [s.id, s]));
      const classMap = new Map(classRows.map((c) => [c.id, c.name]));

      let scoped = attRows;
      if (scope.classId) scoped = scoped.filter((a) => a.classId === scope.classId);
      else if (scope.academicYearId) {
        scoped = scoped.filter((a) => a.academicYearId === scope.academicYearId);
      }

      const absCount = scoped.filter((a) => a.status === 'ABSENT').length;
      const lateCount = scoped.filter((a) => a.status === 'LATE').length;
      const excusedCount = scoped.filter((a) => a.status === 'EXCUSED').length;

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: scoped.length,
        landscape: true,
        metrics: [
          { label: 'Enregistrements', value: String(scoped.length) },
          { label: 'Absences', value: String(absCount) },
          { label: 'Retards', value: String(lateCount) },
          { label: 'Excusés', value: String(excusedCount) },
        ],
        tables: [
          {
            title: 'Registre d’assiduité (2 000 plus récents)',
            columns: [
              { label: 'Date', widthRatio: 0.12 },
              { label: 'Classe', widthRatio: 0.12 },
              { label: 'Matricule', widthRatio: 0.13 },
              { label: 'Élève', widthRatio: 0.24 },
              { label: 'Statut', widthRatio: 0.1 },
              { label: 'Justifié', widthRatio: 0.08, align: 'center' },
              { label: 'Motif', widthRatio: 0.21 },
            ],
            rows: scoped.map((a) => {
              const s = studentMap.get(a.studentId);
              return [
                fmtDate(a.attendanceDate),
                classMap.get(a.classId) ?? '—',
                s?.matricule ?? '—',
                s ? `${s.lastName} ${s.firstName}`.trim() : '—',
                ATTENDANCE_LABELS[a.status] ?? a.status,
                a.isJustified ? 'Oui' : 'Non',
                cleanText(a.reason, 45),
              ];
            }),
          },
        ],
      };
    }

    case 'grades': {
      const [groupRows, assessRows, gradeRows, csRows, classRows, subjectRows, termRows, studentRows] =
        await Promise.all([
          db.select().from(assessmentGroups).orderBy(desc(assessmentGroups.assessmentDate)),
          db.select().from(assessments).orderBy(desc(assessments.assessmentDate)),
          db.select().from(grades).limit(3000),
          db.select().from(classSubjects),
          db.select().from(classes),
          db.select().from(subjects),
          db.select().from(terms),
          db.select({ id: students.id, matricule: students.matricule, firstName: students.firstName, lastName: students.lastName }).from(students),
        ]);

      const csMap = new Map(csRows.map((cs) => [cs.id, cs]));
      const classMap = new Map(classRows.map((c) => [c.id, c]));
      const subjectMap = new Map(subjectRows.map((s) => [s.id, s.name]));
      const termMap = new Map(termRows.map((t) => [t.id, t]));
      const studentMap = new Map(studentRows.map((s) => [s.id, s]));

      let scopedAssess = assessRows;
      if (scope.termId) scopedAssess = scopedAssess.filter((a) => a.termId === scope.termId);
      else if (scope.academicYearId) {
        scopedAssess = scopedAssess.filter(
          (a) => termMap.get(a.termId)?.academicYearId === scope.academicYearId,
        );
      }
      if (scope.classId) {
        scopedAssess = scopedAssess.filter(
          (a) => csMap.get(a.classSubjectId)?.classId === scope.classId,
        );
      }
      const assessIds = new Set(scopedAssess.map((a) => a.id));
      const assessMap = new Map(scopedAssess.map((a) => [a.id, a]));
      const scopedGrades = gradeRows.filter((g) => assessIds.has(g.assessmentId));

      let scopedGroups = groupRows;
      if (scope.termId) scopedGroups = scopedGroups.filter((g) => g.termId === scope.termId);
      else if (scope.academicYearId) {
        scopedGroups = scopedGroups.filter((g) => g.academicYearId === scope.academicYearId);
      }

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: scopedAssess.length,
        landscape: true,
        metrics: [
          { label: 'Sessions multi-matières', value: String(scopedGroups.length) },
          { label: 'Épreuves', value: String(scopedAssess.length) },
          { label: 'Notes archivées', value: String(scopedGrades.length) },
        ],
        tables: [
          {
            title: 'Évaluations',
            columns: [
              { label: 'Date', widthRatio: 0.11 },
              { label: 'Période', widthRatio: 0.13 },
              { label: 'Classe', widthRatio: 0.12 },
              { label: 'Matière', widthRatio: 0.2 },
              { label: 'Titre', widthRatio: 0.22 },
              { label: 'Type', widthRatio: 0.1 },
              { label: 'Barème / Poids', widthRatio: 0.12, align: 'right' },
            ],
            rows: scopedAssess.map((a) => {
              const cs = csMap.get(a.classSubjectId);
              return [
                fmtDate(a.assessmentDate),
                termMap.get(a.termId)?.name ?? '—',
                cs ? classMap.get(cs.classId)?.name ?? '—' : '—',
                cs ? subjectMap.get(cs.subjectId) ?? '—' : '—',
                cleanText(a.title, 45),
                ASSESSMENT_TYPE_LABELS[a.assessmentType] ?? a.assessmentType,
                `/${a.maxScore} (x${a.weight})`,
              ];
            }),
          },
          {
            title: 'Notes saisies (3 000 plus récentes)',
            columns: [
              { label: 'Élève', widthRatio: 0.23 },
              { label: 'Classe', widthRatio: 0.11 },
              { label: 'Matière', widthRatio: 0.18 },
              { label: 'Évaluation', widthRatio: 0.22 },
              { label: 'Note', widthRatio: 0.1, align: 'right' },
              { label: 'Appréciation', widthRatio: 0.16 },
            ],
            rows: scopedGrades.map((g) => {
              const s = studentMap.get(g.studentId);
              const a = assessMap.get(g.assessmentId);
              const cs = a ? csMap.get(a.classSubjectId) : undefined;
              return [
                s ? `${s.lastName} ${s.firstName}`.trim() : '—',
                cs ? classMap.get(cs.classId)?.name ?? '—' : '—',
                cs ? subjectMap.get(cs.subjectId) ?? '—' : '—',
                a ? cleanText(a.title, 34) : '—',
                g.isAbsent ? 'ABS' : g.score ? `${g.score}/${a?.maxScore ?? '20'}` : '—',
                cleanText(g.comment, 32),
              ];
            }),
          },
        ],
      };
    }

    case 'report_cards': {
      const [cardRows, studentRows, classRows, termRows] = await Promise.all([
        db.select().from(reportCards).orderBy(desc(reportCards.termId), asc(reportCards.rank)),
        db.select({ id: students.id, matricule: students.matricule, firstName: students.firstName, lastName: students.lastName }).from(students),
        db.select().from(classes),
        db.select().from(terms),
      ]);
      const studentMap = new Map(studentRows.map((s) => [s.id, s]));
      const classMap = new Map(classRows.map((c) => [c.id, c]));
      const termMap = new Map(termRows.map((t) => [t.id, t]));

      let scoped = cardRows;
      if (scope.termId) scoped = scoped.filter((rc) => rc.termId === scope.termId);
      else if (scope.academicYearId) {
        scoped = scoped.filter(
          (rc) => termMap.get(rc.termId)?.academicYearId === scope.academicYearId,
        );
      }
      if (scope.classId) scoped = scoped.filter((rc) => rc.classId === scope.classId);

      const validatedCount = scoped.filter((rc) => rc.status === 'VALIDATED').length;

      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: scoped.length,
        landscape: true,
        metrics: [
          { label: 'Bulletins', value: String(scoped.length) },
          { label: 'Validés', value: String(validatedCount) },
          { label: 'Brouillons', value: String(scoped.length - validatedCount) },
        ],
        tables: [
          {
            title: 'Synthèse des bulletins scolaires',
            columns: [
              { label: 'Période', widthRatio: 0.12 },
              { label: 'Classe', widthRatio: 0.1 },
              { label: 'Élève', widthRatio: 0.21 },
              { label: 'Moy.', widthRatio: 0.08, align: 'right' },
              { label: 'Rang', widthRatio: 0.08, align: 'center' },
              { label: 'Abs./Ret.', widthRatio: 0.09, align: 'center' },
              { label: 'Mention', widthRatio: 0.14 },
              { label: 'Statut', widthRatio: 0.08, align: 'center' },
              { label: 'Code QR', widthRatio: 0.1 },
            ],
            rows: scoped.map((rc) => {
              const s = studentMap.get(rc.studentId);
              return [
                termMap.get(rc.termId)?.name ?? '—',
                classMap.get(rc.classId)?.name ?? '—',
                s ? `${s.lastName} ${s.firstName}`.trim() : '—',
                rc.generalAverage ?? '—',
                rc.rank ? `${rc.rank}/${rc.totalStudents}` : '—',
                `${rc.absencesCount}/${rc.latesCount}`,
                cleanText(rc.honorMention, 24),
                rc.status === 'VALIDATED' ? 'Validé' : 'Brouillon',
                rc.status === 'VALIDATED' && rc.verificationCode ? rc.verificationCode : '—',
              ];
            }),
          },
        ],
      };
    }

    case 'events': {
      const eventRows = scope.academicYearId
        ? await db
            .select()
            .from(schoolEvents)
            .where(eq(schoolEvents.academicYearId, scope.academicYearId))
            .orderBy(desc(schoolEvents.startDate))
        : await db.select().from(schoolEvents).orderBy(desc(schoolEvents.startDate));
      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: eventRows.length,
        landscape: true,
        metrics: [{ label: 'Événements', value: String(eventRows.length) }],
        tables: [
          {
            title: 'Agenda de l’établissement',
            columns: [
              { label: 'Début', widthRatio: 0.12 },
              { label: 'Fin', widthRatio: 0.12 },
              { label: 'Titre', widthRatio: 0.28 },
              { label: 'Catégorie', widthRatio: 0.14 },
              { label: 'Lieu', widthRatio: 0.18 },
              { label: 'Public', widthRatio: 0.16 },
            ],
            rows: eventRows.map((ev) => [
              fmtDate(ev.startDate),
              fmtDate(ev.endDate),
              cleanText(ev.title, 60),
              EVENT_CAT_LABELS[ev.category] ?? ev.category,
              cleanText(ev.location, 30),
              AUDIENCE_LABELS[ev.targetAudience] ?? ev.targetAudience,
            ]),
          },
        ],
      };
    }

    case 'audit': {
      const logs = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(500);
      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: logs.length,
        landscape: true,
        metrics: [{ label: 'Entrées archivées', value: String(logs.length) }],
        tables: [
          {
            title: 'Journal d’audit (500 entrées les plus récentes)',
            columns: [
              { label: 'Date & Heure', widthRatio: 0.17 },
              { label: 'Utilisateur', widthRatio: 0.24 },
              { label: 'Action', widthRatio: 0.25 },
              { label: 'Entité', widthRatio: 0.14 },
              { label: 'ID', widthRatio: 0.08 },
              { label: 'IP', widthRatio: 0.12 },
            ],
            rows: logs.map((l) => [
              fmtDateTime(l.createdAt),
              cleanText(l.actorEmail, 38),
              l.action,
              l.entityType,
              l.entityId ?? '—',
              l.ipAddress ?? '—',
            ]),
          },
        ],
      };
    }

    case 'users': {
      const [userRows, roleRows, links] = await Promise.all([
        db
          .select({
            id: users.id,
            email: users.email,
            firstName: users.firstName,
            lastName: users.lastName,
            phone: users.phone,
            isActive: users.isActive,
            lastLoginAt: users.lastLoginAt,
          })
          .from(users)
          .orderBy(asc(users.lastName), asc(users.firstName)),
        db.select().from(roles),
        db.select().from(userRoles),
      ]);
      const roleMap = new Map(roleRows.map((r) => [r.id, r.name]));
      const rolesByUser = new Map<number, string[]>();
      for (const l of links) {
        const list = rolesByUser.get(l.userId) ?? [];
        const name = roleMap.get(l.roleId);
        if (name) list.push(name);
        rolesByUser.set(l.userId, list);
      }
      return {
        key,
        title: meta.label,
        subtitle: scopeLabel,
        slug: meta.slug,
        recordCount: userRows.length,
        landscape: true,
        metrics: [
          { label: 'Comptes', value: String(userRows.length) },
          { label: 'Actifs', value: String(userRows.filter((u) => u.isActive).length) },
        ],
        tables: [
          {
            title: 'Comptes utilisateurs & rôles',
            columns: [
              { label: 'Nom & Prénom', widthRatio: 0.22 },
              { label: 'E-mail', widthRatio: 0.26 },
              { label: 'Rôles', widthRatio: 0.24 },
              { label: 'Téléphone', widthRatio: 0.12 },
              { label: 'Statut', widthRatio: 0.08, align: 'center' },
              { label: 'Dern. accès', widthRatio: 0.08 },
            ],
            rows: userRows.map((u) => [
              `${u.lastName} ${u.firstName}`.trim(),
              u.email,
              cleanText((rolesByUser.get(u.id) ?? []).join(', '), 45),
              cleanText(u.phone, 20),
              u.isActive ? 'Actif' : 'Inactif',
              fmtDate(u.lastLoginAt),
            ]),
          },
        ],
      };
    }
  }
}
