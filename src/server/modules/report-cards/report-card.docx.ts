import { PROMOTION_DECISION_LABELS } from './report-card.types.ts';
import {
  AlignmentType,
  BorderStyle,
  convertMillimetersToTwip,
  Document,
  ImageRun,
  Packer,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { renderProgressionChartPng } from './progression-chart.png.ts';
import { renderQrCodePngBuffer } from './report-card.authenticity.ts';
import type { SchoolHeaderInfo } from './report-card.pdf.ts';
import type { ReportCardDetail } from './report-card.types.ts';

const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const THIN_SLATE_BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
const SOFT_ROW_BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' };
const SUMMARY_BORDER = { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' };
const CUT_BORDER = { style: BorderStyle.DASHED, size: 6, color: 'CBD5E1' };

function compactText(text: string, size: number, opts?: { bold?: boolean; color?: string; italics?: boolean }) {
  return new TextRun({
    text,
    size,
    bold: opts?.bold,
    italics: opts?.italics,
    color: opts?.color ?? '0F172A',
    font: 'Calibri',
  });
}

function decodeRasterIconForDocx(
  dataUrl?: string | null
): { type: 'png' | 'jpg'; data: Buffer } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  try {
    return {
      type: match[1] === 'png' ? 'png' : 'jpg',
      data: Buffer.from(match[2], 'base64'),
    };
  } catch {
    return null;
  }
}

function getStudentInitials(firstName: string, lastName: string): string {
  const a = (lastName.trim()[0] ?? '').toUpperCase();
  const b = (firstName.trim()[0] ?? '').toUpperCase();
  return `${a}${b}` || 'EL';
}

function buildSignatureBoxesDocxTable(
  detail: ReportCardDetail,
  school: SchoolHeaderInfo,
  halfWidthDxa: number
): Table {
  const gapDxa = 140;
  const boxW = Math.floor((halfWidthDxa - gapDxa) / 2);
  const rightW = halfWidthDxa - boxW - gapDxa;
  const prefectTitle = (school.prefectTitle?.trim() || 'Préfet d’études').toUpperCase();
  const prefectName = school.prefectName?.trim() || '';
  const homeroomName = detail.homeroomTeacherFullName?.trim() || '';

  const makeBox = (label: string, name: string) =>
    new TableCell({
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFFFFF' },
      borders: {
        top: THIN_SLATE_BORDER,
        bottom: THIN_SLATE_BORDER,
        left: THIN_SLATE_BORDER,
        right: THIN_SLATE_BORDER,
      },
      margins: { top: 45, bottom: 55, left: 75, right: 75 },
      children: [
        new Paragraph({
          children: [compactText(label, 10, { bold: true, color: '475569' })],
        }),
        new Paragraph({
          spacing: { after: 280 },
          children: [
            compactText(name || 'Non renseigné', 11, {
              bold: Boolean(name),
              italics: !name,
              color: name ? '0F172A' : '94A3B8',
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [compactText('____________________________', 9, { color: 'E2E8F0' })],
        }),
      ],
    });

  return new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: [boxW, gapDxa, rightW],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          makeBox('TITULAIRE DE CLASSE', homeroomName),
          new TableCell({
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ children: [] })],
          }),
          makeBox(prefectTitle, prefectName),
        ],
      }),
    ],
  });
}

function buildSchoolLogoCell(
  logo: { type: 'png' | 'jpg'; data: Buffer },
  bgHex: string,
  widthDxa: number
): TableCell {
  return new TableCell({
    width: { size: widthDxa, type: WidthType.DXA },
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: bgHex },
    borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
    margins: { top: 80, bottom: 80, left: 100, right: 40 },
    verticalAlign: VerticalAlign.CENTER,
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            type: logo.type,
            data: logo.data,
            transformation: { width: 38, height: 38 },
          }),
        ],
      }),
    ],
  });
}

