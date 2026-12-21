import { describe, expect, it } from 'vitest';
import {
  renderArchiveDocx,
  renderArchivePdf,
} from '../src/server/modules/archives/archive.renderers.ts';
import {
  ARCHIVE_MODULES,
  isArchiveModuleKey,
  type ArchiveModulePayload,
  type ArchiveSchoolHeader,
} from '../src/server/modules/archives/archive.types.ts';
import {
  buildZipArchive,
  crc32,
  sanitizeZipEntryName,
} from '../src/server/modules/archives/archive.zip.ts';
import {
  compareManifests,
  validateRemoteServerUrl,
  validateSqliteSnapshotBuffer,
  type DatabaseManifest,
} from '../src/server/modules/sync/sync.service.ts';

const SAMPLE_HEADER: ArchiveSchoolHeader = {
  schoolName: 'Lycée Académia Test',
  address: '12 Avenue de la République',
  phone: '+261 34 00 000 00',
  email: 'contact@academia-test.edu',
  scopeLabel: 'Toutes les années · Toutes les classes',
  generatedAtLabel: '2026-12-21 à 09:30',
  generatedBy: 'Admin Test',
};

const SAMPLE_PAYLOAD: ArchiveModulePayload = {
  key: 'students',
  title: 'Élèves & Inscriptions',
  subtitle: 'Effectifs inscrits et coordonnées.',
  slug: 'eleves-inscriptions',
  recordCount: 2,
  landscape: true,
  metrics: [
    { label: 'Total élèves', value: '2' },
    { label: 'Actifs', value: '2' },
  ],
  tables: [
    {
      title: 'Liste des élèves',
      columns: [
        { label: 'Matricule', widthRatio: 0.2 },
        { label: 'Nom complet', widthRatio: 0.4 },
        { label: 'Classe', widthRatio: 0.25 },
        { label: 'Statut', widthRatio: 0.15, align: 'center' },
      ],
      rows: [
        ['EL-001', 'Rabe Jean', '6e A', 'Actif'],
        ['EL-002', 'Rakoto Aina', '6e A', 'Actif'],
      ],
    },
  ],
};

