export type SubjectSeriesGroup = 'GENERAL' | 'SCIENTIFIC' | 'LITERARY' | 'OSE' | 'TECHNICAL';

export const SUBJECT_COLOR_PALETTE = [
  '#1e4ed8', // Cobalt (Maths / Sciences)
  '#0f766e', // Teal (SVT / Biologie)
  '#7c3aed', // Violet (Physique-Chimie)
  '#b45309', // Ambre (Histoire-Géographie)
  '#be123c', // Carmin (Français / Lettres)
  '#0369a1', // Azur (Anglais / Langues)
  '#15803d', // Émeraude (EPS / Sport)
  '#c2410c', // Terracotta (Philosophie / SES)
  '#4338ca', // Indigo (Informatique / Techno)
  '#475569', // Ardoise (Général / Autre)
] as const;

export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const SERIES_GROUP_PRIORITY: Record<string, Record<SubjectSeriesGroup, number>> = {
  // Scientific series (S, C, D, SI, SM...)
  SCIENTIFIC: {
    SCIENTIFIC: 1,
    TECHNICAL: 2,
    GENERAL: 3,
    OSE: 4,
    LITERARY: 5,
  },
  // Literary series (L, A, A1, A2...)
  LITERARY: {
    LITERARY: 1,
    OSE: 2,
    GENERAL: 3,
    SCIENTIFIC: 4,
    TECHNICAL: 5,
  },
  // OSE / Economics & Social (OSE, ES, SES, G...)
  OSE: {
    OSE: 1,
    LITERARY: 2,
    SCIENTIFIC: 3,
    GENERAL: 4,
    TECHNICAL: 5,
  },
  // Technical series (FM, EN, GN, TECH...)
  TECHNICAL: {
    TECHNICAL: 1,
    SCIENTIFIC: 2,
    OSE: 3,
    GENERAL: 4,
    LITERARY: 5,
  },
  GENERAL: {
    GENERAL: 1,
    SCIENTIFIC: 2,
    LITERARY: 3,
    OSE: 4,
    TECHNICAL: 5,
  },
};

export function inferSeriesProfile(
  seriesCodeOrName: string | null | undefined
): SubjectSeriesGroup {
  const token = (seriesCodeOrName || '').trim().toUpperCase();
  if (!token) return 'GENERAL';
  if (/\b(OSE|ES|SES|ECO|ECON|GESTION|G1|G2|G3)\b/.test(token)) return 'OSE';
  if (/\b(FM|EN|GN|TECH|TECHNIQUE|IND|ELEC|MECA)\b|TECHNIC/.test(token)) return 'TECHNICAL';
  if (/^(C|D|S|SM|SI)\b|SCIENT/.test(token)) return 'SCIENTIFIC';
  if (/^(A|A1|A2|L|LETTR|LITT|LIT)\b|LITERAR/.test(token)) return 'LITERARY';
  return 'GENERAL';
}

export function getSubjectGroupRank(
  seriesProfile: SubjectSeriesGroup,
  subjectSeriesGroup: string | null | undefined
): number {
  const group = (
    ['GENERAL', 'SCIENTIFIC', 'LITERARY', 'OSE', 'TECHNICAL'].includes(
      String(subjectSeriesGroup || '').toUpperCase()
    )
      ? String(subjectSeriesGroup).toUpperCase()
      : 'GENERAL'
  ) as SubjectSeriesGroup;
  return SERIES_GROUP_PRIORITY[seriesProfile]?.[group] ?? 9;
}

export interface SortableSubjectItem {
  displayOrder?: number | null;
  seriesGroup?: string | null;
  coefficient?: number | string | null;
  subjectName?: string | null;
  name?: string | null;
}

/**
 * Automatically sorts subjects according to the class series profile
 * (scientific, literary, OSE, technical, general), explicit displayOrder,
 * descending coefficient, and alphabetical name.
 */
export function sortSubjectsForSeries<T extends SortableSubjectItem>(
  items: T[],
  seriesCodeOrName?: string | null
): T[] {
  const profile = inferSeriesProfile(seriesCodeOrName);
  return [...items].sort((a, b) => {
    const rankA = getSubjectGroupRank(profile, a.seriesGroup);
    const rankB = getSubjectGroupRank(profile, b.seriesGroup);
    if (rankA !== rankB) return rankA - rankB;

    const orderA = typeof a.displayOrder === 'number' && Number.isFinite(a.displayOrder) ? a.displayOrder : 100;
    const orderB = typeof b.displayOrder === 'number' && Number.isFinite(b.displayOrder) ? b.displayOrder : 100;
    if (orderA !== orderB) return orderA - orderB;

    const coeffA = Number(a.coefficient ?? 0);
    const coeffB = Number(b.coefficient ?? 0);
    if (Number.isFinite(coeffA) && Number.isFinite(coeffB) && coeffA !== coeffB) {
      return coeffB - coeffA;
    }

    const nameA = (a.subjectName ?? a.name ?? '').toLocaleLowerCase('fr');
    const nameB = (b.subjectName ?? b.name ?? '').toLocaleLowerCase('fr');
    return nameA.localeCompare(nameB, 'fr');
  });
}

export function defaultColorForDepartment(department: string): string {
  const dep = (department || '').toLowerCase();
  if (dep.includes('science') && dep.includes('hum')) return '#b45309';
  if (dep.includes('science') || dep.includes('math')) return '#1e4ed8';
  if (dep.includes('lettre') || dep.includes('langue')) return '#be123c';
  if (dep.includes('art') || dep.includes('sport')) return '#15803d';
  if (dep.includes('tech') || dep.includes('info')) return '#4338ca';
  return '#475569';
}
