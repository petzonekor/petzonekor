/**
 * Prepares this Windows machine for an electron-builder run.
 *
 * Two things are needed and neither is guaranteed by a hoisted npm workspace:
 *
 * 1. Electron's binary. `npm install` can skip the postinstall download, and a
 *    later `npm install --production` (run by electron-builder itself) can wipe
 *    `node_modules/electron/dist`. We restore it from the @electron/get cache.
 *
 * 2. A local `apps/desktop/node_modules` directory. electron-builder only skips
 *    its own `npm install --production` step when it sees one. Without it, that
 *    nested install prunes workspace dev dependencies mid-build.
 *
 * usage: node scripts/prepare-desktop-build.mjs
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'node_modules', 'electron');
const distDir = join(electronDir, 'dist');
const exe = join(distDir, 'electron.exe');

if (!existsSync(join(electronDir, 'package.json'))) {
  console.error('Electron is not installed. Run: npm install');
  process.exit(1);
}

const version = JSON.parse(readFileSync(join(electronDir, 'package.json'), 'utf8')).version;

// Make electron-builder skip its nested production install.
mkdirSync(join(root, 'apps', 'desktop', 'node_modules'), { recursive: true });

if (existsSync(exe)) {
  console.log(`Electron ${version} binary already present.`);
} else {
  const cacheRoot = process.env.electron_config_cache || join(process.env.LOCALAPPDATA || '', 'electron', 'Cache');
  let zip = null;
  if (existsSync(cacheRoot)) {
    for (const dir of readdirSync(cacheRoot)) {
      const candidate = join(cacheRoot, dir, `electron-v${version}-win32-x64.zip`);
      if (existsSync(candidate)) {
        zip = candidate;
        break;
      }
    }
  }
  if (!zip) {
    console.log('Electron zip not cached; downloading…');
    const out = execFileSync(
      process.execPath,
      [
        '-e',
        `require(${JSON.stringify(require.resolve('@electron/get'))}).downloadArtifact({version:${JSON.stringify(version)},artifactName:'electron',platform:'win32',arch:'x64'}).then(p=>process.stdout.write(p))`,
      ],
      { cwd: root, encoding: 'utf8' },
    );
    zip = out.trim().split(/\r?\n/).pop();
  }
  console.log(`Extracting ${zip}`);
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${distDir}' -Force`,
  ]);
  writeFileSync(join(electronDir, 'path.txt'), 'electron.exe');
  writeFileSync(join(distDir, 'version'), version);
  console.log(`Electron ${version} restored.`);
}

if (!existsSync(exe)) {
  console.error('Electron binary still missing after preparation.');
  process.exit(1);
}

// The afterPack hook brands the executable with rcedit. electron-builder only
// ships rcedit inside its winCodeSign archive, which cannot be fully extracted
// without symlink privileges, so pull the single exe we need.
const rcedit = join(root, 'apps', 'desktop', 'build', 'rcedit.exe');
if (existsSync(rcedit)) {
  console.log('rcedit already present.');
} else {
  const cacheRoot = join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign');
  const sevenZip = join(root, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe');
  const archive = existsSync(cacheRoot)
    ? readdirSync(cacheRoot).find((name) => name.endsWith('.7z'))
    : null;
  if (!archive || !existsSync(sevenZip)) {
    console.warn('rcedit.exe missing and winCodeSign cache not found; the packaged exe will keep the default Electron icon.');
  } else {
    mkdirSync(dirname(rcedit), { recursive: true });
    execFileSync(sevenZip, [
      'e',
      '-y',
      '-bd',
      join(cacheRoot, archive),
      'rcedit-x64.exe',
      `-o${dirname(rcedit)}`,
    ]);
    const extracted = join(dirname(rcedit), 'rcedit-x64.exe');
    if (existsSync(extracted)) {
      // Rename to the stable name used by the afterPack hook.
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Move-Item -LiteralPath '${extracted}' -Destination '${rcedit}' -Force`,
      ]);
      console.log('rcedit extracted for executable branding.');
    }
  }
}
