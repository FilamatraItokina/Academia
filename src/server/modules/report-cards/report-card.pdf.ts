import { PROMOTION_DECISION_LABELS } from './report-card.types.ts';
import PDFDocument from 'pdfkit';
import { renderQrCodePngBuffer } from './report-card.authenticity.ts';
import type {
  ReportCardDetail,
  ReportCardProgressionPoint,
} from './report-card.types.ts';

export interface SchoolHeaderInfo {
  schoolName: string;
  schoolSlogan?: string;
  headerSubtitle?: string;
  address: string;
  phone: string;
  email: string;
  prefectName?: string;
  prefectTitle?: string;
  appName?: string;
  appIconUrl?: string;
}

function formatFrenchSlogan(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim().replace(/^[«"\s]+|[»"\s]+$/g, '');
  return clean ? `« ${clean} »` : '';
}

const A4_LANDSCAPE_WIDTH = 841.89; // 297 mm
const A4_LANDSCAPE_HEIGHT = 595.28; // 210 mm
const HALF_WIDTH = A4_LANDSCAPE_WIDTH / 2; // 420.945 pt (148.5 mm = A5 portrait)

function decodeRasterIconBuffer(dataUrl?: string | null): Buffer | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  try {
    return Buffer.from(match[2], 'base64');
  } catch {
    return null;
  }
}

function getStudentInitials(firstName: string, lastName: string): string {
  const a = (lastName.trim()[0] ?? '').toUpperCase();
  const b = (firstName.trim()[0] ?? '').toUpperCase();
  return `${a}${b}` || 'EL';
}

function drawStudentPhotoFrame(
  doc: PDFKit.PDFDocument,
  photoUrl: string | null | undefined,
  firstName: string,
  lastName: string,
  x: number,
  y: number,
  w: number,
  h: number
) {
  doc
    .rect(x, y, w, h)
    .fillColor('#F1F5F9')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.6)
    .stroke();

  const photoBuf = decodeRasterIconBuffer(photoUrl);
  if (photoBuf) {
    try {
      doc.save();
      doc.rect(x + 0.5, y + 0.5, w - 1, h - 1).clip();
      doc.image(photoBuf, x + 0.5, y + 0.5, {
        fit: [w - 1, h - 1],
        align: 'center',
        valign: 'center',
      });
      doc.restore();
      return;
    } catch {
      // Fall back to initials cleanly when image decoding fails
    }
  }

  doc
    .fillColor('#475569')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text(getStudentInitials(firstName, lastName), x, y + h / 2 - 4.5, {
      width: w,
      align: 'center',
      lineBreak: false,
    });
}

function drawSignatureBoxes(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  height: number,
  detail: ReportCardDetail,
  school: SchoolHeaderInfo
) {
  const gap = 8;
  const boxW = (width - gap) / 2;
  const prefectTitle = (school.prefectTitle?.trim() || 'Préfet d’études').toUpperCase();
  const prefectName = school.prefectName?.trim() || '';
  const homeroomName = detail.homeroomTeacherFullName?.trim() || '';

  const boxes = [
    { label: 'TITULAIRE DE CLASSE', name: homeroomName, bx: x },
    { label: prefectTitle, name: prefectName, bx: x + boxW + gap },
  ];

  for (const box of boxes) {
    doc
      .rect(box.bx, y, boxW, height)
      .fillColor('#FFFFFF')
      .fill()
      .strokeColor('#CBD5E1')
      .lineWidth(0.55)
      .stroke();

    doc
      .fillColor('#475569')
      .font('Helvetica-Bold')
      .fontSize(5.4)
      .text(box.label, box.bx + 6, y + 4.5, {
        width: boxW - 12,
        ellipsis: true,
        lineBreak: false,
      });

    doc
      .fillColor(box.name ? '#0F172A' : '#94A3B8')
      .font(box.name ? 'Helvetica-Bold' : 'Helvetica-Oblique')
      .fontSize(6)
      .text(box.name || 'Non renseigné', box.bx + 6, y + 11.5, {
        width: boxW - 12,
        ellipsis: true,
        lineBreak: false,
      });

    // Subtle baseline at bottom of blank signature box
    doc
      .moveTo(box.bx + 8, y + height - 6)
      .lineTo(box.bx + boxW - 8, y + height - 6)
      .strokeColor('#E2E8F0')
      .lineWidth(0.45)
      .stroke();
  }
}

function shortenTermLabel(termName: string, index: number): string {
  const lower = termName.toLowerCase();
  if (lower.includes('trimestre')) {
    const m = termName.match(/\d+/);
    return m ? `T${m[0]}` : `T${index + 1}`;
  }
  if (lower.includes('semestre')) {
    const m = termName.match(/\d+/);
    return m ? `S${m[0]}` : `S${index + 1}`;
  }
  if (lower.includes('bimestre')) {
    const m = termName.match(/\d+/);
    return m ? `B${m[0]}` : `B${index + 1}`;
  }
  return termName.length > 10 ? `${termName.slice(0, 9)}.` : termName;
}

function drawCutDivider(doc: PDFKit.PDFDocument) {
  doc
    .save()
    .moveTo(HALF_WIDTH, 10)
    .lineTo(HALF_WIDTH, A4_LANDSCAPE_HEIGHT - 10)
    .dash(4, { space: 3 })
    .strokeColor('#CBD5E1')
    .lineWidth(0.8)
    .stroke()
    .undash()
    .restore();
}

