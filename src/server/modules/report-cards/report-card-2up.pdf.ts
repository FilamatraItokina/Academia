import PDFDocument from 'pdfkit';
import type { ReportCardDetail } from './report-card.types.ts';

export interface TwoUpCardPayload extends ReportCardDetail {
  levelRank?: number | null;
  levelTotalStudents?: number;
  promotionDecision?: string;
}

export interface TwoUpHeaderInfo {
  schoolName: string;
  schoolSlogan?: string;
  headerSubtitle?: string;
  address?: string;
  phone?: string;
  email?: string;
}

const DECISION_LABELS: Record<string, string> = {
  ADMIS: 'Admis(e) en classe supérieure',
  REDOUBLE: 'Redouble la classe',
  ORIENTE: 'Orienté(e)',
  EXCLU: 'Exclu(e)',
  A_DELIBERER: 'En attente de délibération',
};

const A4_PORTRAIT_WIDTH = 595.28;
const A4_PORTRAIT_HEIGHT = 841.89;
const CARD_MARGIN_X = 24;
const CARD_WIDTH = A4_PORTRAIT_WIDTH - CARD_MARGIN_X * 2;
const INNER_PAD = 10;
const TABLE_COL_W = [195, 42, 54, 54, 180];
const TABLE_HEADERS = ['Matière', 'Coeff', 'Moy./20', 'Classe', 'Appréciation'];

function formatSlogan(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim().replace(/^[«"\s]+|[»"\s]+$/g, '');
  return clean ? `« ${clean} »` : '';
}