function buildAuthenticityDocxTable(
  qrPng: Buffer,
  detail: ReportCardDetail,
  halfWidthDxa: number,
  heading: string
): Table {
  const qrColW = 980;
  const validatedDate = detail.validatedAt ? detail.validatedAt.slice(0, 10) : '';
  return new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: [qrColW, halfWidthDxa - qrColW],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFFFFF' },
            borders: {
              top: THIN_SLATE_BORDER,
              bottom: THIN_SLATE_BORDER,
              left: THIN_SLATE_BORDER,
              right: NO_BORDER,
            },
            margins: { top: 45, bottom: 45, left: 50, right: 30 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new ImageRun({
                    type: 'png',
                    data: qrPng,
                    transformation: { width: 52, height: 52 },
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
            borders: {
              top: THIN_SLATE_BORDER,
              bottom: THIN_SLATE_BORDER,
              left: NO_BORDER,
              right: THIN_SLATE_BORDER,
            },
            margins: { top: 45, bottom: 45, left: 50, right: 70 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                children: [compactText(heading, 11, { bold: true, color: '047857' })],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Code : ${detail.verificationCode ?? ''}`,
                    size: 13,
                    bold: true,
                    color: '0F172A',
                    font: 'Courier New',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  compactText(
                    `Sceau : ${detail.verificationSeal ?? ''}${validatedDate ? ` · Validé le ${validatedDate}` : ''}`,
                    10,
                    { color: '475569' }
                  ),
                ],
              }),
              new Paragraph({
                children: [
                  compactText('Scannez ce QR sans appli ni Internet pour vérifier.', 10, {
                    italics: true,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildHalfReportCardContent(
  detail: ReportCardDetail,
  school: SchoolHeaderInfo,
  halfWidthDxa: number,
  includeMiniChart: boolean,
  qrPng?: Buffer | null
): Array<Paragraph | Table> {
  const displaySchoolName = (school.schoolName?.trim() || 'Académia').toUpperCase();
  const cohortText = detail.cohortLabel || detail.levelName;
  const cohortAvg = detail.cohortAverage ?? detail.classAverage;
  const logo = decodeRasterIconForDocx(school.appIconUrl);
  const contactLine1 = school.address?.trim() || '';
  const contactLine2 = [
    school.phone?.trim() ? `Tél. : ${school.phone.trim()}` : '',
    school.email?.trim() || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const logoColW = logo ? 760 : 0;
  const rightColW = Math.round(halfWidthDxa * 0.31);
  const infoColW = halfWidthDxa - logoColW - rightColW;
  const headerInfoParagraphs: Paragraph[] = [
    new Paragraph({
      children: [compactText(displaySchoolName, 17, { bold: true, color: 'FFFFFF' })],
    }),
  ];
  if (contactLine1) {
    headerInfoParagraphs.push(
      new Paragraph({ children: [compactText(contactLine1, 12, { color: 'CBD5E1' })] })
    );
  }
  if (contactLine2) {
    headerInfoParagraphs.push(
      new Paragraph({ children: [compactText(contactLine2, 12, { color: 'CBD5E1' })] })
    );
  }
  if (!contactLine1 && !contactLine2) {
    headerInfoParagraphs.push(
      new Paragraph({
        children: [compactText('Établissement d’enseignement secondaire', 12, { color: 'CBD5E1' })],
      })
    );
  }

  const headerCells: TableCell[] = [];
  if (logo) {
    headerCells.push(buildSchoolLogoCell(logo, '0F172A', logoColW));
  }
  headerCells.push(
    new TableCell({
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0F172A' },
      borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
      margins: { top: 85, bottom: 85, left: logo ? 50 : 110, right: 60 },
      verticalAlign: VerticalAlign.CENTER,
      children: headerInfoParagraphs,
    }),
    new TableCell({
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0F172A' },
      borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
      margins: { top: 85, bottom: 85, left: 60, right: 110 },
      verticalAlign: VerticalAlign.CENTER,
      children: [
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [
            compactText(detail.isFinalTerm ? 'BULLETIN FINAL' : 'BULLETIN SCOLAIRE', 15, {
              bold: true,
              color: 'FFFFFF',
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [compactText(detail.termName, 12, { color: 'E0E7FF' })],
        }),
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [compactText(`Année ${detail.academicYearName}`, 12, { color: 'CBD5E1' })],
        }),
        ...(detail.academicYearSlogan
          ? [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [compactText(detail.academicYearSlogan, 10, { color: 'E0E7FF', italics: true })],
              }),
            ]
          : []),
      ],
    })
  );

  const headerTable = new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: logo ? [logoColW, infoColW, rightColW] : [infoColW, rightColW],
    rows: [new TableRow({ children: headerCells })],
  });

  const studentPhoto = decodeRasterIconForDocx(detail.studentPhotoUrl);
  const photoColW = 720;
  const infoSplit = Math.round((halfWidthDxa - photoColW) * 0.56);
  const cohortColW = halfWidthDxa - photoColW - infoSplit;
  const studentTable = new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: [photoColW, infoSplit, cohortColW],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: THIN_SLATE_BORDER, right: SOFT_ROW_BORDER },
            margins: { top: 45, bottom: 45, left: 45, right: 45 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: studentPhoto
                  ? [
                      new ImageRun({
                        type: studentPhoto.type,
                        data: studentPhoto.data,
                        transformation: { width: 38, height: 46 },
                      }),
                    ]
                  : [
                      compactText(
                        getStudentInitials(detail.studentFirstName, detail.studentLastName),
                        16,
                        { bold: true, color: '475569' }
                      ),
                    ],
              }),
            ],
          }),
          new TableCell({
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER },
            margins: { top: 65, bottom: 65, left: 80, right: 60 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({ children: [compactText('ÉLÈVE', 12, { color: '64748B' })] }),
              new Paragraph({
                children: [compactText(`${detail.studentLastName} ${detail.studentFirstName}`, 16, { bold: true })],
              }),
              new Paragraph({
                children: [compactText(`Mat. ${detail.studentMatricule} · Né(e) ${detail.studentDateOfBirth}`, 12, { color: '475569' })],
              }),
            ],
          }),
          new TableCell({
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: THIN_SLATE_BORDER },
            margins: { top: 65, bottom: 65, left: 80, right: 90 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({ children: [compactText('CLASSE & COHORTE', 12, { color: '64748B' })] }),
              new Paragraph({
                children: [compactText(`${detail.className} · ${cohortText}`, 15, { bold: true })],
              }),
              new Paragraph({
                children: [
                  compactText(
                    `Eff. niv. ${detail.totalStudents} · Abs. ${detail.absencesCount} · Ret. ${detail.latesCount}`,
                    12,
                    { color: '475569' }
                  ),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const c1 = Math.round(halfWidthDxa * 0.31);
  const c2 = Math.round(halfWidthDxa * 0.08);
  const c3 = Math.round(halfWidthDxa * 0.12);
  const c4 = Math.round(halfWidthDxa * 0.12);
  const c5 = halfWidthDxa - c1 - c2 - c3 - c4;

  const subjectRows = [
    new TableRow({
      tableHeader: true,
      children: [
        { text: 'Matière', align: AlignmentType.LEFT },
        { text: 'Coef.', align: AlignmentType.CENTER },
        { text: 'Élève', align: AlignmentType.RIGHT },
        { text: 'Niv.', align: AlignmentType.RIGHT },
        { text: 'Appréciation', align: AlignmentType.LEFT },
      ].map(
        (h) =>
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER },
            margins: { top: 45, bottom: 45, left: 55, right: 55 },
            children: [
              new Paragraph({
                alignment: h.align,
                children: [compactText(h.text, 13, { bold: true, color: '334155' })],
              }),
            ],
          })
      ),
    }),
    ...detail.subjects.map((sub, idx) => {
      const fill = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
      const borders = { top: SOFT_ROW_BORDER, bottom: SOFT_ROW_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER };
      const margins = { top: 40, bottom: 40, left: 55, right: 55 };
      return new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill },
            borders,
            margins,
            verticalAlign: VerticalAlign.CENTER,
            children: [new Paragraph({ children: [compactText(sub.subjectName, 13, { bold: true })] })],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill },
            borders,
            margins,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [compactText(String(sub.coefficient), 13, { color: '334155' })],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill },
            borders,
            margins,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  compactText(
                    sub.subjectAverage !== null ? sub.subjectAverage.toFixed(2) : '—',
                    13,
                    {
                      bold: true,
                      color: sub.subjectAverage !== null && sub.subjectAverage < 10 ? 'B91C1C' : '0F172A',
                    }
                  ),
                ],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill },
            borders,
            margins,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  compactText(
                    sub.classSubjectAverage !== null ? sub.classSubjectAverage.toFixed(2) : '—',
                    13,
                    { color: '64748B' }
                  ),
                ],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill },
            borders,
            margins,
            children: [
              new Paragraph({ children: [compactText(sub.teacherRemark || '—', 12, { color: '334155' })] }),
            ],
          }),
        ],
      });
    }),
  ];

  const subjectsTable = new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: [c1, c2, c3, c4, c5],
    rows: subjectRows,
  });

  const k1 = Math.floor(halfWidthDxa * 0.25);
  const k2 = Math.floor(halfWidthDxa * 0.24);
  const k3 = Math.floor(halfWidthDxa * 0.23);
  const k4 = halfWidthDxa - k1 - k2 - k3;
  const summaryTable = new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: [k1, k2, k3, k4],
    rows: [
      new TableRow({
        children: [
          {
            label: 'MOYENNE GÉNÉRALE',
            value: detail.generalAverage !== null ? `${detail.generalAverage.toFixed(2)} / 20` : '—',
            color: '0F172A',
          },
          {
            label: `MOY. ${cohortText.toUpperCase()}`.slice(0, 18),
            value: cohortAvg !== null ? `${cohortAvg.toFixed(2)} / 20` : '—',
            color: '0F172A',
          },
          {
            label: 'RANG NIVEAU',
            value: detail.rank !== null ? `${detail.rank}e / ${detail.totalStudents}` : 'Non classé',
            color: '0F172A',
          },
          {
            label: 'ABS. / RETARDS',
            value: `${detail.absencesCount} abs. · ${detail.latesCount} ret.`,
            color: detail.absencesCount > 0 || detail.latesCount > 0 ? '9A3412' : '0F172A',
          },
        ].map(
          (k) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
              borders: { top: SUMMARY_BORDER, bottom: SUMMARY_BORDER, left: SUMMARY_BORDER, right: SUMMARY_BORDER },
              margins: { top: 55, bottom: 55, left: 55, right: 55 },
              children: [
                new Paragraph({ children: [compactText(k.label, 10, { color: '64748B' })] }),
                new Paragraph({ children: [compactText(k.value, 14, { bold: true, color: k.color })] }),
              ],
            })
        ),
      }),
    ],
  });

  const spacer = () => new Paragraph({ spacing: { before: 70, after: 20 }, children: [] });

  const children: Array<Paragraph | Table> = [
    headerTable,
    spacer(),
    studentTable,
    spacer(),
    subjectsTable,
    spacer(),
    summaryTable,
  ];

  if (includeMiniChart) {
    const pts =
      detail.progressionSeries && detail.progressionSeries.length > 0
        ? detail.progressionSeries
        : [
            {
              termId: detail.termId,
              termName: detail.termName,
              orderIndex: detail.termOrderIndex,
              studentAverage: detail.generalAverage,
              cohortAverage: cohortAvg,
              rank: detail.rank,
              totalStudents: detail.totalStudents,
              isCurrent: true,
            },
          ];
    const chartPng = renderProgressionChartPng(pts, 520, 175);
    children.push(
      spacer(),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            type: 'png',
            data: chartPng,
            transformation: { width: 455, height: 152 },
          }),
        ],
      })
    );
  }

  children.push(
    spacer(),
    new Table({
      width: { size: halfWidthDxa, type: WidthType.DXA },
      columnWidths: [halfWidthDxa],
      rows: [
        new TableRow({
          children: [
            new TableCell({
              borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: THIN_SLATE_BORDER, right: THIN_SLATE_BORDER },
              margins: { top: 60, bottom: 70, left: 90, right: 90 },
              children: [
                new Paragraph({
                  children: [compactText(PROMOTION_DECISION_LABELS[detail.promotionDecision ?? '']
      ? `APPRÉCIATION DU CONSEIL DE CLASSE — DÉCISION : ${PROMOTION_DECISION_LABELS[detail.promotionDecision ?? '']}`
      : 'APPRÉCIATION DU CONSEIL DE CLASSE', 12, { bold: true, color: '64748B' })],
                }),
                new Paragraph({
                  children: [compactText(detail.councilRemark || 'Aucune appréciation enregistrée.', 14, { color: '1E293B' })],
                }),
              ],
            }),
          ],
        }),
      ],
    })
  );

  children.push(
    spacer(),
    buildSignatureBoxesDocxTable(detail, school, halfWidthDxa)
  );

  if (detail.status === 'VALIDATED' && detail.verificationCode && qrPng) {
    children.push(
      spacer(),
      buildAuthenticityDocxTable(
        qrPng,
        detail,
        halfWidthDxa,
        'BULLETIN OFFICIEL · VÉRIFIABLE HORS LIGNE'
      ),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 40 },
        children: [compactText('Le Chef d’établissement', 12, { bold: true })],
      })
    );
  } else {
    children.push(
      new Paragraph({
        spacing: { before: 80 },
        children: [
          compactText(
            detail.status === 'VALIDATED' && detail.validatedAt
              ? `Validé le ${detail.validatedAt.slice(0, 10)}${detail.honorMention ? ` · ${detail.honorMention}` : ''}`
              : 'Document provisoire (brouillon)',
            12,
            { italics: true, color: '64748B' }
          ),
        ],
      })
    );
  }

  return children;
}

function buildAnnualSummaryHalfContent(
  detail: ReportCardDetail,
  school: SchoolHeaderInfo,
  halfWidthDxa: number,
  annualQrPng?: Buffer | null
): Array<Paragraph | Table> {
  const summary = detail.annualSummary!;
  const cohortText = detail.cohortLabel || detail.levelName;
  const displaySchoolName = (school.schoolName?.trim() || 'Académia').toUpperCase();
  const logo = decodeRasterIconForDocx(school.appIconUrl);
  const contactSummary = [
    school.address?.trim() || '',
    school.phone?.trim() ? `Tél. : ${school.phone.trim()}` : '',
    school.email?.trim() || '',
  ]
    .filter(Boolean)
    .join(' · ');
  const spacer = () => new Paragraph({ spacing: { before: 70, after: 20 }, children: [] });

  const logoColW = logo ? 760 : 0;
  const rightColW = Math.round(halfWidthDxa * 0.28);
  const infoColW = halfWidthDxa - logoColW - rightColW;

  const annualHeaderCells: TableCell[] = [];
  if (logo) {
    annualHeaderCells.push(buildSchoolLogoCell(logo, '1E293B', logoColW));
  }
  annualHeaderCells.push(
    new TableCell({
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: '1E293B' },
      borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
      margins: { top: 85, bottom: 85, left: logo ? 50 : 110, right: 60 },
      verticalAlign: VerticalAlign.CENTER,
      children: [
        new Paragraph({
          children: [compactText('BILAN ANNUEL & PROGRESSION', 16, { bold: true, color: 'FFFFFF' })],
        }),
        new Paragraph({
          children: [compactText(displaySchoolName, 13, { bold: true, color: 'E2E8F0' })],
        }),
        new Paragraph({
          children: [
            compactText(contactSummary || `Année scolaire ${detail.academicYearName}`, 11, {
              color: 'CBD5E1',
            }),
          ],
        }),
      ],
    }),
    new TableCell({
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: '1E293B' },
      borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
      margins: { top: 85, bottom: 85, left: 60, right: 110 },
      verticalAlign: VerticalAlign.CENTER,
      children: [
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [compactText(cohortText, 15, { bold: true, color: 'E0E7FF' })],
        }),
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          children: [compactText(`Année ${detail.academicYearName}`, 12, { color: 'CBD5E1' })],
        }),
        ...(detail.academicYearSlogan
          ? [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [compactText(detail.academicYearSlogan, 10, { color: 'E0E7FF', italics: true })],
              }),
            ]
          : []),
      ],
    })
  );

  const headerTable = new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: logo ? [logoColW, infoColW, rightColW] : [infoColW, rightColW],
    rows: [new TableRow({ children: annualHeaderCells })],
  });

  const pW = [
    Math.round(halfWidthDxa * 0.24),
    Math.round(halfWidthDxa * 0.11),
    Math.round(halfWidthDxa * 0.11),
    Math.round(halfWidthDxa * 0.15),
    Math.round(halfWidthDxa * 0.09),
    Math.round(halfWidthDxa * 0.09),
    halfWidthDxa - Math.round(halfWidthDxa * 0.79),
  ];

  const totalAbsences = summary.periods.reduce((acc, p) => acc + p.absencesCount, 0);
  const totalLates = summary.periods.reduce((acc, p) => acc + p.latesCount, 0);

  const periodTable = new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: pW,
    rows: [
      new TableRow({
        tableHeader: true,
        children: ['Période', 'Élève', 'Niveau', 'Rang niv.', 'Abs.', 'Ret.', 'Mention'].map(
          (lbl, i) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
              borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER },
              margins: { top: 45, bottom: 45, left: 45, right: 45 },
              children: [
                new Paragraph({
                  alignment:
                    i === 1 || i === 2
                      ? AlignmentType.RIGHT
                      : i === 3 || i === 4 || i === 5
                        ? AlignmentType.CENTER
                        : AlignmentType.LEFT,
                  children: [compactText(lbl, 12, { bold: true, color: '334155' })],
                }),
              ],
            })
        ),
      }),
      ...summary.periods.map((p, idx) => {
        const fill = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
        const borders = { top: SOFT_ROW_BORDER, bottom: SOFT_ROW_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER };
        const margins = { top: 40, bottom: 40, left: 45, right: 45 };
        return new TableRow({
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill },
              borders,
              margins,
              children: [new Paragraph({ children: [compactText(p.termName, 12, { bold: true })] })],
            }),
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill },
              borders,
              margins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [compactText(p.studentAverage !== null ? p.studentAverage.toFixed(2) : '—', 12, { bold: true })],
                }),
              ],
            }),
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill },
              borders,
              margins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [compactText(p.cohortAverage !== null ? p.cohortAverage.toFixed(2) : '—', 12, { color: '64748B' })],
                }),
              ],
            }),
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill },
              borders,
              margins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [compactText(p.rank !== null ? `${p.rank}e / ${p.totalStudents}` : '—', 12)],
                }),
              ],
            }),
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill },
              borders,
              margins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    compactText(String(p.absencesCount), 12, {
                      bold: p.absencesCount > 0,
                      color: p.absencesCount > 0 ? '9A3412' : '475569',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill },
              borders,
              margins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    compactText(String(p.latesCount), 12, {
                      bold: p.latesCount > 0,
                      color: p.latesCount > 0 ? '92400E' : '475569',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill },
              borders,
              margins,
              children: [new Paragraph({ children: [compactText(p.honorMention || '—', 11, { color: '475569' })] })],
            }),
          ],
        });
      }),
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 4,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER },
            margins: { top: 40, bottom: 40, left: 45, right: 45 },
            children: [
              new Paragraph({
                children: [compactText('TOTAL ANNUEL ASSIDUITÉ', 11, { bold: true, color: '0F172A' })],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER },
            margins: { top: 40, bottom: 40, left: 45, right: 45 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  compactText(String(totalAbsences), 12, {
                    bold: true,
                    color: totalAbsences > 0 ? '9A3412' : '0F172A',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER },
            margins: { top: 40, bottom: 40, left: 45, right: 45 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  compactText(String(totalLates), 12, {
                    bold: true,
                    color: totalLates > 0 ? '92400E' : '0F172A',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
            borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: SOFT_ROW_BORDER, right: SOFT_ROW_BORDER },
            margins: { top: 40, bottom: 40, left: 45, right: 45 },
            children: [
              new Paragraph({
                children: [compactText(`${totalAbsences} abs. · ${totalLates} ret.`, 11, { color: '475569' })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const tW = Math.floor(halfWidthDxa / 3);
  const annualKpiTable = new Table({
    width: { size: halfWidthDxa, type: WidthType.DXA },
    columnWidths: [tW, tW, halfWidthDxa - tW * 2],
    rows: [
      new TableRow({
        children: [
          {
            label: 'MOYENNE ANNUELLE',
            value: summary.annualAverage !== null ? `${summary.annualAverage.toFixed(2)} / 20` : '—',
          },
          {
            label: 'MOY. ANN. NIVEAU',
            value: summary.cohortAnnualAverage !== null ? `${summary.cohortAnnualAverage.toFixed(2)} / 20` : '—',
          },
          {
            label: 'RANG ANNUEL NIVEAU',
            value:
              summary.annualRank !== null
                ? `${summary.annualRank}e / ${summary.cohortTotalStudents}`
                : 'Non classé',
          },
        ].map(
          (k) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF2FF' },
              borders: { top: SUMMARY_BORDER, bottom: SUMMARY_BORDER, left: SUMMARY_BORDER, right: SUMMARY_BORDER },
              margins: { top: 65, bottom: 65, left: 70, right: 70 },
              children: [
                new Paragraph({ children: [compactText(k.label, 11, { bold: true, color: '3730A3' })] }),
                new Paragraph({ children: [compactText(k.value, 19, { bold: true })] }),
              ],
            })
        ),
      }),
    ],
  });

  const pts =
    detail.progressionSeries && detail.progressionSeries.length > 0
      ? detail.progressionSeries
      : summary.periods.map((p) => ({
          termId: p.termId,
          termName: p.termName,
          orderIndex: p.orderIndex,
          studentAverage: p.studentAverage,
          cohortAverage: p.cohortAverage,
          rank: p.rank,
          totalStudents: p.totalStudents,
          isCurrent: p.termId === detail.termId,
        }));
  const chartPng = renderProgressionChartPng(pts, 560, 200);

  return [
    headerTable,
    spacer(),
    periodTable,
    spacer(),
    annualKpiTable,
    spacer(),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new ImageRun({
          type: 'png',
          data: chartPng,
          transformation: { width: 455, height: 162 },
        }),
      ],
    }),
    spacer(),
    new Table({
      width: { size: halfWidthDxa, type: WidthType.DXA },
      columnWidths: [halfWidthDxa],
      rows: [
        new TableRow({
          children: [
            new TableCell({
              borders: { top: THIN_SLATE_BORDER, bottom: THIN_SLATE_BORDER, left: THIN_SLATE_BORDER, right: THIN_SLATE_BORDER },
              margins: { top: 65, bottom: 75, left: 90, right: 90 },
              children: [
                new Paragraph({
                  children: [compactText('DÉCISION ANNUELLE DU CONSEIL', 12, { bold: true, color: '64748B' })],
                }),
                new Paragraph({
                  children: [
                    compactText(
                      [
                        `Décision : ${PROMOTION_DECISION_LABELS[detail.promotionDecision ?? ''] ?? '_______________'}`,
                        summary.annualHonorMention ? `Distinction annuelle : ${summary.annualHonorMention}` : '',
                        ].filter(Boolean).join('   |   '),
                      14,
                      { color: '1E293B' }
                    ),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    spacer(),
    buildSignatureBoxesDocxTable(detail, school, halfWidthDxa),
    ...(detail.status === 'VALIDATED' && detail.verificationCode && annualQrPng
      ? [
          spacer(),
          buildAuthenticityDocxTable(
            annualQrPng,
            detail,
            halfWidthDxa,
            'BILAN ANNUEL OFFICIEL · VÉRIFIABLE HORS LIGNE'
          ),
        ]
      : []),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 60 },
      children: [compactText('Le Chef d’établissement', 13, { bold: true })],
    }),
  ];
}

export async function buildReportCardDocxBuffer(
  detail: ReportCardDetail,
  school: SchoolHeaderInfo
): Promise<Buffer> {
  // A4 Landscape (297 x 210 mm) minus 8mm left/right margins = 281mm usable
  const usableWidthDxa = convertMillimetersToTwip(281);
  const gapDxa = convertMillimetersToTwip(7);
  const halfCellDxa = Math.floor((usableWidthDxa - gapDxa) / 2);
  const innerHalfDxa = halfCellDxa - 120;

  const isFinal = Boolean(detail.isFinalTerm && detail.annualSummary);
  let mainQrPng: Buffer | null = null;
  let annualQrPng: Buffer | null = null;
  if (detail.status === 'VALIDATED' && detail.verificationCode && detail.verificationQrText) {
    mainQrPng = await renderQrCodePngBuffer(detail.verificationQrText, 220);
    annualQrPng =
      isFinal && detail.verificationAnnualQrText
        ? await renderQrCodePngBuffer(detail.verificationAnnualQrText, 220)
        : mainQrPng;
  }

  const leftChildren = buildHalfReportCardContent(
    detail,
    school,
    innerHalfDxa,
    !isFinal,
    mainQrPng
  );
  const rightChildren = isFinal
    ? buildAnnualSummaryHalfContent(detail, school, innerHalfDxa, annualQrPng)
    : [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 4200 },
          children: [
            compactText('Moitié libre — découpe demi-A4 (148,5 × 210 mm)', 15, {
              italics: true,
              color: '94A3B8',
            }),
          ],
        }),
      ];

  const layoutTable = new Table({
    width: { size: usableWidthDxa, type: WidthType.DXA },
    columnWidths: [halfCellDxa, gapDxa, usableWidthDxa - halfCellDxa - gapDxa],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: CUT_BORDER },
            margins: { top: 0, bottom: 0, left: 0, right: 120 },
            verticalAlign: VerticalAlign.TOP,
            children: leftChildren,
          }),
          new TableCell({
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            children: [new Paragraph({ children: [] })],
          }),
          new TableCell({
            borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
            margins: { top: 0, bottom: 0, left: 120, right: 0 },
            verticalAlign: VerticalAlign.TOP,
            children: rightChildren,
          }),
        ],
      }),
    ],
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
              orientation: PageOrientation.LANDSCAPE,
            },
            margin: {
              top: convertMillimetersToTwip(7),
              right: convertMillimetersToTwip(8),
              bottom: convertMillimetersToTwip(7),
              left: convertMillimetersToTwip(8),
            },
          },
        },
        children: [layoutTable],
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