function drawVectorProgressionChart(
  doc: PDFKit.PDFDocument,
  points: ReportCardProgressionPoint[],
  x: number,
  y: number,
  width: number,
  height: number,
  title: string
) {
  doc.save();
  // Container
  doc
    .rect(x, y, width, height)
    .fillColor('#F8FAFC')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.6)
    .stroke();

  // Header & Legend
  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(6.8)
    .text(title, x + 8, y + 6, { width: width * 0.5 });

  // Legend: Élève (solid indigo) / Niveau (dashed slate)
  const legRight = x + width - 8;
  doc
    .moveTo(legRight - 96, y + 9.5)
    .lineTo(legRight - 84, y + 9.5)
    .strokeColor('#4338CA')
    .lineWidth(1.5)
    .stroke();
  doc.circle(legRight - 90, y + 9.5, 1.8).fillColor('#4338CA').fill();
  doc.fillColor('#334155').font('Helvetica').fontSize(6).text('Élève', legRight - 81, y + 6.5);

  doc
    .save()
    .moveTo(legRight - 54, y + 9.5)
    .lineTo(legRight - 42, y + 9.5)
    .dash(2.5, { space: 1.8 })
    .strokeColor('#64748B')
    .lineWidth(1.1)
    .stroke()
    .undash()
    .restore();
  doc.fillColor('#64748B').font('Helvetica').fontSize(6).text('Moy. niv.', legRight - 39, y + 6.5);

  const plotX = x + 24;
  const plotY = y + 20;
  const plotW = width - 34;
  const plotH = height - 35;

  const yFor = (val: number) => {
    const clamped = Math.max(0, Math.min(20, val));
    return plotY + plotH - (clamped / 20) * plotH;
  };

  // Gridlines 0, 5, 10, 15, 20
  for (const tick of [0, 5, 10, 15, 20]) {
    const gy = yFor(tick);
    doc.save();
    if (tick === 10) {
      doc.dash(3, { space: 2 }).strokeColor('#94A3B8').lineWidth(0.5);
    } else {
      doc.strokeColor('#E2E8F0').lineWidth(0.4);
    }
    doc.moveTo(plotX, gy).lineTo(plotX + plotW, gy).stroke();
    doc.undash().restore();

    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(5.5)
      .text(String(tick), x + 4, gy - 2.8, { width: 17, align: 'right' });
  }

  const safePts = points;
  const xFor = (idx: number) => {
    if (safePts.length <= 1) return plotX + plotW / 2;
    const inset = Math.min(22, plotW * 0.14);
    return plotX + inset + (idx / (safePts.length - 1)) * (plotW - inset * 2);
  };

  // Cohort dashed line
  let prevCohort: { px: number; py: number } | null = null;
  doc.save().dash(3, { space: 2.2 }).strokeColor('#64748B').lineWidth(1.1);
  safePts.forEach((pt, idx) => {
    if (pt.cohortAverage === null) return;
    const px = xFor(idx);
    const py = yFor(pt.cohortAverage);
    if (prevCohort) {
      doc.moveTo(prevCohort.px, prevCohort.py).lineTo(px, py).stroke();
    }
    prevCohort = { px, py };
  });
  doc.undash().restore();

  // Student solid line
  let prevStu: { px: number; py: number } | null = null;
  doc.save().strokeColor('#4338CA').lineWidth(1.5);
  safePts.forEach((pt, idx) => {
    if (pt.studentAverage === null) return;
    const px = xFor(idx);
    const py = yFor(pt.studentAverage);
    if (prevStu) {
      doc.moveTo(prevStu.px, prevStu.py).lineTo(px, py).stroke();
    }
    prevStu = { px, py };
  });
  doc.restore();

  // Dots & labels
  safePts.forEach((pt, idx) => {
    const px = xFor(idx);
    const label = shortenTermLabel(pt.termName, idx);
    doc
      .fillColor('#475569')
      .font(pt.isCurrent ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(5.8)
      .text(label, px - 18, plotY + plotH + 4, { width: 36, align: 'center' });

    if (pt.cohortAverage !== null) {
      const cy = yFor(pt.cohortAverage);
      doc.circle(px, cy, 2.2).fillColor('#FFFFFF').fill().strokeColor('#64748B').lineWidth(0.9).stroke();
    }
    if (pt.studentAverage !== null) {
      const sy = yFor(pt.studentAverage);
      doc.circle(px, sy, 2.8).fillColor('#4338CA').fill().strokeColor('#FFFFFF').lineWidth(0.7).stroke();
      doc
        .fillColor('#312E81')
        .font('Helvetica-Bold')
        .fontSize(5.6)
        .text(pt.studentAverage.toFixed(1), px - 14, Math.max(plotY - 6, sy - 9), {
          width: 28,
          align: 'center',
        });
    }
  });

  if (safePts.length <= 1) {
    doc
      .fillColor('#64748B')
      .font('Helvetica-Oblique')
      .fontSize(5.5)
      .text('Période initiale', plotX + plotW - 60, plotY + plotH - 9, {
        width: 58,
        align: 'right',
      });
  }

  doc.restore();
}

function drawAuthenticityStamp(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  height: number,
  qrBuf: Buffer,
  detail: ReportCardDetail,
  opts: { heading: string; rightLabel: string }
) {
  const qrSize = Math.min(36, height - 8);
  const stampW = Math.min(width - 102, 275);
  doc
    .roundedRect(x, y, stampW, height, 3)
    .fillColor('#F8FAFC')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.55)
    .stroke();

  doc
    .rect(x + 3, y + (height - qrSize) / 2, qrSize, qrSize)
    .fillColor('#FFFFFF')
    .fill();
  doc.image(qrBuf, x + 3, y + (height - qrSize) / 2, {
    fit: [qrSize, qrSize],
    align: 'center',
    valign: 'center',
  });

  const textX = x + qrSize + 9;
  const textW = stampW - qrSize - 14;
  doc
    .fillColor('#047857')
    .font('Helvetica-Bold')
    .fontSize(5.2)
    .text(opts.heading, textX, y + 5.5, { width: textW, lineBreak: false });
  doc
    .fillColor('#0F172A')
    .font('Courier-Bold')
    .fontSize(6.4)
    .text(`Code : ${detail.verificationCode ?? ''}`, textX, y + 13.5, {
      width: textW,
      lineBreak: false,
    });
  const validatedDate = detail.validatedAt ? detail.validatedAt.slice(0, 10) : '';
  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(5)
    .text(
      `Sceau : ${detail.verificationSeal ?? ''}${validatedDate ? ` · Validé le ${validatedDate}` : ''}`,
      textX,
      y + 23,
      { width: textW, lineBreak: false }
    );
  doc
    .fillColor('#64748B')
    .font('Helvetica-Oblique')
    .fontSize(4.9)
    .text('Scannez ce QR sans appli ni Internet pour vérifier.', textX, y + 31.5, {
      width: textW,
      lineBreak: false,
    });

  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(6.4)
    .text(opts.rightLabel, x + stampW + 6, y + height - 14, {
      width: width - stampW - 6,
      align: 'right',
      lineBreak: false,
    });
}