describe('Archive module catalog & ZIP builder', () => {
  it('registers all 13 expected archive modules with permissions', () => {
    expect(ARCHIVE_MODULES.length).toBe(13);
    expect(isArchiveModuleKey('students')).toBe(true);
    expect(isArchiveModuleKey('grades')).toBe(true);
    expect(isArchiveModuleKey('report_cards')).toBe(true);
    expect(isArchiveModuleKey('academic_years')).toBe(true);
    expect(isArchiveModuleKey('unknown_module')).toBe(false);
    for (const mod of ARCHIVE_MODULES) {
      expect(mod.permission.length).toBeGreaterThan(3);
      expect(mod.slug.length).toBeGreaterThan(2);
    }
  });

  it('sanitizes zip entry names against path traversal', () => {
    expect(sanitizeZipEntryName('../../etc/passwd')).toBe('etc/passwd');
    expect(sanitizeZipEntryName('pdf\\..\\secret file.pdf')).toBe('pdf/secret_file.pdf');
    expect(sanitizeZipEntryName('...')).toBe('document.bin');
  });

  it('builds a valid ZIP buffer with local header, central directory, and EOCD', () => {
    const zip = buildZipArchive([
      { name: 'LISEZ-MOI.txt', data: Buffer.from('Archive Académia', 'utf8') },
      { name: 'pdf/eleves.pdf', data: Buffer.from('%PDF-1.4 sample', 'ascii') },
      { name: 'pdf/eleves.pdf', data: Buffer.from('%PDF-1.4 duplicate', 'ascii') },
    ]);

    expect(zip.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');
    // EOCD signature sits 22 bytes from end when comment length is 0
    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
    // All 3 entries preserved (duplicate renamed rather than overwritten)
    expect(zip.readUInt16LE(eocdOffset + 10)).toBe(3);
    expect(crc32(Buffer.from('123456789', 'ascii'))).toBe(0xcbf43926);
  });
});

describe('Archive PDF & Word (.docx) renderers', () => {
  it('renders a valid PDF buffer with cover page for consolidated archives', async () => {
    const pdfBuf = await renderArchivePdf([SAMPLE_PAYLOAD], SAMPLE_HEADER, {
      title: 'Archive complète — Test',
      includeCover: true,
    });
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(1000);
  });

  it('renders a valid Word (.docx) ZIP buffer', async () => {
    const docxBuf = await renderArchiveDocx([SAMPLE_PAYLOAD], SAMPLE_HEADER, {
      title: 'Archive complète — Test',
      includeCover: true,
    });
    expect(docxBuf.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');
    expect(docxBuf.length).toBeGreaterThan(1500);
  });
});

describe('PC ↔ Server sync manifest diff & safeguards', () => {
  const baseManifest: DatabaseManifest = {
    engine: 'sqlite',
    schemaSignature: 'sig-v1',
    scopeKey: 'default',
    generatedAt: '2026-12-21T08:00:00.000Z',
    totalRows: 10,
    groups: [
      {
        key: 'settings',
        label: 'Paramètres',
        description: '',
        rowCount: 1,
        lastUpdatedAt: '2026-12-21T08:00:00.000Z',
        hash: 'h-same',
      },
      {
        key: 'people',
        label: 'Élèves',
        description: '',
        rowCount: 5,
        lastUpdatedAt: '2026-12-21T08:00:00.000Z',
        hash: 'h-local',
      },
      {
        key: 'events',
        label: 'Événements',
        description: '',
        rowCount: 2,
        lastUpdatedAt: '2026-12-21T08:00:00.000Z',
        hash: 'h-events',
      },
      {
        key: 'timetable',
        label: 'Horaires',
        description: '',
        rowCount: 0,
        lastUpdatedAt: null,
        hash: 'h-empty',
      },
    ],
  };

  it('classifies IDENTICAL, DIVERGED, LOCAL_ONLY, and REMOTE_ONLY accurately', () => {
    const remote: DatabaseManifest = {
      ...baseManifest,
      groups: [
        { ...baseManifest.groups[0] },
        {
          ...baseManifest.groups[1],
          rowCount: 7,
          hash: 'h-remote',
        },
        {
          ...baseManifest.groups[2],
          rowCount: 0,
          lastUpdatedAt: null,
          hash: 'h-empty-events',
        },
        {
          ...baseManifest.groups[3],
          rowCount: 4,
          lastUpdatedAt: '2026-12-21T09:00:00.000Z',
          hash: 'h-remote-tt',
        },
      ],
    };

    const diff = compareManifests(baseManifest, remote);
    expect(diff.schemaCompatible).toBe(true);
    expect(diff.identicalCount).toBe(7); // 1 explicit identical + 6 omitted SYNC_GROUPS (0/0)
    expect(diff.divergedCount).toBe(3);

    const byKey = new Map(diff.items.map((item) => [item.key, item]));
    expect(byKey.get('settings')?.status).toBe('IDENTICAL');
    expect(byKey.get('people')?.status).toBe('DIVERGED');
    expect(byKey.get('people')?.delta).toBe(-2);
    expect(byKey.get('events')?.status).toBe('LOCAL_ONLY');
    expect(byKey.get('timetable')?.status).toBe('REMOTE_ONLY');
  });

  it('flags incompatible schema signatures', () => {
    const remote = { ...baseManifest, schemaSignature: 'sig-v2' };
    const diff = compareManifests(baseManifest, remote);
    expect(diff.schemaCompatible).toBe(false);
  });

  it('validates LAN HTTP / HTTPS server URLs and blocks unsafe targets', () => {
    expect(validateRemoteServerUrl('http://192.168.1.25:3000/')).toBe('http://192.168.1.25:3000');
    expect(validateRemoteServerUrl('https://ecole.example.org/app/')).toBe('https://ecole.example.org/app');

    expect(() => validateRemoteServerUrl('')).toThrow();
    expect(() => validateRemoteServerUrl('ftp://192.168.1.25')).toThrow();
    expect(() => validateRemoteServerUrl('file:///etc/passwd')).toThrow();
    expect(() => validateRemoteServerUrl('http://admin:secret@192.168.1.25:3000')).toThrow();
    expect(() => validateRemoteServerUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => validateRemoteServerUrl('http://metadata.google.internal')).toThrow();
    expect(() => validateRemoteServerUrl('http://0.0.0.0:3000')).toThrow();
  });

  it('rejects empty or non-SQLite snapshot buffers', async () => {
    await expect(validateSqliteSnapshotBuffer(Buffer.alloc(0))).rejects.toThrow();
    await expect(
      validateSqliteSnapshotBuffer(Buffer.from('not a sqlite database file', 'utf8')),
    ).rejects.toThrow();
  });
});
