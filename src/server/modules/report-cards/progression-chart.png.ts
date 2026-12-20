import zlib from 'node:zlib';
import type { ReportCardProgressionPoint } from './report-card.types.ts';

// Minimal 3x5 / 5x7 uppercase+digit bitmap glyphs for crisp dependency-free PNG chart labels
const GLYPHS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '.': ['000', '000', '000', '000', '010'],
  ',': ['000', '000', '000', '010', '100'],
  '-': ['000', '000', '111', '000', '000'],
  '/': ['001', '001', '010', '100', '100'],
  ':': ['000', '010', '000', '010', '000'],
  ' ': ['000', '000', '000', '000', '000'],
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['111', '100', '100', '100', '111'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['111', '100', '101', '101', '111'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '111'],
  K: ['101', '110', '100', '110', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '101', '101', '101'],
  N: ['111', '101', '101', '101', '101'],
  O: ['111', '101', '101', '101', '111'],
  P: ['111', '101', '111', '100', '100'],
  Q: ['111', '101', '101', '111', '001'],
  R: ['110', '101', '110', '101', '101'],
  S: ['111', '100', '111', '001', '111'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '101', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

class PixelCanvas {
  width: number;
  height: number;
  data: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
    this.fillRect(0, 0, width, height, 255, 255, 255, 255);
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, a: number) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    const idx = (iy * this.width + ix) * 4;
    const alpha = Math.max(0, Math.min(1, a / 255));
    const inv = 1 - alpha;
    this.data[idx] = Math.round(r * alpha + this.data[idx] * inv);
    this.data[idx + 1] = Math.round(g * alpha + this.data[idx + 1] * inv);
    this.data[idx + 2] = Math.round(b * alpha + this.data[idx + 2] * inv);
    this.data[idx + 3] = 255;
  }

  fillRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a = 255) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        this.blendPixel(px, py, r, g, b, a);
      }
    }
  }

  drawStrokeRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number) {
    this.fillRect(x, y, w, 1, r, g, b, 255);
    this.fillRect(x, y + h - 1, w, 1, r, g, b, 255);
    this.fillRect(x, y, 1, h, r, g, b, 255);
    this.fillRect(x + w - 1, y, 1, h, r, g, b, 255);
  }

  drawLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r: number,
    g: number,
    b: number,
    thickness = 2,
    dashed = false
  ) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist * 1.5));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const curDist = t * dist;
      if (dashed && Math.floor(curDist / 7) % 2 === 1) continue;
      const cx = x0 + dx * t;
      const cy = y0 + dy * t;
      this.fillCircle(cx, cy, thickness / 2, r, g, b);
    }
  }

  fillCircle(cx: number, cy: number, radius: number, r: number, g: number, b: number) {
    const minX = Math.floor(cx - radius - 1);
    const maxX = Math.ceil(cx + radius + 1);
    const minY = Math.floor(cy - radius - 1);
    const maxY = Math.ceil(cy + radius + 1);
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= radius + 0.5) {
          const cov = d <= radius - 0.5 ? 1 : radius + 0.5 - d;
          this.blendPixel(x, y, r, g, b, Math.round(cov * 255));
        }
      }
    }
  }

  drawText(
    text: string,
    x: number,
    y: number,
    scale: number,
    r: number,
    g: number,
    b: number,
    align: 'left' | 'center' | 'right' = 'left'
  ) {
    const norm = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    const charW = 4 * scale;
    const totalW = norm.length > 0 ? norm.length * charW - scale : 0;
    let startX = x;
    if (align === 'center') startX = x - totalW / 2;
    else if (align === 'right') startX = x - totalW;

    for (let i = 0; i < norm.length; i += 1) {
      const ch = norm[i];
      const glyph = GLYPHS[ch] ?? GLYPHS[' '];
      const gx = startX + i * charW;
      for (let row = 0; row < glyph.length; row += 1) {
        for (let col = 0; col < glyph[row].length; col += 1) {
          if (glyph[row][col] === '1') {
            this.fillRect(gx + col * scale, y + row * scale, scale, scale, r, g, b, 255);
          }
        }
      }
    }
  }

  toPngBuffer(): Buffer {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const rawStride = 1 + this.width * 4;
    const raw = Buffer.alloc(rawStride * this.height);
    for (let y = 0; y < this.height; y += 1) {
      raw[y * rawStride] = 0; // filter type None
      raw.set(
        this.data.subarray(y * this.width * 4, (y + 1) * this.width * 4),
        y * rawStride + 1
      );
    }

    const compressed = zlib.deflateSync(raw);
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    return Buffer.concat([
      signature,
      pngChunk('IHDR', ihdr),
      pngChunk('IDAT', compressed),
      pngChunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

export function renderProgressionChartPng(
  points: ReportCardProgressionPoint[],
  width = 560,
  height = 200
): Buffer {
  const c = new PixelCanvas(width, height);
  // Subtle frame
  c.fillRect(0, 0, width, height, 248, 250, 252, 255);
  c.drawStrokeRect(0, 0, width, height, 203, 213, 225);

  const padLeft = 42;
  const padRight = 22;
  const padTop = 34;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  // Title & Legend
  c.drawText('PROGRESSION (/20)', 14, 12, 2, 15, 23, 42, 'left');
  // Legend right
  c.drawLine(width - 210, 17, width - 190, 17, 67, 56, 202, 2.6, false);
  c.fillCircle(width - 200, 17, 3, 67, 56, 202);
  c.drawText('ELEVE', width - 184, 12, 2, 51, 65, 85, 'left');

  c.drawLine(width - 115, 17, width - 95, 17, 100, 116, 139, 2.2, true);
  c.drawText('NIVEAU', width - 89, 12, 2, 100, 116, 139, 'left');

  const yFor = (val: number) => {
    const clamped = Math.max(0, Math.min(20, val));
    return padTop + plotH - (clamped / 20) * plotH;
  };

  // Gridlines 0, 5, 10, 15, 20
  for (const tick of [0, 5, 10, 15, 20]) {
    const y = yFor(tick);
    if (tick === 10) {
      c.drawLine(padLeft, y, padLeft + plotW, y, 203, 213, 225, 1.4, true);
    } else {
      c.fillRect(padLeft, y, plotW, 1, 226, 232, 240, 255);
    }
    c.drawText(String(tick), padLeft - 8, y - 5, 2, 100, 116, 139, 'right');
  }

  const safePoints = points.length > 0 ? points : [];
  const xFor = (idx: number) => {
    if (safePoints.length <= 1) return padLeft + plotW / 2;
    return padLeft + 26 + (idx / (safePoints.length - 1)) * (plotW - 52);
  };

  // Cohort dashed line
  let prevCohort: { x: number; y: number } | null = null;
  safePoints.forEach((pt, idx) => {
    const x = xFor(idx);
    if (pt.cohortAverage !== null) {
      const y = yFor(pt.cohortAverage);
      if (prevCohort) {
        c.drawLine(prevCohort.x, prevCohort.y, x, y, 100, 116, 139, 2.2, true);
      }
      prevCohort = { x, y };
    }
  });

  // Student solid line
  let prevStu: { x: number; y: number } | null = null;
  safePoints.forEach((pt, idx) => {
    const x = xFor(idx);
    if (pt.studentAverage !== null) {
      const y = yFor(pt.studentAverage);
      if (prevStu) {
        c.drawLine(prevStu.x, prevStu.y, x, y, 67, 56, 202, 2.8, false);
      }
      prevStu = { x, y };
    }
  });

  // Points & labels
  safePoints.forEach((pt, idx) => {
    const x = xFor(idx);
    const bimMatch = pt.termName.match(/bimestre\s*(\d+)/i);
    const shortLabel = bimMatch
      ? `B${bimMatch[1]}`
      : pt.termName
          .replace(/1er\s*/i, 'T1 ')
          .replace(/2e\s*/i, 'T2 ')
          .replace(/3e\s*/i, 'T3 ')
          .replace(/trimestre/i, '')
          .replace(/semestre/i, 'S')
          .replace(/bimestre/i, 'B')
          .trim()
          .slice(0, 10);
    c.drawText(shortLabel || `P${idx + 1}`, x, padTop + plotH + 10, 2, 71, 85, 105, 'center');

    if (pt.cohortAverage !== null) {
      const cy = yFor(pt.cohortAverage);
      c.fillCircle(x, cy, 4, 255, 255, 255);
      c.fillCircle(x, cy, 3, 100, 116, 139);
    }

    if (pt.studentAverage !== null) {
      const sy = yFor(pt.studentAverage);
      c.fillCircle(x, sy, 5, 255, 255, 255);
      c.fillCircle(x, sy, 3.8, 67, 56, 202);
      c.drawText(pt.studentAverage.toFixed(1), x, Math.max(padTop - 2, sy - 16), 2, 67, 56, 202, 'center');
    }
  });

  if (safePoints.length <= 1) {
    c.drawText('PERIODE INITIALE', padLeft + plotW / 2, height - 14, 1.5, 100, 116, 139, 'center');
  }

  return c.toPngBuffer();
}