function drawReportCardHalf(
  doc: PDFKit.PDFDocument,
  detail: ReportCardDetail,
  school: SchoolHeaderInfo,
  originX: number,
  options: { includeMiniChart: boolean; showAnnualHint?: boolean; qrBuffer?: Buffer | null }
) {
  const padX = 16;
  const leftX = originX + padX;
  const innerW = HALF_WIDTH - padX * 2; // ~388.9 pt
  const displaySchoolName = (school.schoolName?.trim() || 'Académia').toUpperCase();
  const logoBuf = decodeRasterIconBuffer(school.appIconUrl);
  const contactLine1 = school.address?.trim() || '';
  const contactLine2 = [
    school.phone?.trim() ? `Tél. : ${school.phone.trim()}` : '',
    school.email?.trim() || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const sloganText = formatFrenchSlogan(detail.academicYearSlogan || school.schoolSlogan);

  // 1. Clean Neutral Header Banner (no unwanted dark/blue fills)
  const headerH = sloganText ? 58 : 50;
  doc
    .rect(leftX, 16, innerW, headerH)
    .fillColor('#F8FAFC')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.7)
    .stroke();

  let logoReserve = 0;
  if (logoBuf) {
    try {
      doc
        .roundedRect(leftX + 8, 22, 32, 32, 3)
        .fillColor('#FFFFFF')
        .fill()
        .strokeColor('#E2E8F0')
        .lineWidth(0.5)
        .stroke();
      doc.image(logoBuf, leftX + 10, 24, { fit: [28, 28], align: 'center', valign: 'center' });
      logoReserve = 42;
    } catch {
      logoReserve = 0;
    }
  }

  // Symmetric center box keeps school name & slogan visually centered on the card
  const centerX = leftX + logoReserve + 8;
  const centerW = innerW - logoReserve * 2 - 16;

  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(9.1)
    .text(displaySchoolName, centerX, 21, {
      width: centerW,
      align: 'center',
      ellipsis: true,
      lineBreak: false,
    });

  let hCursorY = 33;
  if (sloganText) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(6.2)
      .fillColor('#334155')
      .text(sloganText, centerX, hCursorY, {
        width: centerW,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
    hCursorY += 9.5;
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(6.9)
    .fillColor('#1E293B')
    .text(
      `${detail.isFinalTerm ? 'BULLETIN FINAL' : 'BULLETIN SCOLAIRE'} · ${detail.termName.toUpperCase()} (${detail.academicYearName})`,
      centerX,
      hCursorY,
      { width: centerW, align: 'center', ellipsis: true, lineBreak: false }
    );

  const fullContact = [contactLine1, contactLine2].filter(Boolean).join(' · ');
  doc
    .font('Helvetica')
    .fontSize(5.7)
    .fillColor('#64748B')
    .text(fullContact || 'Établissement d’enseignement secondaire', leftX + 10, hCursorY + 9.5, {
      width: innerW - 20,
      align: 'center',
      ellipsis: true,
      lineBreak: false,
    });

  // 2. Student & Cohort Box (with student photo frame)
  let y = 16 + headerH + 6;
  const infoH = 46;
  doc
    .rect(leftX, y, innerW, infoH)
    .fillColor('#FFFFFF')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.6)
    .stroke();

  const photoW = 32;
  const photoH = 38;
  drawStudentPhotoFrame(
    doc,
    detail.studentPhotoUrl,
    detail.studentFirstName,
    detail.studentLastName,
    leftX + 5,
    y + 4,
    photoW,
    photoH
  );

  const infoSplit = innerW * 0.56;
  const stuTextX = leftX + 5 + photoW + 7;
  const stuTextW = infoSplit - (stuTextX - leftX) - 6;
  doc.fillColor('#64748B').font('Helvetica').fontSize(5.7).text('ÉLÈVE', stuTextX, y + 6.5);
  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text(`${detail.studentLastName} ${detail.studentFirstName}`, stuTextX, y + 15, {
      width: stuTextW,
      ellipsis: true,
      lineBreak: false,
    });
  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(6.2)
    .text(`Mat. : ${detail.studentMatricule} · Né(e) : ${detail.studentDateOfBirth}`, stuTextX, y + 30.5, {
      width: stuTextW,
      ellipsis: true,
      lineBreak: false,
    });

  doc
    .moveTo(leftX + infoSplit, y + 5)
    .lineTo(leftX + infoSplit, y + infoH - 5)
    .strokeColor('#E2E8F0')
    .lineWidth(0.5)
    .stroke();

  const rightColX = leftX + infoSplit + 8;
  const rightColW = innerW - infoSplit - 14;
  const cohortText = detail.cohortLabel || detail.levelName;
  doc.fillColor('#64748B').font('Helvetica').fontSize(5.7).text('CLASSE & COHORTE', rightColX, y + 6.5);
  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(7.8)
    .text(`${detail.className} · ${cohortText}`, rightColX, y + 15, {
      width: rightColW,
      ellipsis: true,
      lineBreak: false,
    });
  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(6.2)
    .text(
      `Eff. niv. : ${detail.totalStudents} · Abs. : ${detail.absencesCount} · Ret. : ${detail.latesCount}`,
      rightColX,
      y + 30.5,
      { width: rightColW, lineBreak: false }
    );

  // 3. Subjects Table (bottom-up anchors guarantee zero overlap across all combinations)
  y += infoH + 6;
  const hasQrStamp = Boolean(
    detail.status === 'VALIDATED' && detail.verificationCode && options.qrBuffer
  );
  const bottomEdge = A4_LANDSCAPE_HEIGHT - 14;
  const stampTop = hasQrStamp ? bottomEdge - 44 : bottomEdge - 14;
  const sigH = 38;
  const sigTop = stampTop - 5 - sigH;
  const remarkTargetH = options.includeMiniChart ? 34 : 40;
  const remarkTop = sigTop - 5 - remarkTargetH;
  const chartHeight = options.includeMiniChart ? 64 : 0;
  const chartTop = remarkTop - 5 - chartHeight;
  const kpiH = 36;
  const kpiTop = (options.includeMiniChart ? chartTop : remarkTop) - 5 - kpiH;

  const maxTableH = kpiTop - 6 - y;
  const headerRowH = 17;
  const subjectCount = Math.max(1, detail.subjects.length);
  const targetRowH = Math.min(22, Math.max(9.5, (maxTableH - headerRowH) / subjectCount));

  const colW = {
    subject: 122,
    coeff: 28,
    studentAvg: 40,
    cohortAvg: 40,
    remark: innerW - 122 - 28 - 40 - 40,
  };

  doc
    .rect(leftX, y, innerW, headerRowH)
    .fillColor('#F1F5F9')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.5)
    .stroke();

  doc.fillColor('#334155').font('Helvetica-Bold').fontSize(6.4);
  doc.text('Matière', leftX + 6, y + 5, { width: colW.subject - 8 });
  doc.text('Coef.', leftX + colW.subject, y + 5, { width: colW.coeff, align: 'center' });
  doc.text('Élève', leftX + colW.subject + colW.coeff, y + 5, {
    width: colW.studentAvg - 4,
    align: 'right',
  });
  doc.text('Niv.', leftX + colW.subject + colW.coeff + colW.studentAvg, y + 5, {
    width: colW.cohortAvg - 4,
    align: 'right',
  });
  doc.text(
    'Appréciation',
    leftX + colW.subject + colW.coeff + colW.studentAvg + colW.cohortAvg + 5,
    y + 5,
    { width: colW.remark - 8 }
  );
  y += headerRowH;

  const fontSub = targetRowH < 11 ? 5.2 : targetRowH < 15.5 ? 5.9 : 6.7;
  const showTeacher = targetRowH >= 19.5;
  const maxRowsBySpace = Math.max(1, Math.floor((maxTableH - headerRowH) / targetRowH));
  const rowsToDraw = detail.subjects.slice(0, maxRowsBySpace);
  const overflowSubjects = detail.subjects.slice(maxRowsBySpace);

  rowsToDraw.forEach((sub, idx) => {
    if (idx % 2 === 1) {
      doc.rect(leftX, y, innerW, targetRowH).fillColor('#F8FAFC').fill();
    }
    doc
      .rect(leftX, y, innerW, targetRowH)
      .strokeColor('#E2E8F0')
      .lineWidth(0.4)
      .stroke();

    const textY = y + (showTeacher ? 3.5 : (targetRowH - fontSub) / 2 - 0.5);
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(fontSub)
      .text(sub.subjectName, leftX + 5, textY, {
        width: colW.subject - 8,
        ellipsis: true,
        lineBreak: false,
      });

    if (showTeacher && sub.teacherFullName) {
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(5.3)
        .text(sub.teacherFullName, leftX + 5, textY + 7.5, {
          width: colW.subject - 8,
          ellipsis: true,
          lineBreak: false,
        });
    }

    const numY = y + (targetRowH - fontSub) / 2 - 0.5;
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(fontSub)
      .text(String(sub.coefficient), leftX + colW.subject, numY, {
        width: colW.coeff,
        align: 'center',
      });

    doc
      .fillColor(sub.subjectAverage !== null && sub.subjectAverage < 10 ? '#B91C1C' : '#0F172A')
      .font('Helvetica-Bold')
      .fontSize(fontSub + 0.3)
      .text(
        sub.subjectAverage !== null ? sub.subjectAverage.toFixed(2) : '—',
        leftX + colW.subject + colW.coeff,
        numY,
        { width: colW.studentAvg - 4, align: 'right' }
      );

    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(fontSub)
      .text(
        sub.classSubjectAverage !== null ? sub.classSubjectAverage.toFixed(2) : '—',
        leftX + colW.subject + colW.coeff + colW.studentAvg,
        numY,
        { width: colW.cohortAvg - 4, align: 'right' }
      );

    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(Math.max(5.5, fontSub - 0.4))
      .text(
        sub.teacherRemark || '—',
        leftX + colW.subject + colW.coeff + colW.studentAvg + colW.cohortAvg + 5,
        numY,
        { width: colW.remark - 9, ellipsis: true, lineBreak: false }
      );

    y += targetRowH;
  });

  if (overflowSubjects.length > 0) {
    doc
      .fillColor('#475569')
      .font('Helvetica-Oblique')
      .fontSize(5.6)
      .text(
        `Suite (${overflowSubjects.length} matière(s)) sur la page suivante.`,
        leftX + 4,
        y + 1.5
      );
  }

  // 4. Summary KPI Strip
  y = kpiTop;
  doc
    .rect(leftX, y, innerW, kpiH)
    .fillColor('#F8FAFC')
    .fill()
    .strokeColor('#94A3B8')
    .lineWidth(0.6)
    .stroke();

  const kW1 = 98;
  const kW2 = 96;
  const kW3 = 92;
  const kW4 = innerW - kW1 - kW2 - kW3;
  const kX1 = leftX;
  const kX2 = kX1 + kW1;
  const kX3 = kX2 + kW2;
  const kX4 = kX3 + kW3;

  // Vertical subtle dividers between KPI cells
  for (const dx of [kX2, kX3, kX4]) {
    doc
      .moveTo(dx, y + 4)
      .lineTo(dx, y + kpiH - 4)
      .strokeColor('#CBD5E1')
      .lineWidth(0.4)
      .stroke();
  }

  doc.fillColor('#64748B').font('Helvetica').fontSize(5.4);
  doc.text('MOYENNE GÉNÉRALE', kX1 + 6, y + 6, { width: kW1 - 10, lineBreak: false });
  doc.text(`MOY. ${cohortText.toUpperCase()}`.slice(0, 22), kX2 + 6, y + 6, {
    width: kW2 - 10,
    lineBreak: false,
  });
  doc.text('RANG NIVEAU', kX3 + 6, y + 6, { width: kW3 - 10, lineBreak: false });
  doc.text('ABS. / RETARDS', kX4 + 6, y + 6, { width: kW4 - 10, lineBreak: false });

  const cohortAvg = detail.cohortAverage ?? detail.classAverage;
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5);
  doc.text(
    detail.generalAverage !== null ? `${detail.generalAverage.toFixed(2)} / 20` : '—',
    kX1 + 6,
    y + 16,
    { width: kW1 - 10, lineBreak: false }
  );
  doc.text(
    cohortAvg !== null ? `${cohortAvg.toFixed(2)} / 20` : '—',
    kX2 + 6,
    y + 16,
    { width: kW2 - 10, lineBreak: false }
  );
  doc.fontSize(8.8).text(
    detail.rank !== null ? `${detail.rank}e / ${detail.totalStudents}` : 'Non classé',
    kX3 + 6,
    y + 16.5,
    { width: kW3 - 10, lineBreak: false }
  );
  doc
    .fillColor(detail.absencesCount > 0 || detail.latesCount > 0 ? '#9A3412' : '#0F172A')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(
      `${detail.absencesCount} abs. · ${detail.latesCount} ret.`,
      kX4 + 6,
      y + 17,
      { width: kW4 - 10, lineBreak: false }
    );
  if (detail.honorMention) {
    doc
      .fillColor('#334155')
      .font('Helvetica-Bold')
      .fontSize(5.4)
      .text(detail.honorMention, kX3 + 6, y + 28, {
        width: kW3 - 10,
        ellipsis: true,
        lineBreak: false,
      });
  }
  doc
    .fillColor('#64748B')
    .font('Helvetica')
    .fontSize(5.2)
    .text(
      `${detail.absencesCount === 0 && detail.latesCount === 0 ? 'Assidu(e)' : 'Période en cours'}`,
      kX4 + 6,
      y + 28,
      { width: kW4 - 10, lineBreak: false }
    );

  y += kpiH + 7;

  // 5. Inline progression vector chart (for ordinary half-A4 cards)
  if (options.includeMiniChart) {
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
    drawVectorProgressionChart(doc, pts, leftX, chartTop, innerW, chartHeight, 'PROGRESSION DE LA MOYENNE');
  }

  // 6. Council remark
  doc
    .rect(leftX, remarkTop, innerW, remarkTargetH)
    .fillColor('#FFFFFF')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.5)
    .stroke();
  doc
    .fillColor('#64748B')
    .font('Helvetica-Bold')
    .fontSize(5.7)
    .text(PROMOTION_DECISION_LABELS[detail.promotionDecision ?? '']
      ? `APPRÉCIATION DU CONSEIL DE CLASSE — DÉCISION : ${PROMOTION_DECISION_LABELS[detail.promotionDecision ?? '']}`
      : 'APPRÉCIATION DU CONSEIL DE CLASSE', leftX + 8, remarkTop + 5);
  doc
    .fillColor('#1E293B')
    .font('Helvetica')
    .fontSize(6.6)
    .text(detail.councilRemark || 'Aucune appréciation générale enregistrée.', leftX + 8, remarkTop + 13, {
      width: innerW - 16,
      height: remarkTargetH - 16,
      ellipsis: true,
    });

  // 7. Pen signature boxes (Titulaire de classe & Préfet d'études)
  drawSignatureBoxes(doc, leftX, sigTop, innerW, sigH, detail, school);

  // 8. Footer — QR authenticity stamp EXCLUSIVELY on validated report cards
  if (hasQrStamp && options.qrBuffer) {
    drawAuthenticityStamp(
      doc,
      leftX,
      A4_LANDSCAPE_HEIGHT - 58,
      innerW,
      44,
      options.qrBuffer,
      detail,
      {
        heading: 'BULLETIN OFFICIEL · VÉRIFIABLE HORS LIGNE',
        rightLabel: options.showAnnualHint ? 'Voir bilan annuel →' : 'Le Chef d’établissement',
      }
    );
  } else {
    const footerY = A4_LANDSCAPE_HEIGHT - 26;
    const statusLabel =
      detail.status === 'VALIDATED' && detail.validatedAt
        ? `Validé le ${detail.validatedAt.slice(0, 10)}`
        : 'Document provisoire (brouillon)';
    doc
      .fillColor('#64748B')
      .font('Helvetica-Oblique')
      .fontSize(6.2)
      .text(statusLabel, leftX, footerY, { width: innerW * 0.55 });

    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(6.5)
      .text(
        options.showAnnualHint ? 'Voir bilan annuel →' : 'Le Chef d’établissement',
        leftX + innerW * 0.55,
        footerY,
        { width: innerW * 0.45, align: 'right' }
      );
  }
  return overflowSubjects;
}

