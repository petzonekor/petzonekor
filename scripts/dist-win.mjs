/**
 * Builds the Windows NSIS installer.
 *
 * Without signing credentials it uses the packaged rcedit fallback so the build
 * works in a standard (non-elevated) Windows session.
 * With CSC_LINK / CSC_KEY_PASSWORD set to a CA-issued .pfx, electron-builder
 * signs the exe and installer with a timestamp.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const desktopDir = join(rootDir, 'apps/desktop');
const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'));
const signing = !!(process.env.CSC_LINK || process.env.CSC_FILE);

const config = {
  ...pkg.build,
  afterPack: resolve(desktopDir, pkg.build.afterPack),
  win: {
    ...pkg.build.win,
    signAndEditExecutable: signing,
  },
};

const tmpDir = mkdtempSync(join(tmpdir(), 'petzone-dist-'));
const configPath = join(tmpDir, 'electron-builder.json');
writeFileSync(configPath, JSON.stringify(config, null, 2));

try {
  execFileSync('vite build', { cwd: desktopDir, shell: true, stdio: 'inherit' });
  execFileSync('node ../../scripts/prepare-desktop-build.mjs', { cwd: desktopDir, shell: true, stdio: 'inherit' });
  execFileSync(`electron-builder --win nsis --config "${configPath}"`, {
    cwd: desktopDir,
    shell: true,
    stdio: 'inherit',
  });
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
