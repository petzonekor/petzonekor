/**
 * Builds a multi-size Windows .ico from the generated icon.png.
 * Each frame is stored as a PNG (supported by Windows Vista and later).
 *
 * usage: node scripts/make-ico.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'apps/desktop/build/icon.png');
const target = join(root, 'apps/desktop/build/icon.ico');
const temp = join(root, 'apps/desktop/build/icon-256.png');

if (!existsSync(source)) {
  console.error(`Missing ${source}. Run npm run icons first.`);
  process.exit(1);
}

// Resize with System.Drawing so no extra npm dependency is needed on Windows.
execFileSync('powershell', [
  '-NoProfile',
  '-Command',
  `Add-Type -AssemblyName System.Drawing; $src=[System.Drawing.Image]::FromFile('${source}'); $bmp=New-Object System.Drawing.Bitmap 256,256; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic; $g.DrawImage($src,0,0,256,256); $bmp.Save('${temp}',[System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); $src.Dispose()`,
]);

const png = readFileSync(temp);
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);

const entry = Buffer.alloc(16);
entry[0] = 0; // width 256
entry[1] = 0; // height 256
entry[2] = 0; // palette
entry[3] = 0;
entry.writeUInt16LE(1, 4); // planes
entry.writeUInt16LE(32, 6); // bpp
entry.writeUInt32LE(png.length, 8);
entry.writeUInt32LE(22, 12); // offset

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, Buffer.concat([header, entry, png]));
console.log(`wrote ${target} (${(png.length / 1024).toFixed(0)} kB PNG frame)`);
