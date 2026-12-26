export interface OrderableStudent {
  studentId?: number;
  id?: number;
  matricule: string;
  firstName: string;
  lastName: string;
  dateOfBirth?: string | null;
}

const frBaseCollator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
const frStrictCollator = new Intl.Collator('fr', { sensitivity: 'variant', numeric: true });

function normalizeNamePart(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Deterministic alphabetical comparator for class rosters.
 * Breaks homonym ties consistently by exact accents/casing, date of birth,
 * permanent matricule, and internal numeric identifier.
 */
export function compareStudentsAlphabetically<T extends OrderableStudent>(a: T, b: T): number {
  const lastA = normalizeNamePart(a.lastName);
  const lastB = normalizeNamePart(b.lastName);
  const lastBase = frBaseCollator.compare(lastA, lastB);
  if (lastBase !== 0) return lastBase;
  const lastStrict = frStrictCollator.compare(lastA, lastB);
  if (lastStrict !== 0) return lastStrict;

  const firstA = normalizeNamePart(a.firstName);
  const firstB = normalizeNamePart(b.firstName);
  const firstBase = frBaseCollator.compare(firstA, firstB);
  if (firstBase !== 0) return firstBase;
  const firstStrict = frStrictCollator.compare(firstA, firstB);
  if (firstStrict !== 0) return firstStrict;

  const dobA = (a.dateOfBirth ?? '').trim();
  const dobB = (b.dateOfBirth ?? '').trim();
  if (dobA !== dobB) {
    if (!dobA) return 1;
    if (!dobB) return -1;
    return dobA.localeCompare(dobB);
  }

  const matCmp = (a.matricule ?? '').localeCompare(b.matricule ?? '', 'fr', { numeric: true });
  if (matCmp !== 0) return matCmp;

  const idA = a.studentId ?? a.id ?? 0;
  const idB = b.studentId ?? b.id ?? 0;
  return idA - idB;
}

/**
 * Assigns a 1-based alphabetical class order number scoped to the provided class roster,
 * completely distinct from the student's permanent matricule and internal ID.
 */
export function sortAndNumberClassStudents<T extends OrderableStudent>(
  students: T[]
): Array<T & { classOrderNumber: number }> {
  return [...students]
    .sort(compareStudentsAlphabetically)
    .map((student, index) => ({
      ...student,
      classOrderNumber: index + 1,
    }));
}
