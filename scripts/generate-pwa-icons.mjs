import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size, maskableSafeMarginRatio) {
  const buf = Buffer.alloc(size * size * 4);
  const bgR = 20;
  const bgG = 23;
  const bgB = 26;
  const accentR = 220;
  const accentG = 38;
  const accentB = 38;
  const whiteR = 248;
  const whiteG = 250;
  const whiteB = 252;

  const pad = size * maskableSafeMarginRatio;
  const inner = size - pad * 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      let r = bgR;
      let g = bgG;
      let b = bgB;

      // Subtle diagonal background gradient
      const grad = (x + y) / (size * 2);
      r = Math.round(bgR + grad * 10);
      g = Math.round(bgG + grad * 12);
      b = Math.round(bgB + grad * 16);

      const nx = (x - pad) / inner;
      const ny = (y - pad) / inner;

      if (nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1) {
        // Outer crisp track oval ring
        const dx = (nx - 0.5) * 2;
        const dy = (ny - 0.5) * 2;
        const ringDist = Math.abs(Math.hypot(dx * 0.92, dy * 1.15) - 0.72);
        if (ringDist < 0.045) {
          r = 48;
          g = 54;
          b = 64;
        }

        // Stylized JR wing monogram inside safe zone
        const inWingBar = ny >= 0.68 && ny <= 0.75 && nx >= 0.16 && nx <= 0.84;
        const inCrimsonBlade =
          ny >= 0.24 &&
          ny <= 0.44 &&
          nx >= 0.54 - (ny - 0.24) * 0.5 &&
          nx <= 0.86 - (ny - 0.24) * 0.5;
        const inWhiteChevron =
          ny >= 0.24 &&
          ny <= 0.62 &&
          nx >= 0.22 - (ny - 0.24) * 0.18 &&
          nx <= 0.46 - (ny - 0.24) * 0.18;
        const inFoot = ny >= 0.50 && ny <= 0.62 && nx >= 0.32 && nx <= 0.68;

        if (inCrimsonBlade || inWingBar) {
          r = accentR;
          g = accentG;
          b = accentB;
        } else if (inWhiteChevron || inFoot) {
          r = whiteR;
          g = whiteG;
          b = whiteB;
        }
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  return encodePngRgba(size, size, buf);
}

const outDir = path.join(process.cwd(), 'public');
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), renderIcon(192, 0.08));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), renderIcon(512, 0.08));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), renderIcon(512, 0.18));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), renderIcon(180, 0.10));
console.log('[pwa:icons] Generated PNG icons in public/.');
