import {
  AlignmentType,
  BorderStyle,
  convertMillimetersToTwip,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import type { ReportCardDetail } from './report-card.types.ts';

interface SchoolHeaderInfo {
  schoolName: string;
  address: string;
  phone: string;
  email: string;
}

const NO_BORDER = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const THIN_SLATE_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: 'CBD5E1',
};

const SOFT_ROW_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: 'E2E8F0',
};

const SUMMARY_BORDER = {
  style: BorderStyle.SINGLE,
  size: 6,
  color: '94A3B8',
};

export async function buildReportCardDocxBuffer(
  detail: ReportCardDetail,
  school: SchoolHeaderInfo
): Promise<Buffer> {
  const usableWidthDxa = convertMillimetersToTwip(180); // A4 (210mm) - 2*15mm margins
  const halfWidthDxa = Math.floor(usableWidthDxa / 2);

  // Header Banner
  const headerTable = new Table({
    width: { size: usableWidthDxa, type: WidthType.DXA },
    columnWidths: [Math.round(usableWidthDxa * 0.62), Math.round(usableWidthDxa * 0.38)],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0F172A' },
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
            margins: { top: 140, bottom: 140, left: 180, right: 120 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: school.schoolName.toUpperCase(),
                    bold: true,
                    size: 26,
                    color: 'FFFFFF',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text:
                      [school.address, school.phone, school.email].filter(Boolean).join(' · ') ||
                      'Établissement d’enseignement secondaire',
                    size: 16,
                    color: 'CBD5E1',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0F172A' },
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
            margins: { top: 140, bottom: 140, left: 120, right: 180 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: 'BULLETIN SCOLAIRE',
                    bold: true,
                    size: 22,
                    color: 'FFFFFF',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${detail.termName} · ${detail.academicYearName}`,
                    size: 18,
                    color: 'E2E8F0',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Student & Attendance Info Box
  const studentInfoTable = new Table({
    width: { size: usableWidthDxa, type: WidthType.DXA },
    columnWidths: [halfWidthDxa, usableWidthDxa - halfWidthDxa],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            borders: {
              top: THIN_SLATE_BORDER,
              bottom: THIN_SLATE_BORDER,
              left: THIN_SLATE_BORDER,
              right: SOFT_ROW_BORDER,
            },
            margins: { top: 120, bottom: 120, left: 160, right: 120 },
            children: [
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: 'ÉLÈVE',
                    size: 15,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: `${detail.studentLastName} ${detail.studentFirstName}`,
                    bold: true,
                    size: 23,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Matricule : ${detail.studentMatricule}   ·   Né(e) le : ${detail.studentDateOfBirth}`,
                    size: 17,
                    color: '475569',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            borders: {
              top: THIN_SLATE_BORDER,
              bottom: THIN_SLATE_BORDER,
              left: SOFT_ROW_BORDER,
              right: THIN_SLATE_BORDER,
            },
            margins: { top: 120, bottom: 120, left: 140, right: 160 },
            children: [
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: 'CLASSE & ASSIDUITÉ',
                    size: 15,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: `${detail.className} (${detail.levelName})`,
                    bold: true,
                    size: 21,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Effectif : ${detail.totalStudents} élève(s)   ·   Absences : ${detail.absencesCount}   ·   Retards : ${detail.latesCount}`,
                    size: 17,
                    color: '475569',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Subjects Table
  const colWidths = [
    Math.round(usableWidthDxa * 0.30),
    Math.round(usableWidthDxa * 0.08),
    Math.round(usableWidthDxa * 0.12),
    Math.round(usableWidthDxa * 0.12),
    usableWidthDxa -
      Math.round(usableWidthDxa * 0.30) -
      Math.round(usableWidthDxa * 0.08) -
      Math.round(usableWidthDxa * 0.12) -
      Math.round(usableWidthDxa * 0.12),
  ];

  const subjectHeaderRow = new TableRow({
    tableHeader: true,
    children: [
      { label: 'Matière & Enseignant', align: AlignmentType.LEFT },
      { label: 'Coeff.', align: AlignmentType.CENTER },
      { label: 'Moy. Élève', align: AlignmentType.RIGHT },
      { label: 'Moy. Classe', align: AlignmentType.RIGHT },
      { label: 'Appréciation du professeur', align: AlignmentType.LEFT },
    ].map(
      (col) =>
        new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
          borders: {
            top: THIN_SLATE_BORDER,
            bottom: THIN_SLATE_BORDER,
            left: SOFT_ROW_BORDER,
            right: SOFT_ROW_BORDER,
          },
          margins: { top: 90, bottom: 90, left: 100, right: 100 },
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: col.align,
              children: [
                new TextRun({
                  text: col.label,
                  bold: true,
                  size: 17,
                  color: '334155',
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        })
    ),
  });

  const subjectRows = detail.subjects.map((sub, idx) => {
    const fill = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    const isLow = sub.subjectAverage !== null && sub.subjectAverage < 10;
    const cellBorders = {
      top: SOFT_ROW_BORDER,
      bottom: SOFT_ROW_BORDER,
      left: SOFT_ROW_BORDER,
      right: SOFT_ROW_BORDER,
    };
    const cellMargins = { top: 80, bottom: 80, left: 100, right: 100 };

    return new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: cellBorders,
          margins: cellMargins,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: sub.subjectName,
                  bold: true,
                  size: 17,
                  color: '0F172A',
                  font: 'Calibri',
                }),
              ],
            }),
            ...(sub.teacherFullName
              ? [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: sub.teacherFullName,
                        size: 15,
                        color: '64748B',
                        font: 'Calibri',
                      }),
                    ],
                  }),
                ]
              : []),
          ],
        }),
        new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: cellBorders,
          margins: cellMargins,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({
                  text: String(sub.coefficient),
                  size: 17,
                  color: '334155',
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: cellBorders,
          margins: cellMargins,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: sub.subjectAverage !== null ? sub.subjectAverage.toFixed(2) : '—',
                  bold: true,
                  size: 18,
                  color: isLow ? 'B91C1C' : '0F172A',
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: cellBorders,
          margins: cellMargins,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: sub.classSubjectAverage !== null ? sub.classSubjectAverage.toFixed(2) : '—',
                  size: 17,
                  color: '64748B',
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        }),
        new TableCell({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill },
          borders: cellBorders,
          margins: cellMargins,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: sub.teacherRemark || '—',
                  size: 16,
                  color: '334155',
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        }),
      ],
    });
  });

  const subjectsTable = new Table({
    width: { size: usableWidthDxa, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [subjectHeaderRow, ...subjectRows],
  });

  // Summary Metrics Table
  const thirdWidthDxa = Math.floor(usableWidthDxa / 3);
  const summaryTable = new Table({
    width: { size: usableWidthDxa, type: WidthType.DXA },
    columnWidths: [thirdWidthDxa, thirdWidthDxa, usableWidthDxa - thirdWidthDxa * 2],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          {
            label: 'MOYENNE GÉNÉRALE',
            value:
              detail.generalAverage !== null ? `${detail.generalAverage.toFixed(2)} / 20` : '—',
            size: 24,
          },
          {
            label: 'MOYENNE DE CLASSE',
            value: detail.classAverage !== null ? `${detail.classAverage.toFixed(2)} / 20` : '—',
            size: 24,
          },
          {
            label: 'RANG & DISTINCTION',
            value: `${detail.rank !== null ? `${detail.rank}e / ${detail.totalStudents}` : '—'}${
              detail.honorMention ? ` · ${detail.honorMention}` : ''
            }`,
            size: 20,
          },
        ].map(
          (item) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
              borders: {
                top: SUMMARY_BORDER,
                bottom: SUMMARY_BORDER,
                left: SUMMARY_BORDER,
                right: SUMMARY_BORDER,
              },
              margins: { top: 110, bottom: 110, left: 140, right: 140 },
              children: [
                new Paragraph({
                  spacing: { after: 50 },
                  children: [
                    new TextRun({
                      text: item.label,
                      size: 15,
                      color: '64748B',
                      font: 'Calibri',
                    }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: item.value,
                      bold: true,
                      size: item.size,
                      color: '0F172A',
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            })
        ),
      }),
    ],
  });

  // Council Remark Box
  const councilRemarkTable = new Table({
    width: { size: usableWidthDxa, type: WidthType.DXA },
    columnWidths: [usableWidthDxa],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            borders: {
              top: THIN_SLATE_BORDER,
              bottom: THIN_SLATE_BORDER,
              left: THIN_SLATE_BORDER,
              right: THIN_SLATE_BORDER,
            },
            margins: { top: 110, bottom: 120, left: 160, right: 160 },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: 'APPRÉCIATION DU CONSEIL DE CLASSE',
                    bold: true,
                    size: 16,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: detail.councilRemark || 'Aucune appréciation générale enregistrée.',
                    size: 18,
                    color: '1E293B',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // Footer Signature Table
  const statusLabel =
    detail.status === 'VALIDATED' && detail.validatedAt
      ? `Document validé le ${detail.validatedAt.slice(0, 10)}`
      : 'Document provisoire (brouillon non validé)';

  const footerTable = new Table({
    width: { size: usableWidthDxa, type: WidthType.DXA },
    columnWidths: [halfWidthDxa, usableWidthDxa - halfWidthDxa],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: statusLabel,
                    italics: true,
                    size: 16,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'Le Chef d’établissement',
                    bold: true,
                    size: 17,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const spacer = () =>
    new Paragraph({
      spacing: { before: 120, after: 40 },
      children: [],
    });

  const doc = new Document({
    title: `Bulletin scolaire - ${detail.studentLastName} ${detail.studentFirstName} - ${detail.termName}`,
    creator: school.schoolName,
    sections: [
      {
        properties: {
          page: {
            size: {
              width: convertMillimetersToTwip(210),
              height: convertMillimetersToTwip(297),
            },
            margin: {
              top: convertMillimetersToTwip(14),
              right: convertMillimetersToTwip(15),
              bottom: convertMillimetersToTwip(14),
              left: convertMillimetersToTwip(15),
            },
          },
        },
        children: [
          headerTable,
          spacer(),
          studentInfoTable,
          spacer(),
          subjectsTable,
          spacer(),
          summaryTable,
          spacer(),
          councilRemarkTable,
          spacer(),
          footerTable,
        ],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
