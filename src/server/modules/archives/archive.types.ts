export type ArchiveModuleKey =
  | 'academic_years'
  | 'classes'
  | 'students'
  | 'teachers'
  | 'guardians'
  | 'subjects'
  | 'timetable'
  | 'attendance'
  | 'grades'
  | 'report_cards'
  | 'events'
  | 'audit'
  | 'users';

export type ArchiveFormat = 'pdf' | 'docx';
export type ArchiveBundleMode = 'zip' | 'single';
export type ArchiveBundleFormat = 'pdf' | 'docx' | 'both';

export interface ArchiveModuleMeta {
  key: ArchiveModuleKey;
  label: string;
  shortLabel: string;
  slug: string;
  description: string;
  permission: string;
  supportsYearFilter: boolean;
  supportsTermFilter: boolean;
  supportsClassFilter: boolean;
  landscapeDefault?: boolean;
}

export const ARCHIVE_MODULES: ArchiveModuleMeta[] = [
  {
    key: 'academic_years',
    label: 'Années scolaires & Périodes',
    shortLabel: 'Années',
    slug: 'annees-scolaires',
    description: 'Calendriers annuels, trimestres/semestres et statuts de clôture.',
    permission: 'academic_years:read',
    supportsYearFilter: true,
    supportsTermFilter: false,
    supportsClassFilter: false,
  },
  {
    key: 'classes',
    label: 'Classes, Niveaux, Séries & Salles',
    shortLabel: 'Classes',
    slug: 'classes-niveaux-salles',
    description: 'Structure pédagogique, titulaires, salles et capacités.',
    permission: 'classes:read',
    supportsYearFilter: true,
    supportsTermFilter: false,
    supportsClassFilter: false,
    landscapeDefault: true,
  },
  {
    key: 'students',
    label: 'Élèves & Inscriptions',
    shortLabel: 'Élèves',
    slug: 'eleves-inscriptions',
    description: 'Fiches élèves, matricules, classes affectées et statuts.',
    permission: 'students:read',
    supportsYearFilter: true,
    supportsTermFilter: false,
    supportsClassFilter: true,
    landscapeDefault: true,
  },
  {
    key: 'teachers',
    label: 'Enseignants',
    shortLabel: 'Enseignants',
    slug: 'enseignants',
    description: 'Annuaire du corps enseignant, spécialités et contrats.',
    permission: 'teachers:read',
    supportsYearFilter: false,
    supportsTermFilter: false,
    supportsClassFilter: false,
    landscapeDefault: true,
  },
  {
    key: 'guardians',
    label: 'Parents & Tuteurs',
    shortLabel: 'Parents',
    slug: 'parents-tuteurs',
    description: 'Coordonnées des responsables légaux et élèves rattachés.',
    permission: 'guardians:read',
    supportsYearFilter: false,
    supportsTermFilter: false,
    supportsClassFilter: false,
    landscapeDefault: true,
  },
  {
    key: 'subjects',
    label: 'Matières & Programmes',
    shortLabel: 'Matières',
    slug: 'matieres-programmes',
    description: 'Catalogue disciplinaire, coefficients et volumes horaires par classe.',
    permission: 'subjects:read',
    supportsYearFilter: true,
    supportsTermFilter: false,
    supportsClassFilter: true,
    landscapeDefault: true,
  },
  {
    key: 'timetable',
    label: 'Emplois du temps',
    shortLabel: 'Horaires',
    slug: 'emplois-du-temps',
    description: 'Créneaux hebdomadaires par classe, matière, enseignant et salle.',
    permission: 'timetables:read',
    supportsYearFilter: true,
    supportsTermFilter: false,
    supportsClassFilter: true,
    landscapeDefault: true,
  },
  {
    key: 'attendance',
    label: 'Absences & Retards',
    shortLabel: 'Présences',
    slug: 'absences-retards',
    description: 'Registre d’appel, absences justifiées/non justifiées et retards.',
    permission: 'attendance:read',
    supportsYearFilter: true,
    supportsTermFilter: false,
    supportsClassFilter: true,
    landscapeDefault: true,
  },
  {
    key: 'grades',
    label: 'Évaluations & Notes',
    shortLabel: 'Notes',
    slug: 'evaluations-notes',
    description: 'Sessions multi-matières, épreuves et relevés de notes saisis.',
    permission: 'grades:read',
    supportsYearFilter: true,
    supportsTermFilter: true,
    supportsClassFilter: true,
    landscapeDefault: true,
  },
  {
    key: 'report_cards',
    label: 'Bulletins scolaires',
    shortLabel: 'Bulletins',
    slug: 'bulletins-scolaires',
    description: 'Synthèse des moyennes, rangs, mentions, absences et validations.',
    permission: 'report_cards:read',
    supportsYearFilter: true,
    supportsTermFilter: true,
    supportsClassFilter: true,
    landscapeDefault: true,
  },
  {
    key: 'events',
    label: 'Événements scolaires',
    shortLabel: 'Événements',
    slug: 'evenements-scolaires',
    description: 'Examens, réunions, jours fériés et agenda de l’établissement.',
    permission: 'announcements:read',
    supportsYearFilter: true,
    supportsTermFilter: false,
    supportsClassFilter: false,
    landscapeDefault: true,
  },
  {
    key: 'audit',
    label: 'Journal d’audit',
    shortLabel: 'Audit',
    slug: 'journal-audit',
    description: 'Historique horodaté des actions sensibles et de sécurité.',
    permission: 'audit:read',
    supportsYearFilter: false,
    supportsTermFilter: false,
    supportsClassFilter: false,
    landscapeDefault: true,
  },
  {
    key: 'users',
    label: 'Utilisateurs & Rôles',
    shortLabel: 'Utilisateurs',
    slug: 'utilisateurs-roles',
    description: 'Comptes d’accès de l’établissement et rôles attribués (sans mots de passe).',
    permission: 'users:read',
    supportsYearFilter: false,
    supportsTermFilter: false,
    supportsClassFilter: false,
    landscapeDefault: true,
  },
];

export const ARCHIVE_MODULE_MAP = new Map<ArchiveModuleKey, ArchiveModuleMeta>(
  ARCHIVE_MODULES.map((m) => [m.key, m]),
);

export function isArchiveModuleKey(value: string): value is ArchiveModuleKey {
  return ARCHIVE_MODULE_MAP.has(value as ArchiveModuleKey);
}

export interface ArchiveScope {
  academicYearId?: number | null;
  termId?: number | null;
  classId?: number | null;
}

export interface ArchiveSummaryMetric {
  label: string;
  value: string;
}

export interface ArchiveTableColumn {
  label: string;
  widthRatio: number;
  align?: 'left' | 'right' | 'center';
}

export interface ArchiveDocumentTable {
  title: string;
  columns: ArchiveTableColumn[];
  rows: string[][];
  emptyMessage?: string;
}

export interface ArchiveModulePayload {
  key: ArchiveModuleKey;
  title: string;
  subtitle: string;
  slug: string;
  recordCount: number;
  landscape: boolean;
  metrics: ArchiveSummaryMetric[];
  tables: ArchiveDocumentTable[];
}

export interface ArchiveSchoolHeader {
  schoolName: string;
  address: string;
  phone: string;
  email: string;
  scopeLabel: string;
  generatedAtLabel: string;
  generatedBy: string;
  appIconUrl?: string;
}