function drawAnnualSummaryHalf(
  doc: PDFKit.PDFDocument,
  detail: ReportCardDetail,
  school: SchoolHeaderInfo,
  originX: number,
  annualQrBuffer?: Buffer | null
) {
  const summary = detail.annualSummary;
  if (!summary) return;

  const padX = 16;
  const leftX = originX + padX;
  const innerW = HALF_WIDTH - padX * 2;
  const cohortText = detail.cohortLabel || detail.levelName;
  const displaySchoolName = (school.schoolName?.trim() || 'Académia').toUpperCase();
  const logoBuf = decodeRasterIconBuffer(school.appIconUrl);
  const contactSummary = [
    school.address?.trim() || '',
    school.phone?.trim() ? `Tél. : ${school.phone.trim()}` : '',
    school.email?.trim() || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const annualSloganText = formatFrenchSlogan(detail.academicYearSlogan || school.schoolSlogan);

  // 1. Clean Neutral Header Banner (matching front card, no unwanted blue/dark fill)
  const headerH = annualSloganText ? 58 : 50;
  doc
    .rect(leftX, 16, innerW, headerH)
    .fillColor('#F8FAFC')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.7)
    .stroke();

  let logoReserve = 0;
  if (logoBuf) {
    try {
      doc
        .roundedRect(leftX + 8, 22, 32, 32, 3)
        .fillColor('#FFFFFF')
        .fill()
        .strokeColor('#E2E8F0')
        .lineWidth(0.5)
        .stroke();
      doc.image(logoBuf, leftX + 10, 24, { fit: [28, 28], align: 'center', valign: 'center' });
      logoReserve = 42;
    } catch {
      logoReserve = 0;
    }
  }

  const aCenterX = leftX + logoReserve + 8;
  const aCenterW = innerW - logoReserve * 2 - 16;

  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text(displaySchoolName, aCenterX, 21, {
      width: aCenterW,
      align: 'center',
      ellipsis: true,
      lineBreak: false,
    });
  let aCursorY = 33;
  if (annualSloganText) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(6.2)
      .fillColor('#334155')
      .text(annualSloganText, aCenterX, aCursorY, {
        width: aCenterW,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
    aCursorY += 9.5;
  }
  doc
    .font('Helvetica-Bold')
    .fontSize(6.9)
    .fillColor('#1E293B')
    .text(`BILAN ANNUEL & PROGRESSION · ${cohortText}`, aCenterX, aCursorY, {
      width: aCenterW,
      align: 'center',
      ellipsis: true,
      lineBreak: false,
    });
  doc
    .font('Helvetica')
    .fontSize(5.7)
    .fillColor('#64748B')
    .text(
      contactSummary
        ? `${contactSummary} · Année ${detail.academicYearName}`
        : `Année scolaire ${detail.academicYearName}`,
      leftX + 10,
      aCursorY + 9.5,
      { width: innerW - 20, align: 'center', ellipsis: true, lineBreak: false }
    );

  // 2. Period-by-Period Recap Table
  let y = 16 + headerH + 6;
  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(7)
    .text('SYNTHÈSE DES PÉRIODES DE L’ANNÉE', leftX, y);
  y += 11;

  const pCols = {
    period: 98,
    stu: 43,
    coh: 43,
    rank: 54,
    abs: 34,
    late: 34,
    mention: innerW - 98 - 43 - 43 - 54 - 34 - 34,
  };
  doc
    .rect(leftX, y, innerW, 17)
    .fillColor('#F1F5F9')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.5)
    .stroke();
  doc.fillColor('#334155').font('Helvetica-Bold').fontSize(6);
  doc.text('Période', leftX + 6, y + 5, { width: pCols.period - 8 });
  doc.text('Élève', leftX + pCols.period, y + 5, { width: pCols.stu - 4, align: 'right' });
  doc.text('Niveau', leftX + pCols.period + pCols.stu, y + 5, {
    width: pCols.coh - 4,
    align: 'right',
  });
  doc.text('Rang niv.', leftX + pCols.period + pCols.stu + pCols.coh, y + 5, {
    width: pCols.rank,
    align: 'center',
  });
  doc.text('Abs.', leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank, y + 5, {
    width: pCols.abs,
    align: 'center',
  });
  doc.text('Ret.', leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank + pCols.abs, y + 5, {
    width: pCols.late,
    align: 'center',
  });
  doc.text(
    'Mention',
    leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank + pCols.abs + pCols.late + 4,
    y + 5,
    { width: pCols.mention - 6 }
  );
  y += 17;

  const totalAbsences = summary.periods.reduce((acc, p) => acc + p.absencesCount, 0);
  const totalLates = summary.periods.reduce((acc, p) => acc + p.latesCount, 0);
  const rowH = summary.periods.length > 4 ? 14 : 16.5;
  const rowTextOffset = (rowH - 6.2) / 2 - 0.5;

  summary.periods.forEach((p, idx) => {
    if (idx % 2 === 1) {
      doc.rect(leftX, y, innerW, rowH).fillColor('#F8FAFC').fill();
    }
    doc.rect(leftX, y, innerW, rowH).strokeColor('#E2E8F0').lineWidth(0.4).stroke();

    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(6.2)
      .text(p.termName, leftX + 6, y + rowTextOffset, {
        width: pCols.period - 8,
        ellipsis: true,
        lineBreak: false,
      });
    doc
      .fillColor(p.studentAverage !== null && p.studentAverage < 10 ? '#B91C1C' : '#0F172A')
      .font('Helvetica-Bold')
      .fontSize(6.3)
      .text(p.studentAverage !== null ? p.studentAverage.toFixed(2) : '—', leftX + pCols.period, y + rowTextOffset, {
        width: pCols.stu - 4,
        align: 'right',
      });
    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(6.1)
      .text(
        p.cohortAverage !== null ? p.cohortAverage.toFixed(2) : '—',
        leftX + pCols.period + pCols.stu,
        y + rowTextOffset,
        { width: pCols.coh - 4, align: 'right' }
      );
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(6.1)
      .text(
        p.rank !== null ? `${p.rank}e / ${p.totalStudents}` : '—',
        leftX + pCols.period + pCols.stu + pCols.coh,
        y + rowTextOffset,
        { width: pCols.rank, align: 'center' }
      );
    doc
      .fillColor(p.absencesCount > 0 ? '#9A3412' : '#475569')
      .font(p.absencesCount > 0 ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(6.1)
      .text(String(p.absencesCount), leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank, y + rowTextOffset, {
        width: pCols.abs,
        align: 'center',
      });
    doc
      .fillColor(p.latesCount > 0 ? '#92400E' : '#475569')
      .font(p.latesCount > 0 ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(6.1)
      .text(
        String(p.latesCount),
        leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank + pCols.abs,
        y + rowTextOffset,
        { width: pCols.late, align: 'center' }
      );
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(5.5)
      .text(
        p.honorMention || '—',
        leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank + pCols.abs + pCols.late + 4,
        y + rowTextOffset + 0.3,
        { width: pCols.mention - 6, ellipsis: true, lineBreak: false }
      );
    y += rowH;
  });

  // Total annuel assiduité row
  const totH = 15;
  doc.rect(leftX, y, innerW, totH).fillColor('#F1F5F9').fill().strokeColor('#CBD5E1').lineWidth(0.5).stroke();
  doc
    .fillColor('#0F172A')
    .font('Helvetica-Bold')
    .fontSize(6)
    .text('TOTAL ANNUEL ASSIDUITÉ', leftX + 6, y + 4.3, {
      width: pCols.period + pCols.stu + pCols.coh + pCols.rank - 8,
      lineBreak: false,
    });
  doc
    .fillColor(totalAbsences > 0 ? '#9A3412' : '#0F172A')
    .font('Helvetica-Bold')
    .fontSize(6.2)
    .text(String(totalAbsences), leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank, y + 4.3, {
      width: pCols.abs,
      align: 'center',
    });
  doc
    .fillColor(totalLates > 0 ? '#92400E' : '#0F172A')
    .font('Helvetica-Bold')
    .fontSize(6.2)
    .text(
      String(totalLates),
      leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank + pCols.abs,
      y + 4.3,
      { width: pCols.late, align: 'center' }
    );
  doc
    .fillColor('#475569')
    .font('Helvetica')
    .fontSize(5.5)
    .text(
      `${totalAbsences} abs. · ${totalLates} ret.`,
      leftX + pCols.period + pCols.stu + pCols.coh + pCols.rank + pCols.abs + pCols.late + 4,
      y + 4.6,
      { width: pCols.mention - 6, ellipsis: true, lineBreak: false }
    );
  y += totH;

  // 3. Annual KPI Banner (sober neutral editorial styling — no blue box)
  y += 8;
  const kpiH = 44;
  doc
    .rect(leftX, y, innerW, kpiH)
    .fillColor('#F8FAFC')
    .fill()
    .strokeColor('#94A3B8')
    .lineWidth(0.7)
    .stroke();
  const third = innerW / 3;
  doc.fillColor('#475569').font('Helvetica-Bold').fontSize(5.8);
  doc.text('MOYENNE ANNUELLE', leftX + 8, y + 7);
  doc.text('MOYENNE ANN. NIVEAU', leftX + third + 8, y + 7);
  doc.text('RANG ANNUEL NIVEAU', leftX + third * 2 + 8, y + 7);

  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12);
  doc.text(
    summary.annualAverage !== null ? `${summary.annualAverage.toFixed(2)} / 20` : '—',
    leftX + 8,
    y + 18
  );
  doc.text(
    summary.cohortAnnualAverage !== null ? `${summary.cohortAnnualAverage.toFixed(2)} / 20` : '—',
    leftX + third + 8,
    y + 18
  );
  doc.fontSize(10.5).text(
    summary.annualRank !== null
      ? `${summary.annualRank}e / ${summary.cohortTotalStudents}`
      : 'Non classé',
    leftX + third * 2 + 8,
    y + 19
  );
  if (summary.annualHonorMention) {
    doc
      .fillColor('#334155')
      .font('Helvetica-Bold')
      .fontSize(6.2)
      .text(summary.annualHonorMention, leftX + 8, y + 33, { width: innerW - 16 });
  }

  y += kpiH + 8;

  // 4. Large Progression Vector Chart
  const chartPts =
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
  drawVectorProgressionChart(
    doc,
    chartPts,
    leftX,
    y,
    innerW,
    88,
    'ÉVOLUTION DE LA MOYENNE SUR L’ANNÉE'
  );
  y += 96;

  // 5. Subject-by-subject Annual Summary Table
  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(7)
    .text('MOYENNES ANNUELLES PAR MATIÈRE', leftX, y);
  y += 11;

  const sPeriodCount = Math.max(1, summary.periods.length);
  const subNameW = 140;
  const annStuW = 50;
  const annCohW = 50;
  const pColW = (innerW - subNameW - annStuW - annCohW) / sPeriodCount;

  doc
    .rect(leftX, y, innerW, 16)
    .fillColor('#F1F5F9')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.5)
    .stroke();
  doc.fillColor('#334155').font('Helvetica-Bold').fontSize(6);
  doc.text('Matière', leftX + 6, y + 5, { width: subNameW - 8 });
  summary.periods.forEach((p, idx) => {
    doc.text(shortenTermLabel(p.termName, idx), leftX + subNameW + idx * pColW, y + 5, {
      width: pColW,
      align: 'center',
    });
  });
  doc.text('Moy. Ann.', leftX + innerW - annStuW - annCohW, y + 5, {
    width: annStuW - 4,
    align: 'right',
  });
  doc.text('Niv. Ann.', leftX + innerW - annCohW, y + 5, {
    width: annCohW - 4,
    align: 'right',
  });
  y += 16;

  const hasAnnualQr = Boolean(
    detail.status === 'VALIDATED' && detail.verificationCode && annualQrBuffer
  );
  const annualBottomEdge = A4_LANDSCAPE_HEIGHT - 14;
  const annualStampTop = hasAnnualQr ? annualBottomEdge - 44 : annualBottomEdge - 14;
  const annualSigH = 36;
  const annualSigTop = annualStampTop - 5 - annualSigH;
  const decH = 34;
  const decTop = annualSigTop - 5 - decH;
  const availableH = decTop - 6 - y;
  const sRowH = Math.min(16, Math.max(9.2, availableH / Math.max(1, summary.subjectAnnualAverages.length)));
  const maxSubRows = Math.max(1, Math.floor(availableH / sRowH));
  const subRows = summary.subjectAnnualAverages.slice(0, maxSubRows);
  const overflowAnnualSubjects = summary.subjectAnnualAverages.slice(maxSubRows);
  const sFont = sRowH < 10.8 ? 5.0 : sRowH < 13.5 ? 5.5 : 6.1;

  subRows.forEach((sr, idx) => {
    if (idx % 2 === 1) {
      doc.rect(leftX, y, innerW, sRowH).fillColor('#F8FAFC').fill();
    }
    doc.rect(leftX, y, innerW, sRowH).strokeColor('#E2E8F0').lineWidth(0.35).stroke();

    const textY = y + (sRowH - sFont) / 2 - 0.5;
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(sFont)
      .text(sr.subjectName, leftX + 5, textY, {
        width: subNameW - 8,
        ellipsis: true,
        lineBreak: false,
      });

    sr.periodAverages.forEach((pa, pIdx) => {
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(sFont)
        .text(
          pa.average !== null ? pa.average.toFixed(1) : '—',
          leftX + subNameW + pIdx * pColW,
          textY,
          { width: pColW, align: 'center' }
        );
    });

    doc
      .fillColor(sr.annualAverage !== null && sr.annualAverage < 10 ? '#B91C1C' : '#0F172A')
      .font('Helvetica-Bold')
      .fontSize(sFont)
      .text(
        sr.annualAverage !== null ? sr.annualAverage.toFixed(2) : '—',
        leftX + innerW - annStuW - annCohW,
        textY,
        { width: annStuW - 4, align: 'right' }
      );

    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(sFont)
      .text(
        sr.cohortAnnualAverage !== null ? sr.cohortAnnualAverage.toFixed(2) : '—',
        leftX + innerW - annCohW,
        textY,
        { width: annCohW - 4, align: 'right' }
      );

    y += sRowH;
  });

  // 6. Decision & Signature Boxes
  doc
    .rect(leftX, decTop, innerW, decH)
    .fillColor('#FFFFFF')
    .fill()
    .strokeColor('#CBD5E1')
    .lineWidth(0.5)
    .stroke();
  doc
    .fillColor('#64748B')
    .font('Helvetica-Bold')
    .fontSize(5.7)
    .text('DÉCISION ANNUELLE DU CONSEIL & OBSERVATIONS', leftX + 8, decTop + 5);
  doc
    .fillColor('#1E293B')
    .font('Helvetica')
    .fontSize(6.6)
    .text(
      [
        `Décision : ${PROMOTION_DECISION_LABELS[detail.promotionDecision ?? ''] ?? '_______________'}`,
        summary.annualHonorMention ? `Distinction annuelle : ${summary.annualHonorMention}` : '',
        ].filter(Boolean).join('   |   '),
      leftX + 8,
      decTop + 16,
      { width: innerW - 16 }
    );

  drawSignatureBoxes(doc, leftX, annualSigTop, innerW, annualSigH, detail, school);

  if (hasAnnualQr && annualQrBuffer) {
    drawAuthenticityStamp(
      doc,
      leftX,
      A4_LANDSCAPE_HEIGHT - 58,
      innerW,
      44,
      annualQrBuffer,
      detail,
      {
        heading: 'BILAN ANNUEL OFFICIEL · VÉRIFIABLE HORS LIGNE',
        rightLabel: 'Le Chef d’établissement',
      }
    );
  } else {
    const footerY = A4_LANDSCAPE_HEIGHT - 26;
    doc
      .fillColor('#64748B')
      .font('Helvetica-Oblique')
      .fontSize(6.2)
      .text(`Bulletin annuel · ${cohortText}`, leftX, footerY, { width: innerW * 0.5 });
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(6.5)
      .text('Le Chef d’établissement', leftX + innerW * 0.5, footerY, {
        width: innerW * 0.5,
        align: 'right',
      });
  }
  return overflowAnnualSubjects;
}