function drawSharedSheetHeader(
  doc: PDFKit.PDFDocument,
  header: TwoUpHeaderInfo,
  sloganRaw?: string | null
): void {
  const y = 10;
  const height = 40;
  const sloganText = formatSlogan(sloganRaw || header.schoolSlogan);
  const contactLine = [header.headerSubtitle, header.address, header.phone, header.email]
    .map((value) => (value ?? '').trim())
    .filter(Boolean)
    .join(' · ');

  doc
    .rect(CARD_MARGIN_X, y, CARD_WIDTH, height)
    .fillColor('#F8FAFC')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.6)
    .stroke();

  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(9.2)
    .text((header.schoolName || 'Académia').toUpperCase(), CARD_MARGIN_X + 12, y + 4, {
      width: CARD_WIDTH - 24,
      align: 'center',
      ellipsis: true,
      lineBreak: false,
    });

  if (sloganText) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(6.2)
      .fillColor('#334155')
      .text(sloganText, CARD_MARGIN_X + 12, y + 16, {
        width: CARD_WIDTH - 24,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
  }

  if (contactLine) {
    doc
      .font('Helvetica')
      .fontSize(5.2)
      .fillColor('#64748B')
      .text(contactLine, CARD_MARGIN_X + 12, y + 29, {
        width: CARD_WIDTH - 24,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
  }
}
function drawCardHeader(
  doc: PDFKit.PDFDocument,
  card: TwoUpCardPayload,
  header: TwoUpHeaderInfo,
  topY: number,
  options: { continuation?: boolean; pageLabel?: string; compact?: boolean } = {}
): number {
  const hasQr = Boolean(
    !options.continuation &&
      card.verificationQrDataUrl &&
      card.verificationQrDataUrl.startsWith('data:image/png;base64,')
  );
  const sloganText = formatSlogan(card.academicYearSlogan || header.schoolSlogan);
  const contactLine = [header.headerSubtitle, header.address, header.phone, header.email]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(' · ');
  if (options.compact) {
    const compactHeight = 29;
    doc
      .rect(CARD_MARGIN_X, topY, CARD_WIDTH, compactHeight)
      .fillColor('#F8FAFC')
      .fill()
      .strokeColor('#CBD5E1')
      .lineWidth(0.5)
      .stroke();

    const titlePrefix = card.isFinalTerm ? 'BULLETIN FINAL' : 'BULLETIN SCOLAIRE';
    const titleWidth = CARD_WIDTH - (hasQr ? 60 : 20);
    doc
      .font('Helvetica-Bold')
      .fontSize(7.2)
      .fillColor('#1E293B')
      .text(`${titlePrefix} — ${card.termName.toUpperCase()} (${card.academicYearName})`, CARD_MARGIN_X + 10, topY + 10, {
        width: titleWidth,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });

    if (hasQr && card.verificationQrDataUrl) {
      try {
        const b64 = card.verificationQrDataUrl.replace(/^data:image\/png;base64,/, '');
        const qrBuf = Buffer.from(b64, 'base64');
        doc.image(qrBuf, CARD_MARGIN_X + CARD_WIDTH - 27, topY + 2.5, {
          width: 24,
          height: 24,
        });
      } catch {
        // Skip invalid image gracefully.
      }
    }
    return compactHeight;
  }

  const headerH = sloganText ? 56 : 46;

  // Clean neutral editorial header (no blue background fill)
  doc.rect(CARD_MARGIN_X, topY, CARD_WIDTH, headerH).fill('#F8FAFC');
  doc
    .lineWidth(0.6)
    .strokeColor('#CBD5E1')
    .moveTo(CARD_MARGIN_X, topY + headerH)
    .lineTo(CARD_MARGIN_X + CARD_WIDTH, topY + headerH)
    .stroke();

  // Symmetric horizontal area keeps school name & slogan truly centered even when QR is embedded on the right
  const qrReserve = hasQr ? 48 : 0;
  const textX = CARD_MARGIN_X + INNER_PAD + (hasQr ? 48 : 0);
  const textW = CARD_WIDTH - INNER_PAD * 2 - (hasQr ? 96 : 0);

  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .text((header.schoolName || 'Académia').toUpperCase(), textX, topY + 6, {
      width: textW,
      align: 'center',
      ellipsis: true,
      lineBreak: false,
    });

  let cursorY = topY + 20;
  if (sloganText) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(7.1)
      .fillColor('#334155')
      .text(sloganText, textX, cursorY, {
        width: textW,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
    cursorY += 11;
  }

  const titlePrefix = options.continuation
    ? `SUITE DU BULLETIN (${options.pageLabel ?? 'suite'})`
    : card.isFinalTerm
      ? 'BULLETIN FINAL'
      : 'BULLETIN SCOLAIRE';

  doc
    .font('Helvetica-Bold')
    .fontSize(7.9)
    .fillColor('#1E293B')
    .text(`${titlePrefix} — ${card.termName.toUpperCase()} (${card.academicYearName})`, textX, cursorY, {
      width: textW,
      align: 'center',
      ellipsis: true,
      lineBreak: false,
    });

  if (contactLine) {
    doc
      .font('Helvetica')
      .fontSize(5.9)
      .fillColor('#64748B')
      .text(contactLine, textX, cursorY + 11, {
        width: textW,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
  }

  // Embed existing QR code image AS-IS (NEVER altering its content/format/generation!)
  if (hasQr && card.verificationQrDataUrl && qrReserve > 0) {
    try {
      const b64 = card.verificationQrDataUrl.replace(/^data:image\/png;base64,/, '');
      const qrBuf = Buffer.from(b64, 'base64');
      doc.image(qrBuf, CARD_MARGIN_X + CARD_WIDTH - 46, topY + Math.max(4, (headerH - 40) / 2), {
        width: 40,
        height: 40,
      });
    } catch {
      // Skip invalid image gracefully
    }
  }

  return headerH;
}

function drawSubjectTableHeader(doc: PDFKit.PDFDocument, y: number): number {
  const rowHeaderH = 15;
  doc
    .rect(CARD_MARGIN_X + 6, y, CARD_WIDTH - 12, rowHeaderH)
    .fillColor('#F1F5F9')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.5)
    .stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(6.6);
  let cx = CARD_MARGIN_X + 10;
  TABLE_HEADERS.forEach((h, idx) => {
    doc.text(h, cx, y + 4.3, {
      width: TABLE_COL_W[idx] - 4,
      align: idx === 1 ? 'center' : idx === 2 || idx === 3 ? 'right' : 'left',
      lineBreak: false,
    });
    cx += TABLE_COL_W[idx];
  });
  return y + rowHeaderH;
}

function drawSubjectRows(
  doc: PDFKit.PDFDocument,
  rows: TwoUpCardPayload['subjects'],
  startY: number,
  rowH: number,
  fontSize: number
): number {
  let y = startY;
  rows.forEach((line, i) => {
    if (i % 2 === 1) {
      doc.rect(CARD_MARGIN_X + 6, y, CARD_WIDTH - 12, rowH).fill('#F8FAFC');
    }
    doc
      .rect(CARD_MARGIN_X + 6, y, CARD_WIDTH - 12, rowH)
      .strokeColor('#E2E8F0')
      .lineWidth(0.35)
      .stroke();

    const textY = y + Math.max(1.5, (rowH - fontSize) / 2 - 0.4);
    let cx = CARD_MARGIN_X + 10;
    const vals = [
      line.subjectName,
      String(line.coefficient),
      line.subjectAverage !== null ? line.subjectAverage.toFixed(2) : '—',
      line.classSubjectAverage !== null ? line.classSubjectAverage.toFixed(2) : '—',
      line.teacherRemark || '—',
    ];
    vals.forEach((v, idx) => {
      doc
        .font(idx === 0 || idx === 2 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .fillColor(
          idx === 2 && line.subjectAverage !== null && line.subjectAverage < 10
            ? '#B91C1C'
            : idx === 3
              ? '#475569'
              : '#0F172A'
        )
        .text(v, cx, textY, {
          width: TABLE_COL_W[idx] - 6,
          align: idx === 1 ? 'center' : idx === 2 || idx === 3 ? 'right' : 'left',
          ellipsis: true,
          lineBreak: false,
        });
      cx += TABLE_COL_W[idx];
    });
    y += rowH;
  });
  return y;
}

function drawCardFooter(
  doc: PDFKit.PDFDocument,
  card: TwoUpCardPayload,
  topY: number,
  slotHeight: number
) {
  const footerY = topY + slotHeight - 52;
  doc
    .lineWidth(0.5)
    .strokeColor('#CBD5E1')
    .moveTo(CARD_MARGIN_X + 6, footerY)
    .lineTo(CARD_MARGIN_X + CARD_WIDTH - 6, footerY)
    .stroke();

  const classRankLabel = card.rank ? `${card.rank}e / ${card.totalStudents}` : '—';
  const levelRankLabel =
    card.levelRank && card.levelTotalStudents
      ? `${card.levelRank}e / ${card.levelTotalStudents}`
      : card.levelRank
        ? `${card.levelRank}e`
        : '—';

  doc.font('Helvetica-Bold').fontSize(7.4).fillColor('#0F172A');
  doc.text(
    `Moyenne générale : ${card.generalAverage !== null ? `${card.generalAverage.toFixed(2)} / 20` : '—'}   |   Moy. classe : ${card.classAverage !== null ? card.classAverage.toFixed(2) : '—'}   |   Rang classe : ${classRankLabel}   |   Rang niveau : ${levelRankLabel}`,
    CARD_MARGIN_X + 12,
    footerY + 5,
    { width: CARD_WIDTH - 24, ellipsis: true, lineBreak: false }
  );
  doc.font('Helvetica').fontSize(6.9).fillColor('#334155');
  doc.text(
    `Absences : ${card.absencesCount}   |   Retards : ${card.latesCount}   |   Mention : ${card.honorMention || '—'}   |   Décision : ${DECISION_LABELS[card.promotionDecision || 'A_DELIBERER'] ?? 'À délibérer'}`,
    CARD_MARGIN_X + 12,
    footerY + 17,
    { width: CARD_WIDTH - 24, ellipsis: true, lineBreak: false }
  );
  if (card.councilRemark) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(6.5)
      .fillColor('#475569')
      .text(`Conseil : ${card.councilRemark}`, CARD_MARGIN_X + 12, footerY + 29, {
        width: CARD_WIDTH - 135,
        ellipsis: true,
        lineBreak: false,
      });
  }
  doc
    .font('Helvetica')
    .fontSize(6.3)
    .fillColor('#64748B')
    .text('Signature Direction', CARD_MARGIN_X + CARD_WIDTH - 115, footerY + 39, {
      width: 100,
      align: 'right',
      lineBreak: false,
    });
}

function drawSingleCardInSlot(
  doc: PDFKit.PDFDocument,
  card: TwoUpCardPayload,
  header: TwoUpHeaderInfo,
  topY: number,
  slotHeight: number
): TwoUpCardPayload['subjects'] {
  // Crisp neutral outer frame
  doc
    .lineWidth(0.75)
    .strokeColor('#64748B')
    .rect(CARD_MARGIN_X, topY, CARD_WIDTH, slotHeight)
    .stroke();

  const headerH = drawCardHeader(doc, card, header, topY, { compact: true });

  // Student identity bar
  let y = topY + headerH + 4;
  doc
    .rect(CARD_MARGIN_X + 6, y, CARD_WIDTH - 12, 23)
    .fillColor('#FFFFFF')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.5)
    .stroke();
  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(8.1)
    .text(`${card.studentLastName.toUpperCase()} ${card.studentFirstName}`, CARD_MARGIN_X + 12, y + 3.5, {
      width: CARD_WIDTH - 24,
      ellipsis: true,
      lineBreak: false,
    });
  doc
    .font('Helvetica')
    .fontSize(6.9)
    .fillColor('#334155')
    .text(
      `Matricule : ${card.studentMatricule}   |   Classe : ${card.className}   |   Né(e) le : ${card.studentDateOfBirth || '—'}`,
      CARD_MARGIN_X + 12,
      y + 13,
      { width: CARD_WIDTH - 24, ellipsis: true, lineBreak: false }
    );

  // Subject table — dynamic scaling, zero silent truncation
  y = drawSubjectTableHeader(doc, y + 27);
  const footerTopY = topY + slotHeight - 54;
  const availableTableH = Math.max(24, footerTopY - y - 4);
  const minRowH = 9.8;
  // Keep the primary half-sheet readable; any subject beyond 20 continues on a full A4 page.
  const maxFitRows = Math.min(20, Math.max(1, Math.floor(availableTableH / minRowH)));
  const subjectsToDraw = card.subjects.slice(0, maxFitRows);
  const overflowSubjects = card.subjects.slice(maxFitRows);

  const count = Math.max(1, subjectsToDraw.length);
  const rowH = Math.max(minRowH, Math.min(14.5, availableTableH / count));
  const fontSize = rowH < 11 ? 5.6 : rowH < 12.8 ? 6.1 : 6.6;

  drawSubjectRows(doc, subjectsToDraw, y, rowH, fontSize);
  drawCardFooter(doc, card, topY, slotHeight);

  return overflowSubjects;
}

function drawOverflowContinuationPage(
  doc: PDFKit.PDFDocument,
  card: TwoUpCardPayload,
  header: TwoUpHeaderInfo,
  remainingSubjects: TwoUpCardPayload['subjects']
) {
  let cursor = 0;
  let pagePart = 2;
  while (cursor < remainingSubjects.length) {
    doc.addPage({ size: 'A4', margin: 0 });
    const topY = 24;
    const frameH = A4_PORTRAIT_HEIGHT - 48;
    doc
      .lineWidth(0.75)
      .strokeColor('#64748B')
      .rect(CARD_MARGIN_X, topY, CARD_WIDTH, frameH)
      .stroke();

    const headerH = drawCardHeader(doc, card, header, topY, {
      continuation: true,
      pageLabel: `page ${pagePart}`,
    });

    let y = topY + headerH + 6;
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(
        `${card.studentLastName.toUpperCase()} ${card.studentFirstName} · Matricule : ${card.studentMatricule} · Classe : ${card.className}`,
        CARD_MARGIN_X + 12,
        y,
        { width: CARD_WIDTH - 24, ellipsis: true, lineBreak: false }
      );
    y = drawSubjectTableHeader(doc, y + 14);

    const footerTopY = topY + frameH - 54;
    const availableH = Math.max(40, footerTopY - y - 6);
    const rowH = 14.5;
    const maxRows = Math.max(1, Math.floor(availableH / rowH));
    const slice = remainingSubjects.slice(cursor, cursor + maxRows);

    drawSubjectRows(doc, slice, y, rowH, 6.8);
    drawCardFooter(doc, card, topY, frameH);

    cursor += slice.length;
    pagePart += 1;
  }
}

/**
 * Generates an A4 portrait PDF containing 2 report cards per sheet (top and bottom halves
 * with dashed cut guide). Supports many subjects cleanly via overflow continuation pages
 * and preserves existing QR code PNG images strictly as-is.
 */
export async function renderClassReportCardsTwoUpPdf(
  cards: TwoUpCardPayload[],
  header: TwoUpHeaderInfo
): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  // A single school masthead is shared by both report cards on each A4 sheet.
  // Individual card headers retain the period label and each student's own QR code.
  const slotHeight = 372;
  const topSlotY = 56;
  const bottomSlotY = 442;
  const cutLineY = 436;

  for (let i = 0; i < cards.length; i += 2) {
    doc.addPage({ size: 'A4', margin: 0 });
    drawSharedSheetHeader(doc, header, cards[i]?.academicYearSlogan || cards[i + 1]?.academicYearSlogan);
    const overflowTop = drawSingleCardInSlot(doc, cards[i], header, topSlotY, slotHeight);

    // Clean dashed cut line separating top and bottom report cards.
    doc
      .save()
      .dash(4, { space: 4 })
      .lineWidth(0.5)
      .strokeColor('#94A3B8')
      .moveTo(18, cutLineY)
      .lineTo(A4_PORTRAIT_WIDTH - 18, cutLineY)
      .stroke()
      .restore();

    let overflowBottom: TwoUpCardPayload['subjects'] = [];
    if (cards[i + 1]) {
      overflowBottom = drawSingleCardInSlot(doc, cards[i + 1], header, bottomSlotY, slotHeight);
    }

    if (overflowTop.length > 0) {
      drawOverflowContinuationPage(doc, cards[i], header, overflowTop);
    }
    if (cards[i + 1] && overflowBottom.length > 0) {
      drawOverflowContinuationPage(doc, cards[i + 1], header, overflowBottom);
    }
  }

  if (cards.length === 0) {
    doc.addPage({ size: 'A4', margin: 40 });
    doc
      .fontSize(12)
      .fillColor('#334155')
      .text('Aucun bulletin disponible pour cette classe et cette période.', { align: 'center' });
  }

  doc.end();
  return done;
}
