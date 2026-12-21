import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageNumber,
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
import PDFDocument from 'pdfkit';
import type {
  ArchiveDocumentTable,
  ArchiveModulePayload,
  ArchiveSchoolHeader,
} from './archive.types.ts';

function decodeRasterIcon(dataUrl?: string | null): { type: 'png' | 'jpg'; data: Buffer } | null {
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

function pdfToBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function drawPdfBrandHeader(
  doc: PDFKit.PDFDocument,
  school: ArchiveSchoolHeader,
  title: string,
  subtitle: string,
  margin: number,
  contentWidth: number,
): number {
  let textX = margin;
  const topY = margin;
  const icon = decodeRasterIcon(school.appIconUrl);
  if (icon) {
    try {
      doc.image(icon.data, margin, topY, { fit: [32, 32] });
      textX = margin + 40;
    } catch {
      textX = margin;
    }
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor('#0F172A')
    .text(school.schoolName || 'Académia', textX, topY, { width: contentWidth * 0.62 });

  const contact = [school.address, school.phone, school.email].filter(Boolean).join(' · ');
  if (contact) {
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#475569')
      .text(contact, textX, doc.y + 1, { width: contentWidth * 0.62 });
  }

  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#475569')
    .text(`Généré le ${school.generatedAtLabel}`, margin + contentWidth * 0.64, topY, {
      width: contentWidth * 0.36,
      align: 'right',
    })
    .text(`Par : ${school.generatedBy}`, margin + contentWidth * 0.64, topY + 11, {
      width: contentWidth * 0.36,
      align: 'right',
    });

  const lineY = Math.max(doc.y, topY + 32) + 6;
  doc
    .moveTo(margin, lineY)
    .lineTo(margin + contentWidth, lineY)
    .strokeColor('#1E4ED8')
    .lineWidth(1.2)
    .stroke();

  let y = lineY + 10;
  doc
    .font('Helvetica-Bold')
    .fontSize(14)
    .fillColor('#0F172A')
    .text(title, margin, y, { width: contentWidth });
  y = doc.y + 2;
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#475569')
    .text(subtitle, margin, y, { width: contentWidth });
  return doc.y + 10;
}

function drawPdfTable(
  doc: PDFKit.PDFDocument,
  table: ArchiveDocumentTable,
  margin: number,
  contentWidth: number,
  pageHeight: number,
  startY: number,
  school: ArchiveSchoolHeader,
): number {
  let y = startY;
  const bottomLimit = pageHeight - margin - 24;

  if (y + 38 > bottomLimit) {
    doc.addPage();
    y = margin;
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(10)
    .fillColor('#1E293B')
    .text(table.title, margin, y, { width: contentWidth });
  y = doc.y + 5;

  if (table.rows.length === 0) {
    doc
      .rect(margin, y, contentWidth, 24)
      .fillColor('#F8FAFC')
      .fill()
      .strokeColor('#CBD5E1')
      .lineWidth(0.5)
      .stroke();
    doc
      .font('Helvetica-Oblique')
      .fontSize(8)
      .fillColor('#64748B')
      .text(table.emptyMessage ?? 'Aucune donnée enregistrée pour ce périmètre.', margin + 8, y + 7, {
        width: contentWidth - 16,
      });
    return y + 34;
  }

  const totalRatio = table.columns.reduce((sum, c) => sum + c.widthRatio, 0) || 1;
  const colWidths = table.columns.map((c) => (c.widthRatio / totalRatio) * contentWidth);
  const colXs: number[] = [];
  let cursorX = margin;
  for (const w of colWidths) {
    colXs.push(cursorX);
    cursorX += w;
  }

  const drawHeaderRow = (headerY: number): number => {
    const h = 19;
    doc.rect(margin, headerY, contentWidth, h).fillColor('#11151D').fill();
    for (let i = 0; i < table.columns.length; i++) {
      const col = table.columns[i];
      doc
        .font('Helvetica-Bold')
        .fontSize(7.2)
        .fillColor('#FFFFFF')
        .text(col.label, colXs[i] + 4, headerY + 5.5, {
          width: Math.max(10, colWidths[i] - 8),
          align: col.align ?? 'left',
          lineBreak: false,
          ellipsis: true,
        });
    }
    return headerY + h;
  };

  y = drawHeaderRow(y);

  for (let r = 0; r < table.rows.length; r++) {
    const row = table.rows[r];
    doc.font('Helvetica').fontSize(7.3);
    let rowHeight = 16;
    for (let i = 0; i < table.columns.length; i++) {
      const cellText = row[i] ?? '—';
      const measured = doc.heightOfString(cellText, {
        width: Math.max(10, colWidths[i] - 8),
      });
      if (measured + 8 > rowHeight) rowHeight = Math.min(46, measured + 8);
    }

    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor('#64748B')
        .text(`${school.schoolName} — ${table.title} (suite)`, margin, margin - 14, {
          width: contentWidth,
        });
      y = drawHeaderRow(margin);
    }

    if (r % 2 === 1) {
      doc.rect(margin, y, contentWidth, rowHeight).fillColor('#F8FAFC').fill();
    }
    doc
      .moveTo(margin, y + rowHeight)
      .lineTo(margin + contentWidth, y + rowHeight)
      .strokeColor('#E2E8F0')
      .lineWidth(0.4)
      .stroke();

    for (let i = 0; i < table.columns.length; i++) {
      const col = table.columns[i];
      doc
        .font('Helvetica')
        .fontSize(7.3)
        .fillColor('#0F172A')
        .text(row[i] ?? '—', colXs[i] + 4, y + 4.5, {
          width: Math.max(10, colWidths[i] - 8),
          height: rowHeight - 6,
          align: col.align ?? 'left',
          ellipsis: true,
        });
    }
    y += rowHeight;
  }

  return y + 14;
}

export async function renderArchivePdf(
  payloads: ArchiveModulePayload[],
  school: ArchiveSchoolHeader,
  options?: { title?: string; includeCover?: boolean },
): Promise<Buffer> {
  const isConsolidated = Boolean(options?.includeCover && payloads.length > 1);
  const useLandscape =
    isConsolidated || payloads.some((p) => p.landscape);

  const pageWidth = useLandscape ? 841.89 : 595.28;
  const pageHeight = useLandscape ? 595.28 : 841.89;
  const margin = 34;
  const contentWidth = pageWidth - margin * 2;

  const doc = new PDFDocument({
    size: 'A4',
    layout: useLandscape ? 'landscape' : 'portrait',
    margin,
    bufferPages: true,
    info: {
      Title: options?.title ?? payloads[0]?.title ?? 'Archive Académia',
      Author: school.schoolName || 'Académia',
      Creator: 'Académia',
    },
  });

  if (isConsolidated) {
    let y = drawPdfBrandHeader(
      doc,
      school,
      options?.title ?? 'Archive complète de l’établissement',
      school.scopeLabel,
      margin,
      contentWidth,
    );

    const totalRecords = payloads.reduce((acc, p) => acc + p.recordCount, 0);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#334155')
      .text(
        `Ce dossier regroupe ${payloads.length} module(s) archivés pour un total de ${totalRecords} enregistrement(s).`,
        margin,
        y,
        { width: contentWidth },
      );
    y = doc.y + 12;

    const summaryTable: ArchiveDocumentTable = {
      title: 'Sommaire de l’archive',
      columns: [
        { label: '#', widthRatio: 0.06, align: 'center' },
        { label: 'Module', widthRatio: 0.36 },
        { label: 'Périmètre', widthRatio: 0.36 },
        { label: 'Enregistrements', widthRatio: 0.22, align: 'right' },
      ],
      rows: payloads.map((p, i) => [String(i + 1), p.title, p.subtitle, String(p.recordCount)]),
    };
    drawPdfTable(doc, summaryTable, margin, contentWidth, pageHeight, y, school);
  }

  for (let idx = 0; idx < payloads.length; idx++) {
    const payload = payloads[idx];
    if (isConsolidated || idx > 0) {
      doc.addPage();
    }
    let y = drawPdfBrandHeader(
      doc,
      school,
      payload.title,
      payload.subtitle,
      margin,
      contentWidth,
    );

    if (payload.metrics.length > 0) {
      const boxGap = 8;
      const boxWidth =
        (contentWidth - boxGap * (payload.metrics.length - 1)) / payload.metrics.length;
      for (let i = 0; i < payload.metrics.length; i++) {
        const m = payload.metrics[i];
        const bx = margin + i * (boxWidth + boxGap);
        doc
          .rect(bx, y, boxWidth, 34)
          .fillColor('#F8FAFC')
          .fill()
          .strokeColor('#E2E8F0')
          .lineWidth(0.6)
          .stroke();
        doc
          .font('Helvetica')
          .fontSize(6.8)
          .fillColor('#64748B')
          .text(m.label.toUpperCase(), bx + 8, y + 6, {
            width: Math.max(20, boxWidth - 16),
            lineBreak: false,
            ellipsis: true,
          });
        doc
          .font('Helvetica-Bold')
          .fontSize(12)
          .fillColor('#0F172A')
          .text(m.value, bx + 8, y + 16, {
            width: Math.max(20, boxWidth - 16),
            lineBreak: false,
          });
      }
      y += 44;
    }

    for (const table of payload.tables) {
      y = drawPdfTable(doc, table, margin, contentWidth, pageHeight, y, school);
    }
  }

  // Footer with page numbers across all buffered pages
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const footerY = pageHeight - margin + 6;
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#64748B')
      .text(`${school.schoolName} · ${school.scopeLabel}`, margin, footerY, {
        width: contentWidth * 0.7,
        lineBreak: false,
      })
      .text(`Page ${i + 1} / ${range.count}`, margin + contentWidth * 0.7, footerY, {
        width: contentWidth * 0.3,
        align: 'right',
        lineBreak: false,
      });
  }

  return pdfToBuffer(doc);
}

const THIN_BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
const ROW_BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' };

function buildDocxTable(table: ArchiveDocumentTable): Table | Paragraph {
  if (table.rows.length === 0) {
    return new Paragraph({
      children: [
        new TextRun({
          text: table.emptyMessage ?? 'Aucune donnée enregistrée pour ce périmètre.',
          italics: true,
          color: '64748B',
          size: 18,
          font: 'Calibri',
        }),
      ],
      spacing: { after: 180 },
    });
  }

  const totalRatio = table.columns.reduce((sum, c) => sum + c.widthRatio, 0) || 1;
  const headerRow = new TableRow({
    tableHeader: true,
    children: table.columns.map(
      (col) =>
        new TableCell({
          width: {
            size: Math.round((col.widthRatio / totalRatio) * 10000),
            type: WidthType.DXA,
          },
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: '11151D' },
          verticalAlign: VerticalAlign.CENTER,
          borders: { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER },
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment:
                col.align === 'right'
                  ? AlignmentType.RIGHT
                  : col.align === 'center'
                    ? AlignmentType.CENTER
                    : AlignmentType.LEFT,
              children: [
                new TextRun({
                  text: col.label,
                  bold: true,
                  color: 'FFFFFF',
                  size: 16,
                  font: 'Calibri',
                }),
              ],
            }),
          ],
        }),
    ),
  });

  const dataRows = table.rows.map(
    (row, idx) =>
      new TableRow({
        children: table.columns.map(
          (col, cIdx) =>
            new TableCell({
              width: {
                size: Math.round((col.widthRatio / totalRatio) * 10000),
                type: WidthType.DXA,
              },
              shading:
                idx % 2 === 1
                  ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' }
                  : undefined,
              verticalAlign: VerticalAlign.CENTER,
              borders: { top: ROW_BORDER, bottom: ROW_BORDER, left: ROW_BORDER, right: ROW_BORDER },
              margins: { top: 60, bottom: 60, left: 100, right: 100 },
              children: [
                new Paragraph({
                  alignment:
                    col.align === 'right'
                      ? AlignmentType.RIGHT
                      : col.align === 'center'
                        ? AlignmentType.CENTER
                        : AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: row[cIdx] ?? '—',
                      color: '0F172A',
                      size: 15,
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            }),
        ),
      }),
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...dataRows],
  });
}