function drawSubjectOverflowPages(
  doc: PDFKit.PDFDocument,
  detail: ReportCardDetail,
  school: SchoolHeaderInfo,
  remaining: ReportCardDetail['subjects'],
  originX: number
) {
  if (remaining.length === 0) return;
  const padX = 16;
  const leftX = originX + padX;
  const innerW = HALF_WIDTH - padX * 2;
  const colW = {
    subject: 122,
    coeff: 28,
    studentAvg: 40,
    cohortAvg: 40,
    remark: innerW - 122 - 28 - 40 - 40,
  };
  let cursor = 0;
  let part = 2;
  while (cursor < remaining.length) {
    doc.addPage();
    drawCutDivider(doc);
    doc
      .rect(leftX, 16, innerW, 38)
      .fillColor('#F8FAFC')
      .fill()
      .strokeColor('#CBD5E1')
      .lineWidth(0.7)
      .stroke();
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .text(`${(school.schoolName || 'Académia').toUpperCase()} — SUITE (${part})`, leftX + 8, 22, {
        width: innerW - 16,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(6.6)
      .text(
        `${detail.studentLastName} ${detail.studentFirstName} · ${detail.className} · ${detail.termName}`,
        leftX + 8,
        36,
        { width: innerW - 16, align: 'center', ellipsis: true, lineBreak: false }
      );

    let y = 62;
    const headerRowH = 16;
    doc
      .rect(leftX, y, innerW, headerRowH)
      .fillColor('#F1F5F9')
      .fill()
      .strokeColor('#CBD5E1')
      .lineWidth(0.5)
      .stroke();
    doc.fillColor('#334155').font('Helvetica-Bold').fontSize(6.4);
    doc.text('Matière', leftX + 6, y + 4.5, { width: colW.subject - 8 });
    doc.text('Coef.', leftX + colW.subject, y + 4.5, { width: colW.coeff, align: 'center' });
    doc.text('Élève', leftX + colW.subject + colW.coeff, y + 4.5, {
      width: colW.studentAvg - 4,
      align: 'right',
    });
    doc.text('Niv.', leftX + colW.subject + colW.coeff + colW.studentAvg, y + 4.5, {
      width: colW.cohortAvg - 4,
      align: 'right',
    });
    doc.text(
      'Appréciation',
      leftX + colW.subject + colW.coeff + colW.studentAvg + colW.cohortAvg + 5,
      y + 4.5,
      { width: colW.remark - 8 }
    );
    y += headerRowH;

    const rowH = 14.5;
    const maxRows = Math.max(1, Math.floor((A4_LANDSCAPE_HEIGHT - 28 - y) / rowH));
    const slice = remaining.slice(cursor, cursor + maxRows);
    slice.forEach((sub, idx) => {
      if (idx % 2 === 1) doc.rect(leftX, y, innerW, rowH).fillColor('#F8FAFC').fill();
      doc.rect(leftX, y, innerW, rowH).strokeColor('#E2E8F0').lineWidth(0.4).stroke();
      const numY = y + 4;
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(6.3).text(sub.subjectName, leftX + 5, numY, {
        width: colW.subject - 8,
        ellipsis: true,
        lineBreak: false,
      });
      doc.fillColor('#334155').font('Helvetica').fontSize(6.3).text(String(sub.coefficient), leftX + colW.subject, numY, {
        width: colW.coeff,
        align: 'center',
      });
      doc
        .fillColor(sub.subjectAverage !== null && sub.subjectAverage < 10 ? '#B91C1C' : '#0F172A')
        .font('Helvetica-Bold')
        .fontSize(6.3)
        .text(
          sub.subjectAverage !== null ? sub.subjectAverage.toFixed(2) : '—',
          leftX + colW.subject + colW.coeff,
          numY,
          { width: colW.studentAvg - 4, align: 'right' }
        );
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(6.3)
        .text(
          sub.classSubjectAverage !== null ? sub.classSubjectAverage.toFixed(2) : '—',
          leftX + colW.subject + colW.coeff + colW.studentAvg,
          numY,
          { width: colW.cohortAvg - 4, align: 'right' }
        );
      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(5.9)
        .text(
          sub.teacherRemark || '—',
          leftX + colW.subject + colW.coeff + colW.studentAvg + colW.cohortAvg + 5,
          numY,
          { width: colW.remark - 9, ellipsis: true, lineBreak: false }
        );
      y += rowH;
    });
    cursor += slice.length;
    part += 1;
  }
}

function drawAnnualOverflowPages(
  doc: PDFKit.PDFDocument,
  detail: ReportCardDetail,
  school: SchoolHeaderInfo,
  remaining: NonNullable<ReportCardDetail['annualSummary']>['subjectAnnualAverages'],
  periods: NonNullable<ReportCardDetail['annualSummary']>['periods']
) {
  if (remaining.length === 0) return;
  const padX = 16;
  const leftX = HALF_WIDTH + padX;
  const innerW = HALF_WIDTH - padX * 2;
  const sPeriodCount = Math.max(1, periods.length);
  const subNameW = 140;
  const annStuW = 50;
  const annCohW = 50;
  const pColW = (innerW - subNameW - annStuW - annCohW) / sPeriodCount;
  let cursor = 0;
  let part = 2;
  while (cursor < remaining.length) {
    doc.addPage();
    drawCutDivider(doc);
    doc
      .rect(leftX, 16, innerW, 38)
      .fillColor('#F8FAFC')
      .fill()
      .strokeColor('#CBD5E1')
      .lineWidth(0.7)
      .stroke();
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .text(`BILAN ANNUEL — SUITE (${part})`, leftX + 8, 22, {
        width: innerW - 16,
        align: 'center',
        lineBreak: false,
      });
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(6.6)
      .text(
        `${detail.studentLastName} ${detail.studentFirstName} · ${detail.className} · ${detail.academicYearName}`,
        leftX + 8,
        36,
        { width: innerW - 16, align: 'center', ellipsis: true, lineBreak: false }
      );

    let y = 62;
    doc
      .rect(leftX, y, innerW, 16)
      .fillColor('#F1F5F9')
      .fill()
      .strokeColor('#CBD5E1')
      .lineWidth(0.5)
      .stroke();
    doc.fillColor('#334155').font('Helvetica-Bold').fontSize(6);
    doc.text('Matière', leftX + 6, y + 5, { width: subNameW - 8 });
    periods.forEach((p, idx) => {
      doc.text(shortenTermLabel(p.termName, idx), leftX + subNameW + idx * pColW, y + 5, {
        width: pColW,
        align: 'center',
      });
    });
    doc.text('Moy. Ann.', leftX + innerW - annStuW - annCohW, y + 5, {
      width: annStuW - 4,
      align: 'right',
    });
    doc.text('Niv. Ann.', leftX + innerW - annCohW, y + 5, {
      width: annCohW - 4,
      align: 'right',
    });
    y += 16;

    const rowH = 14;
    const maxRows = Math.max(1, Math.floor((A4_LANDSCAPE_HEIGHT - 28 - y) / rowH));
    const slice = remaining.slice(cursor, cursor + maxRows);
    slice.forEach((sr, idx) => {
      if (idx % 2 === 1) doc.rect(leftX, y, innerW, rowH).fillColor('#F8FAFC').fill();
      doc.rect(leftX, y, innerW, rowH).strokeColor('#E2E8F0').lineWidth(0.35).stroke();
      const textY = y + 3.8;
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(6.1).text(sr.subjectName, leftX + 5, textY, {
        width: subNameW - 8,
        ellipsis: true,
        lineBreak: false,
      });
      sr.periodAverages.forEach((pa, pIdx) => {
        doc
          .fillColor('#475569')
          .font('Helvetica')
          .fontSize(6.1)
          .text(pa.average !== null ? pa.average.toFixed(1) : '—', leftX + subNameW + pIdx * pColW, textY, {
            width: pColW,
            align: 'center',
          });
      });
      doc
        .fillColor(sr.annualAverage !== null && sr.annualAverage < 10 ? '#B91C1C' : '#0F172A')
        .font('Helvetica-Bold')
        .fontSize(6.1)
        .text(
          sr.annualAverage !== null ? sr.annualAverage.toFixed(2) : '—',
          leftX + innerW - annStuW - annCohW,
          textY,
          { width: annStuW - 4, align: 'right' }
        );
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(6.1)
        .text(
          sr.cohortAnnualAverage !== null ? sr.cohortAnnualAverage.toFixed(2) : '—',
          leftX + innerW - annCohW,
          textY,
          { width: annCohW - 4, align: 'right' }
        );
      y += rowH;
    });
    cursor += slice.length;
    part += 1;
  }
}

function createLandscapeDoc(title: string, author: string): PDFKit.PDFDocument {
  return new PDFDocument({
    size: [A4_LANDSCAPE_WIDTH, A4_LANDSCAPE_HEIGHT],
    margin: 0,
    info: { Title: title, Author: author },
  });
}

async function resolveCardQrBuffers(
  detail: ReportCardDetail
): Promise<{ mainQr: Buffer | null; annualQr: Buffer | null }> {
  if (detail.status !== 'VALIDATED' || !detail.verificationCode || !detail.verificationQrText) {
    return { mainQr: null, annualQr: null };
  }
  const mainQr = await renderQrCodePngBuffer(detail.verificationQrText, 220);
  let annualQr: Buffer | null = mainQr;
  if (detail.isFinalTerm && detail.verificationAnnualQrText) {
    annualQr = await renderQrCodePngBuffer(detail.verificationAnnualQrText, 220);
  }
  return { mainQr, annualQr };
}

export async function buildReportCardPdfBuffer(
  detail: ReportCardDetail,
  school: SchoolHeaderInfo
): Promise<Buffer> {
  const { mainQr, annualQr } = await resolveCardQrBuffers(detail);
  return new Promise((resolve, reject) => {
    const doc = createLandscapeDoc(
      `Bulletin scolaire - ${detail.studentLastName} ${detail.studentFirstName} - ${detail.termName}`,
      school.schoolName
    );
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    drawCutDivider(doc);

    if (detail.isFinalTerm && detail.annualSummary) {
      const overflowSubjects = drawReportCardHalf(doc, detail, school, 0, {
        includeMiniChart: false,
        showAnnualHint: true,
        qrBuffer: mainQr,
      });
      const overflowAnnual = drawAnnualSummaryHalf(doc, detail, school, HALF_WIDTH, annualQr) ?? [];
      drawSubjectOverflowPages(doc, detail, school, overflowSubjects, 0);
      drawAnnualOverflowPages(doc, detail, school, overflowAnnual, detail.annualSummary.periods);
    } else {
      const overflowSubjects = drawReportCardHalf(doc, detail, school, 0, {
        includeMiniChart: true,
        qrBuffer: mainQr,
      });
      // Right half intentionally clean blank space for A5 cutting / duplicate printing
      doc
        .fillColor('#94A3B8')
        .font('Helvetica-Oblique')
        .fontSize(7)
        .text(
          'Moitié libre — découpe demi-A4 (148,5 × 210 mm)',
          HALF_WIDTH + 24,
          A4_LANDSCAPE_HEIGHT / 2 - 4,
          { width: HALF_WIDTH - 48, align: 'center' }
        );
      drawSubjectOverflowPages(doc, detail, school, overflowSubjects, 0);
    }

    doc.end();
  });
}

export async function buildBatchReportCardsPdfBuffer(
  details: ReportCardDetail[],
  school: SchoolHeaderInfo
): Promise<Buffer> {
  const qrEntries = await Promise.all(details.map((d) => resolveCardQrBuffers(d)));
  return new Promise((resolve, reject) => {
    const first = details[0];
    const isFinalBatch = Boolean(first?.isFinalTerm && first?.annualSummary);
    const doc = createLandscapeDoc(
      `Bulletins scolaires - ${first?.className ?? 'Classe'} - ${first?.termName ?? ''}`,
      school.schoolName
    );
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    if (isFinalBatch) {
      details.forEach((detail, idx) => {
        if (idx > 0) doc.addPage();
        drawCutDivider(doc);
        const overflowSubjects = drawReportCardHalf(doc, detail, school, 0, {
          includeMiniChart: false,
          showAnnualHint: true,
          qrBuffer: qrEntries[idx].mainQr,
        });
        const overflowAnnual =
          drawAnnualSummaryHalf(doc, detail, school, HALF_WIDTH, qrEntries[idx].annualQr) ?? [];
        drawSubjectOverflowPages(doc, detail, school, overflowSubjects, 0);
        if (detail.annualSummary) {
          drawAnnualOverflowPages(doc, detail, school, overflowAnnual, detail.annualSummary.periods);
        }
      });
    } else {
      // Pair two students side-by-side on each A4 landscape sheet!
      for (let i = 0; i < details.length; i += 2) {
        if (i > 0) doc.addPage();
        drawCutDivider(doc);
        const overflowLeft = drawReportCardHalf(doc, details[i], school, 0, {
          includeMiniChart: true,
          qrBuffer: qrEntries[i].mainQr,
        });
        let overflowRight: ReportCardDetail['subjects'] = [];
        if (details[i + 1]) {
          overflowRight = drawReportCardHalf(doc, details[i + 1], school, HALF_WIDTH, {
            includeMiniChart: true,
            qrBuffer: qrEntries[i + 1].mainQr,
          });
        }
        drawSubjectOverflowPages(doc, details[i], school, overflowLeft, 0);
        if (details[i + 1]) {
          drawSubjectOverflowPages(doc, details[i + 1], school, overflowRight, HALF_WIDTH);
        }
      }
    }

    doc.end();
  });
}
