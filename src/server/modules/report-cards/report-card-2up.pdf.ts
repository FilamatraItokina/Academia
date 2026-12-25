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

function drawSingleCardInSlot(
  doc: PDFKit.PDFDocument,
  card: TwoUpCardPayload,
  header: TwoUpHeaderInfo,
  topY: number,
  slotHeight: number
) {
  const marginX = 24;
  const width = 595.28 - marginX * 2; // A4 width ~595.28 pt
  const innerPad = 10;

  // Outer crisp border
  doc.lineWidth(0.9).strokeColor('#1e3a8a').rect(marginX, topY, width, slotHeight).stroke();

  // Header band
  const headerH = card.isFinalTerm ? 54 : 46;
  doc.rect(marginX, topY, width, headerH).fill('#eef4ff');
  doc.fillColor('#0f172a');

  if (card.isFinalTerm) {
    // Centralized header for final-period report card (preserving existing QR image untouched)
    doc.font('Helvetica-Bold').fontSize(11).text(header.schoolName.toUpperCase(), marginX + innerPad, topY + 6, {
      width: width - innerPad * 2 - 52,
      align: 'center',
      lineBreak: false,
    });
    if (header.schoolSlogan) {
      doc.font('Helvetica-Oblique').fontSize(7.2).fillColor('#334155').text(`« ${header.schoolSlogan} »`, marginX + innerPad, topY + 20, {
        width: width - innerPad * 2 - 52,
        align: 'center',
        lineBreak: false,
      });
    }
    doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#1e4ed8').text(
      `BULLETIN FINAL — ${card.termName.toUpperCase()} (${card.academicYearName})`,
      marginX + innerPad,
      topY + 34,
      { width: width - innerPad * 2 - 52, align: 'center', lineBreak: false }
    );
  } else {
    doc.font('Helvetica-Bold').fontSize(10.5).text(header.schoolName.toUpperCase(), marginX + innerPad, topY + 7, {
      width: width * 0.62,
      lineBreak: false,
    });
    if (header.schoolSlogan) {
      doc.font('Helvetica-Oblique').fontSize(7).fillColor('#475569').text(header.schoolSlogan, marginX + innerPad, topY + 21, {
        width: width * 0.62,
        lineBreak: false,
      });
    }
    const contactLine = [header.address, header.phone].filter(Boolean).join(' · ');
    if (contactLine) {
      doc.font('Helvetica').fontSize(6.4).fillColor('#64748b').text(contactLine, marginX + innerPad, topY + 32, {
        width: width * 0.62,
        lineBreak: false,
      });
    }
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1e4ed8').text(
      card.termName.toUpperCase(),
      marginX + width - 175,
      topY + 10,
      { width: 120, align: 'right', lineBreak: false }
    );
    doc.font('Helvetica').fontSize(7).fillColor('#334155').text(
      card.academicYearName,
      marginX + width - 175,
      topY + 24,
      { width: 120, align: 'right', lineBreak: false }
    );
  }

  // Embed existing QR code image AS-IS (NEVER altering its content/format/generation!)
  if (card.verificationQrDataUrl && card.verificationQrDataUrl.startsWith('data:image/png;base64,')) {
    try {
      const b64 = card.verificationQrDataUrl.replace(/^data:image\/png;base64,/, '');
      const qrBuf = Buffer.from(b64, 'base64');
      doc.image(qrBuf, marginX + width - 48, topY + 4, { width: 40, height: 40 });
    } catch {
      // Skip invalid image gracefully
    }
  }

  // Student identity bar
  let y = topY + headerH + 4;
  doc.rect(marginX + 6, y, width - 12, 22).fill('#f8fafc').strokeColor('#e2e8f0').lineWidth(0.5).stroke();
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.2).text(
    `${card.studentLastName.toUpperCase()} ${card.studentFirstName}`,
    marginX + 12,
    y + 4,
    { width: 220, lineBreak: false }
  );
  doc.font('Helvetica').fontSize(7.2).fillColor('#334155').text(
    `Matricule : ${card.studentMatricule}   |   Classe : ${card.className}   |   Né(e) le : ${card.studentDateOfBirth || '—'}`,
    marginX + 12,
    y + 13,
    { width: width - 24, lineBreak: false }
  );

  // Subject table (compact to fit cleanly inside half A4)
  y += 26;
  const colW = [195, 42, 54, 54, 180];
  const headers = ['Matière', 'Coeff', 'Moy./20', 'Classe', 'Appréciation'];
  doc.rect(marginX + 6, y, width - 12, 14).fill('#1e4ed8');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(6.8);
  let cx = marginX + 10;
  headers.forEach((h, idx) => {
    doc.text(h, cx, y + 4, { width: colW[idx] - 4, lineBreak: false });
    cx += colW[idx];
  });
  y += 14;

  const maxLines = Math.min(card.subjects.length, 13);
  const rowH = Math.max(11.5, Math.min(14.5, (slotHeight - (y - topY) - 66) / Math.max(maxLines, 1)));
  doc.font('Helvetica').fontSize(6.6);
  for (let i = 0; i < maxLines; i += 1) {
    const line = card.subjects[i];
    if (i % 2 === 1) {
      doc.rect(marginX + 6, y, width - 12, rowH).fill('#f8fafc');
    }
    doc.fillColor('#0f172a');
    cx = marginX + 10;
    const vals = [
      line.subjectName,
      String(line.coefficient),
      line.subjectAverage !== null ? line.subjectAverage.toFixed(2) : '—',
      line.classSubjectAverage !== null ? line.classSubjectAverage.toFixed(2) : '—',
      (line.teacherRemark || '').slice(0, 48),
    ];
    vals.forEach((v, idx) => {
      doc.text(v, cx, y + (rowH - 7) / 2, { width: colW[idx] - 4, lineBreak: false });
      cx += colW[idx];
    });
    y += rowH;
  }

  // Footer summary band (dual rank + promotion decision + absences)
  const footerY = topY + slotHeight - 54;
  doc.lineWidth(0.5).strokeColor('#cbd5e1').moveTo(marginX + 6, footerY).lineTo(marginX + width - 6, footerY).stroke();

  const classRankLabel = card.rank ? `${card.rank}e / ${card.totalStudents}` : '—';
  const levelRankLabel =
    card.levelRank && card.levelTotalStudents
      ? `${card.levelRank}e / ${card.levelTotalStudents}`
      : card.levelRank
        ? `${card.levelRank}e`
        : '—';

  doc.font('Helvetica-Bold').fontSize(7.6).fillColor('#0f172a');
  doc.text(
    `Moyenne générale : ${card.generalAverage !== null ? `${card.generalAverage.toFixed(2)} / 20` : '—'}   |   Moy. classe : ${card.classAverage !== null ? card.classAverage.toFixed(2) : '—'}   |   Rang classe : ${classRankLabel}   |   Rang niveau : ${levelRankLabel}`,
    marginX + 12,
    footerY + 6,
    { width: width - 24, lineBreak: false }
  );
  doc.font('Helvetica').fontSize(7).fillColor('#334155');
  doc.text(
    `Absences : ${card.absencesCount}   |   Retards : ${card.latesCount}   |   Mention : ${card.honorMention || '—'}   |   Décision : ${DECISION_LABELS[card.promotionDecision || 'A_DELIBERER'] ?? 'À délibérer'}`,
    marginX + 12,
    footerY + 19,
    { width: width - 24, lineBreak: false }
  );
  if (card.councilRemark) {
    doc.font('Helvetica-Oblique').fontSize(6.6).fillColor('#475569').text(
      `Conseil : ${card.councilRemark.slice(0, 120)}`,
      marginX + 12,
      footerY + 31,
      { width: width - 24, lineBreak: false }
    );
  }
  doc.font('Helvetica').fontSize(6.4).fillColor('#64748b').text(
    'Signature Direction',
    marginX + width - 110,
    footerY + 41,
    { width: 95, align: 'right', lineBreak: false }
  );
}

/**
 * Generates an A4 PDF containing 2 report cards per sheet (top and bottom halves with dashed cut guide).
 * Preserves existing QR code PNG images strictly as-is.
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

  const pageHeight = 841.89; // A4 height pt
  const slotHeight = 392;
  const topSlotY = 20;
  const bottomSlotY = 429;

  for (let i = 0; i < cards.length; i += 2) {
    doc.addPage({ size: 'A4', margin: 0 });
    drawSingleCardInSlot(doc, cards[i], header, topSlotY, slotHeight);

    // Subtle cut line in the middle
    doc
      .save()
      .dash(4, { space: 4 })
      .lineWidth(0.5)
      .strokeColor('#94a3b8')
      .moveTo(18, pageHeight / 2)
      .lineTo(577, pageHeight / 2)
      .stroke()
      .restore();

    if (cards[i + 1]) {
      drawSingleCardInSlot(doc, cards[i + 1], header, bottomSlotY, slotHeight);
    }
  }

  if (cards.length === 0) {
    doc.addPage({ size: 'A4', margin: 40 });
    doc.fontSize(12).text('Aucun bulletin disponible pour cette classe et cette période.', { align: 'center' });
  }

  doc.end();
  return done;
}
