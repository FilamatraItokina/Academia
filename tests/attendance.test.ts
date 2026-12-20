import { describe, expect, it } from 'vitest';
import {
  attendanceRecordsQuerySchema,
  bulkMarkAttendanceSchema,
  classAnalyticsQuerySchema,
  dailySummaryQuerySchema,
  updateAttendanceSchema,
} from '../src/server/modules/attendance/attendance.schema.ts';
import {
  computeAbsenteeismRate,
  computeAttendanceRate,
} from '../src/server/modules/attendance/attendance.service.ts';

describe('Module Temps Réel — Absentéisme & Absents du jour', () => {
  it('calcule avec précision le taux d’absentéisme en pourcentage à une décimale', () => {
    expect(computeAbsenteeismRate(0, 100)).toBe(0);
    expect(computeAbsenteeismRate(3, 0)).toBe(0);
    expect(computeAbsenteeismRate(3, 72)).toBe(4.2);
    expect(computeAbsenteeismRate(12, 120)).toBe(10);
  });

  it('calcule le taux de présence global et valide les filtres d’analyse par classe', () => {
    expect(computeAttendanceRate(0, 0, 0)).toBeNull();
    expect(computeAttendanceRate(18, 2, 25)).toBe(80);
    expect(computeAttendanceRate(23, 1, 25)).toBe(96);

    expect(classAnalyticsQuerySchema.safeParse({}).success).toBe(true);
    expect(classAnalyticsQuerySchema.safeParse({ days: 7 }).success).toBe(true);
    expect(classAnalyticsQuerySchema.safeParse({ days: 30, academicYearId: 1 }).success).toBe(true);
    expect(classAnalyticsQuerySchema.safeParse({ days: 14 }).success).toBe(false);
  });

  it('valide les requêtes de suivi journalier, historique et saisie d’appel en masse (absences et retards)', () => {
    expect(dailySummaryQuerySchema.safeParse({ date: '2026-11-26' }).success).toBe(true);
    expect(dailySummaryQuerySchema.safeParse({ date: '26/11/2026' }).success).toBe(false);

    expect(
      attendanceRecordsQuerySchema.safeParse({
        startDate: '2026-11-01',
        endDate: '2026-11-30',
        status: 'LATE',
        classId: '2',
      }).success
    ).toBe(true);
    expect(attendanceRecordsQuerySchema.safeParse({ status: 'INVALID' }).success).toBe(false);

    const bulkValid = bulkMarkAttendanceSchema.safeParse({
      classId: 2,
      date: '2026-11-26',
      entries: [
        { studentId: 10, status: 'PRESENT', reason: '', isJustified: false },
        { studentId: 11, status: 'ABSENT', reason: 'Non signalé', isJustified: false },
        { studentId: 12, status: 'LATE', reason: 'Retard 15 min', isJustified: false },
      ],
    });
    expect(bulkValid.success).toBe(true);

    const bulkEmpty = bulkMarkAttendanceSchema.safeParse({
      classId: 2,
      date: '2026-11-26',
      entries: [],
    });
    expect(bulkEmpty.success).toBe(false);

    const justifyValid = updateAttendanceSchema.safeParse({
      status: 'EXCUSED',
      isJustified: true,
      reason: 'Certificat médical reçu',
    });
    expect(justifyValid.success).toBe(true);
  });
});