export async function renderArchiveDocx(
  payloads: ArchiveModulePayload[],
  school: ArchiveSchoolHeader,
  options?: { title?: string; includeCover?: boolean },
): Promise<Buffer> {
  const isConsolidated = Boolean(options?.includeCover && payloads.length > 1);
  const useLandscape = isConsolidated || payloads.some((p) => p.landscape);
  const icon = decodeRasterIcon(school.appIconUrl);

  const children: Array<Paragraph | Table> = [];

  if (icon) {
    try {
      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              type: icon.type,
              data: icon.data,
              transformation: { width: 42, height: 42 },
            }),
          ],
          spacing: { after: 80 },
        }),
      );
    } catch {
      // Ignore invalid icon
    }
  }

  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: school.schoolName || 'Académia',
          bold: true,
          size: 28,
          color: '0F172A',
          font: 'Calibri',
        }),
      ],
      spacing: { after: 40 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: [school.address, school.phone, school.email].filter(Boolean).join(' · ') || school.scopeLabel,
          size: 18,
          color: '475569',
          font: 'Calibri',
        }),
      ],
      spacing: { after: 60 },
    }),
    new Paragraph({
      border: { bottom: { color: '1E4ED8', size: 12, style: BorderStyle.SINGLE, space: 4 } },
      children: [
        new TextRun({
          text: `Généré le ${school.generatedAtLabel} par ${school.generatedBy}`,
          size: 16,
          color: '64748B',
          font: 'Calibri',
        }),
      ],
      spacing: { after: 220 },
    }),
  );

  if (isConsolidated) {
    const totalRecords = payloads.reduce((acc, p) => acc + p.recordCount, 0);
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: options?.title ?? 'Archive complète de l’établissement',
            bold: true,
            size: 34,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
        spacing: { after: 80 },
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: `${school.scopeLabel} · ${payloads.length} module(s) · ${totalRecords} enregistrement(s)`,
            size: 20,
            color: '475569',
            font: 'Calibri',
          }),
        ],
        spacing: { after: 180 },
      }),
      buildDocxTable({
        title: 'Sommaire',
        columns: [
          { label: '#', widthRatio: 0.08, align: 'center' },
          { label: 'Module', widthRatio: 0.37 },
          { label: 'Périmètre', widthRatio: 0.35 },
          { label: 'Enregistrements', widthRatio: 0.2, align: 'right' },
        ],
        rows: payloads.map((p, i) => [String(i + 1), p.title, p.subtitle, String(p.recordCount)]),
      }),
      new Paragraph({ pageBreakBefore: true, children: [] }),
    );
  }

  for (let i = 0; i < payloads.length; i++) {
    const payload = payloads[i];
    if (i > 0) {
      children.push(new Paragraph({ pageBreakBefore: true, children: [] }));
    }
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: payload.title,
            bold: true,
            size: 28,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
        spacing: { after: 40 },
      }),
      new Paragraph({
        children: [
          new TextRun({
            text: payload.subtitle,
            size: 18,
            color: '475569',
            font: 'Calibri',
          }),
        ],
        spacing: { after: 140 },
      }),
    );

    if (payload.metrics.length > 0) {
      children.push(
        new Paragraph({
          children: payload.metrics.flatMap((m, idx) => [
            ...(idx > 0
              ? [new TextRun({ text: '   ·   ', color: '94A3B8', size: 18, font: 'Calibri' })]
              : []),
            new TextRun({ text: `${m.label} : `, color: '475569', size: 18, font: 'Calibri' }),
            new TextRun({
              text: m.value,
              bold: true,
              color: '0F172A',
              size: 18,
              font: 'Calibri',
            }),
          ]),
          spacing: { after: 160 },
        }),
      );
    }

    for (const table of payload.tables) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: table.title,
              bold: true,
              size: 20,
              color: '1E293B',
              font: 'Calibri',
            }),
          ],
          spacing: { before: 120, after: 80 },
        }),
        buildDocxTable(table),
        new Paragraph({ text: '', spacing: { after: 120 } }),
      );
    }
  }

  const doc = new Document({
    creator: 'Académia',
    title: options?.title ?? payloads[0]?.title ?? 'Archive Académia',
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation: useLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: { top: 720, bottom: 720, left: 680, right: 680 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${school.schoolName} — Archive`,
                    size: 14,
                    color: '94A3B8',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: 'Page ', size: 14, color: '64748B', font: 'Calibri' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 14, color: '64748B', font: 'Calibri' }),
                  new TextRun({ text: ' / ', size: 14, color: '64748B', font: 'Calibri' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 14, color: '64748B', font: 'Calibri' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
