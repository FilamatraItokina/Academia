import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Cohort sync (level + series) & multi-subject assessment groups', () => {
  it('syncs subjects across sibling classes while keeping teacherId local, syncs assessment groups with overrides, enforces grade conflict safeguards, and inherits on new class creation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-cohort-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const prevDb = process.env.SQLITE_DB_PATH;
    const prevClient = globalThis._sqliteClient;
    const prevInitPromise = globalThis._sqliteInitPromise;

    process.env.SQLITE_DB_PATH = dbPath;
    globalThis._sqliteClient = undefined;
    globalThis._sqliteInitPromise = undefined;

    const { db, initializeSqliteDatabase, closeDatabase } = await import('../src/db/index.ts');
    const schema = await import('../src/db/schema.ts');
    const classService = await import('../src/server/modules/classes/class.service.ts');
    const subjectService = await import('../src/server/modules/subjects/subject.service.ts');
    const gradeService = await import('../src/server/modules/grades/grade.service.ts');
    const { ConflictError } = await import('../src/server/shared/errors.ts');

    const actor = {
      id: 1,
      email: 'admin@test.local',
      roleCodes: ['ADMIN'],
    };

    try {
      await initializeSqliteDatabase();

      // Seed minimal user for audit FK + school + year + term + level + series + 2 teachers + 2 subjects + 1 student
      const [adminUser] = await db
        .insert(schema.users)
        .values({
          email: 'admin@test.local',
          firstName: 'Admin',
          lastName: 'Test',
          isActive: true,
        })
        .returning();
      actor.id = adminUser.id;

      await db.insert(schema.academicYears).values({
        id: 1,
        name: '2026-2027',
        startDate: '2026-09-01',
        endDate: '2027-06-30',
        status: 'ACTIVE',
      });
      await db.insert(schema.terms).values({
        id: 1,
        academicYearId: 1,
        name: '1er Trimestre',
        termType: 'TRIMESTER',
        orderIndex: 1,
        startDate: '2026-09-01',
        endDate: '2026-12-20',
        isCurrent: true,
      });

      await db.insert(schema.levels).values({
        id: 1,
        code: 'TLE',
        name: 'Terminale',
        cycle: 'LYCEE',
        orderIndex: 7,
      });
      await db.insert(schema.series).values([
        { id: 1, code: 'S', name: 'Scientifique', description: '' },
        { id: 2, code: 'L', name: 'Littéraire', description: '' },
      ]);

      await db.insert(schema.teachers).values([
        {
          id: 1,
          employeeCode: 'ENS-001',
          firstName: 'Alice',
          lastName: 'Martin',
          email: 'alice@test.local',
          specialty: 'Mathématiques',
          contractType: 'PERMANENT',
          isActive: true,
        },
        {
          id: 2,
          employeeCode: 'ENS-002',
          firstName: 'Marc',
          lastName: 'Dubois',
          email: 'marc@test.local',
          specialty: 'Mathématiques',
          contractType: 'PERMANENT',
          isActive: true,
        },
      ]);

      await db.insert(schema.subjects).values([
        { id: 1, code: 'MATH', name: 'Mathématiques', department: 'Sciences', defaultCoefficient: '4.0', isActive: true },
        { id: 2, code: 'PHYS', name: 'Physique-Chimie', department: 'Sciences', defaultCoefficient: '3.0', isActive: true },
      ]);

      await db.insert(schema.students).values({
        id: 1,
        matricule: 'ELV-001',
        firstName: 'Lina',
        lastName: 'Rabe',
        gender: 'F',
        dateOfBirth: '2009-01-10',
        isArchived: false,
      });

      // Create two sibling classes in Terminale S and one class in Terminale L
      const classS1 = await classService.createClass(
        { name: 'Tle S1', academicYearId: 1, levelId: 1, seriesId: 1, classroomId: null, homeroomTeacherId: 1, capacity: 35 },
        actor
      );
      const classS2 = await classService.createClass(
        { name: 'Tle S2', academicYearId: 1, levelId: 1, seriesId: 1, classroomId: null, homeroomTeacherId: 2, capacity: 35 },
        actor
      );
      const classL1 = await classService.createClass(
        { name: 'Tle L1', academicYearId: 1, levelId: 1, seriesId: 2, classroomId: null, homeroomTeacherId: null, capacity: 35 },
        actor
      );

      expect(classS1.homeroomTeacherFullName).toBe('Martin Alice');
      expect(classS2.homeroomTeacherFullName).toBe('Dubois Marc');

      // Enroll student in S1
      await db.insert(schema.enrollments).values({
        studentId: 1,
        academicYearId: 1,
        classId: classS1.id,
        enrollmentDate: '2026-09-01',
        status: 'ACTIVE',
      });

      // 1. Assign MATH and PHYS to S1 -> auto-syncs to S2, NOT L1
      const assignedMath = await subjectService.assignSubjectToClass(
        classS1.id,
        { subjectId: 1, teacherId: 1, coefficient: 5, weeklyHours: 6, isOptional: false },
        actor
      );
      expect(assignedMath.syncedClassesCount).toBe(2);

      await subjectService.assignSubjectToClass(
        classS1.id,
        { subjectId: 2, teacherId: null, coefficient: 4, weeklyHours: 4, isOptional: false },
        actor
      );

      const s2Curriculum = await subjectService.getClassCurriculum(classS2.id);
      expect(s2Curriculum.items).toHaveLength(2);
      const s2Math = s2Curriculum.items.find((i) => i.subjectId === 1)!;
      expect(s2Math.coefficient).toBe(5);
      expect(s2Math.teacherId).toBeNull(); // teacherId stays strictly per-class!

      const l1Curriculum = await subjectService.getClassCurriculum(classL1.id);
      expect(l1Curriculum.items).toHaveLength(0);

      // Update S2's MATH: assign teacher 2 + change coefficient to 6 -> coeff syncs to S1, teacherId stays separate!
      await subjectService.updateClassSubject(
        s2Math.id,
        { teacherId: 2, coefficient: 6, weeklyHours: 7, isOptional: false },
        actor
      );
      const s1AfterUpdate = await subjectService.getClassCurriculum(classS1.id);
      const s1Math = s1AfterUpdate.items.find((i) => i.subjectId === 1)!;
      expect(s1Math.coefficient).toBe(6);
      expect(s1Math.weeklyHours).toBe(7);
      expect(s1Math.teacherId).toBe(1); // S1 still has teacher 1!

      // 2. Create multi-subject assessment group on S1 with override on PHYS
      const group = await gradeService.createAssessmentGroup(
        {
          classId: classS1.id,
          termId: 1,
          title: 'Composition 1er Trimestre',
          assessmentType: 'EXAM',
          assessmentDate: '2026-11-10',
          maxScore: 20,
          weight: 2,
          description: 'Session officielle',
          isPublished: true,
          subjects: [
            { subjectId: 1 },
            { subjectId: 2, maxScore: 40, weight: 3, assessmentDate: '2026-11-12' },
          ],
        },
        actor
      );
      expect(group.cohortClassCount).toBe(2);
      expect(group.memberAssessments).toHaveLength(2);

      // S2 automatically receives both assessments with the override
      const s2Groups = await gradeService.listAssessmentGroups({ classId: classS2.id, termId: 1 }, actor);
      expect(s2Groups).toHaveLength(1);
      const s2Phys = s2Groups[0].memberAssessments.find((a) => a.subjectId === 2)!;
      expect(s2Phys.maxScore).toBe(40);
      expect(s2Phys.weight).toBe(3);
      expect(s2Phys.assessmentDate).toBe('2026-11-12');

      // 3. Create a brand new sibling class Tle S3 -> inherits subjects (teacherId=null) & assessment group!
      const classS3 = await classService.createClass(
        { name: 'Tle S3', academicYearId: 1, levelId: 1, seriesId: 1, classroomId: null, homeroomTeacherId: null, capacity: 35 },
        actor
      );
      const s3Curriculum = await subjectService.getClassCurriculum(classS3.id);
      expect(s3Curriculum.items).toHaveLength(2);
      expect(s3Curriculum.items.every((i) => i.teacherId === null)).toBe(true);
      expect(s3Curriculum.items.find((i) => i.subjectId === 1)!.coefficient).toBe(6);

      const s3Groups = await gradeService.listAssessmentGroups({ classId: classS3.id, termId: 1 }, actor);
      expect(s3Groups).toHaveLength(1);
      expect(s3Groups[0].memberAssessments).toHaveLength(2);

      // 4. Enter a grade in S1's MATH -> deleting group or unchecking MATH without force throws ConflictError
      const s1MathAssessment = group.memberAssessments.find((a) => a.subjectId === 1)!;
      await gradeService.saveAssessmentScores(
        s1MathAssessment.id,
        { entries: [{ studentId: 1, score: 17, isAbsent: false, comment: 'Très bien' }] },
        actor
      );

      await expect(
        gradeService.updateAssessmentGroup(
          group.id,
          { subjects: [{ subjectId: 2 }] },
          classS1.id,
          actor
        )
      ).rejects.toBeInstanceOf(ConflictError);

      await expect(gradeService.deleteAssessmentGroup(group.id, false, actor)).rejects.toBeInstanceOf(
        ConflictError
      );

      // Deleting with force=true succeeds and clears all sibling classes
      await gradeService.deleteAssessmentGroup(group.id, true, actor);
      const remainingS3 = await gradeService.listAssessmentGroups({ classId: classS3.id, termId: 1 }, actor);
      expect(remainingS3).toHaveLength(0);
    } finally {
      await closeDatabase();
      globalThis._sqliteClient = prevClient;
      globalThis._sqliteInitPromise = prevInitPromise;
      if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevDb === undefined) delete process.env.SQLITE_DB_PATH;
      else process.env.SQLITE_DB_PATH = prevDb;
    }
  });
});
