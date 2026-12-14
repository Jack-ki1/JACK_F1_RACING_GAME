import React, { useMemo } from 'react';

// GF(256) lookup tables for QR Reed-Solomon ECC (primitive polynomial 0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(ecCount: number): Uint8Array {
  let poly: number[] = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return Uint8Array.from(poly);
}

function computeRsEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Version specs for EC level L (Versions 1..6 single EC block)
const VERSION_SPEC_L: Record<
  number,
  { size: number; dataBytes: number; ecBytes: number; align: number[] }
> = {
  1: { size: 21, dataBytes: 19, ecBytes: 7, align: [] },
  2: { size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  3: { size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  4: { size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
  5: { size: 37, dataBytes: 108, ecBytes: 26, align: [6, 30] },
  6: { size: 41, dataBytes: 136, ecBytes: 18, align: [6, 34] }, // v6-L uses 2 blocks (68+9 each); handle 1-block 1..5 cleanly and v6 if needed
};

function selectVersion(byteLen: number): number {
  for (let v = 1; v <= 5; v++) {
    // 4 bits mode + 8 bits len + data + 4 bits terminator => <= dataBytes*8
    if (byteLen + 2 <= VERSION_SPEC_L[v].dataBytes) return v;
  }
  return 5;
}

function bchFormatInfo(maskId: number): number {
  // EC level L = 01
  const data = (1 << 3) | (maskId & 7);
  let d = data << 10;
  const gen = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((d >> i) & 1) {
      d ^= gen << (i - 10);
    }
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

export function buildQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = selectVersion(bytes.length);
  const spec = VERSION_SPEC_L[version];
  const n = spec.size;

  const usableBytes = Math.min(bytes.length, spec.dataBytes - 2);
  const bitBuf: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bitBuf.push((val >> i) & 1);
    }
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(usableBytes, 8);
  for (let i = 0; i < usableBytes; i++) {
    pushBits(bytes[i], 8);
  }
  const maxBits = spec.dataBytes * 8;
  const term = Math.min(4, maxBits - bitBuf.length);
  for (let i = 0; i < term; i++) bitBuf.push(0);
  while (bitBuf.length % 8 !== 0) bitBuf.push(0);
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bitBuf.length < maxBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const dataWords = new Uint8Array(spec.dataBytes);
  for (let i = 0; i < spec.dataBytes; i++) {
    let w = 0;
    for (let b = 0; b < 8; b++) w = (w << 1) | bitBuf[i * 8 + b];
    dataWords[i] = w;
  }
  const eccWords = computeRsEcc(dataWords, spec.ecBytes);
  const fullStream = new Uint8Array(dataWords.length + eccWords.length);
  fullStream.set(dataWords, 0);
  fullStream.set(eccWords, dataWords.length);

  const modules: boolean[][] = Array.from({ length: n }, () => new Array(n).fill(false));
  const reserved: boolean[][] = Array.from({ length: n }, () => new Array(n).fill(false));

  const placeFinder = (row0: number, col0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = row0 + r;
        const cc = col0 + c;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          modules[rr][cc] = false;
        } else if (r === 0 || r === 6 || c === 0 || c === 6) {
          modules[rr][cc] = true;
        } else if (r >= 2 && r <= 4 && c >= 2 && c <= 4) {
          modules[rr][cc] = true;
        } else {
          modules[rr][cc] = false;
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  if (spec.align.length > 0) {
    const pos = spec.align;
    for (const ar of pos) {
      for (const ac of pos) {
        if ((ar < 9 && ac < 9) || (ar < 9 && ac > n - 9) || (ar > n - 9 && ac < 9)) continue;
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            const rr = ar + r;
            const cc = ac + c;
            reserved[rr][cc] = true;
            modules[rr][cc] =
              Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
          }
        }
      }
    }
  }

  for (let i = 8; i < n - 8; i++) {
    reserved[6][i] = true;
    modules[6][i] = i % 2 === 0;
    reserved[i][6] = true;
    modules[i][6] = i % 2 === 0;
  }

  reserved[4 * version + 9][8] = true;
  modules[4 * version + 9][8] = true;

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = n - 8; i < n; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }

  // Place data bits (mask pattern 0: (r + c) % 2 === 0)
  const maskId = 0;
  let bitIndex = 0;
  const totalBits = fullStream.length * 8;
  let col = n - 1;
  let upward = true;
  while (col > 0) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        let bit = false;
        if (bitIndex < totalBits) {
          const byteVal = fullStream[bitIndex >> 3];
          bit = Boolean((byteVal >> (7 - (bitIndex & 7))) & 1);
          bitIndex++;
        }
        if ((r + c) % 2 === 0) bit = !bit;
        modules[r][c] = bit;
      }
    }
    col -= 2;
    upward = !upward;
  }

  // Write BCH format bits
  const fmt = bchFormatInfo(maskId);
  for (let i = 0; i < 15; i++) {
    const bit = Boolean((fmt >> i) & 1);
    if (i < 6) modules[i][8] = bit;
    else if (i < 8) modules[i + 1][8] = bit;
    else modules[n - 15 + i][8] = bit;

    if (i < 8) modules[8][n - 1 - i] = bit;
    else if (i < 9) modules[8][15 - i] = bit;
    else modules[8][14 - i] = bit;
  }

  return modules;
}

export const PairingQrSvg: React.FC<{
  value: string;
  sizePx?: number;
}> = ({ value, sizePx = 156 }) => {
  const matrix = useMemo(() => buildQrMatrix(value), [value]);
  const n = matrix.length;
  const viewSize = n + 4; // 2-module quiet zone each side

  const rects: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        rects.push(`M${c + 2},${r + 2}h1v1h-1z`);
      }
    }
  }

  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR Code for pairing room ${value}`}
      className="rounded-lg bg-white p-1.5 border border-black/15"
    >
      <rect width={viewSize} height={viewSize} fill="#ffffff" />
      <path d={rects.join('')} fill="#111827" />
    </svg>
  );
};
