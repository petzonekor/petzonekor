/**
 * Draws the PetZone app icon without any external image libraries.
 * A rounded blue tile with a white paw print, written as PNG using zlib.
 *
 * usage: node scripts/make-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 1024;
const BLUE = [37, 99, 235];
const WHITE = [255, 255, 255];

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function roundedRect(x, y, cx, cy, half, radius) {
  const dx = Math.abs(x - cx) - (half - radius);
  const dy = Math.abs(y - cy) - (half - radius);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return 1 - smoothstep(radius - 1.2, radius + 1.2, outside + Math.min(Math.max(dx, dy), 0));
}

function ellipse(x, y, cx, cy, rx, ry, angle = 0) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const px = (x - cx) * cos + (y - cy) * sin;
  const py = -(x - cx) * sin + (y - cy) * cos;
  const d = Math.hypot(px / rx, py / ry);
  return 1 - smoothstep(0.985, 1.015, d);
}

function circle(x, y, cx, cy, r) {
  return 1 - smoothstep(r - 1.2, r + 1.2, Math.hypot(x - cx, y - cy));
}

/** Paw mask in 0..1 space, centred, roughly 62% of the tile. */
function paw(x, y) {
  let m = 0;
  // main pad
  m = Math.max(m, ellipse(x, y, 0, 0.176, 0.205, 0.168, 0));
  // four toes
  m = Math.max(m, circle(x, y, -0.243, -0.118, 0.088));
  m = Math.max(m, circle(x, y, -0.084, -0.207, 0.094));
  m = Math.max(m, circle(x, y, 0.084, -0.207, 0.094));
  m = Math.max(m, circle(x, y, 0.243, -0.118, 0.088));
  return m;
}

function renderIcon({ radius = 0.22, scale = 0.62, tile = true }) {
  const buf = Buffer.alloc(SIZE * SIZE * 4);
  const c = SIZE / 2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const nx = (x - c) / SIZE;
      const ny = (y - c) / SIZE;
      const tileA = tile ? roundedRect(x, y, c, c, SIZE / 2, SIZE * radius) : 0;
      const pawA = paw(nx / scale, ny / scale);
      const i = (y * SIZE + x) * 4;
      if (tile) {
        const shade = 1 - 0.06 * ((ny + 0.5) * 0.5);
        buf[i] = Math.round(BLUE[0] * shade);
        buf[i + 1] = Math.round(BLUE[1] * shade);
        buf[i + 2] = Math.round(BLUE[2] * shade);
        buf[i + 3] = Math.round(tileA * 255);
      } else {
        buf[i] = BLUE[0];
        buf[i + 1] = BLUE[1];
        buf[i + 2] = BLUE[2];
        buf[i + 3] = Math.round(pawA * 255);
      }
      if (tile) {
        // composite white paw over the blue tile
        const a = pawA;
        if (a > 0) {
          buf[i] = Math.round(buf[i] * (1 - a) + WHITE[0] * a);
          buf[i + 1] = Math.round(buf[i + 1] * (1 - a) + WHITE[1] * a);
          buf[i + 2] = Math.round(buf[i + 2] * (1 - a) + WHITE[2] * a);
        }
      }
    }
  }
  return buf;
}

// --- minimal PNG encoder ---------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(rgba, width, height) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function save(path, buffer) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buffer);
  console.log(`wrote ${path} (${(buffer.length / 1024).toFixed(0)} kB)`);
}

const icon = encodePng(renderIcon({ tile: true, scale: 0.62 }), SIZE, SIZE);
save(join(root, 'apps/desktop/build/icon.png'), icon);
save(join(root, 'apps/mobile/assets/icon.png'), icon);
save(join(root, 'apps/mobile/assets/adaptive-icon.png'), encodePng(renderIcon({ tile: true, scale: 0.56 }), SIZE, SIZE));
save(join(root, 'apps/mobile/assets/splash-icon.png'), encodePng(renderIcon({ tile: false }), SIZE, SIZE));
