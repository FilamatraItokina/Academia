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

    expect(zip.subarray(0, 4).toString('binary')).toBe(
      Buffer.from([0x50, 0x4b, 0x03, 0x04]).toString('binary')
    );
    const eocdOffset = zip.length - 22;
    expect(zip.readUInt32LE(eocdOffset)).toBe(0x06054b50);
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
    expect(docxBuf.subarray(0, 4).toString('binary')).toBe(
      Buffer.from([0x50, 0x4b, 0x03, 0x04]).toString('binary')
    );
    expect(docxBuf.length).toBeGreaterThan(1500);
  });
});
