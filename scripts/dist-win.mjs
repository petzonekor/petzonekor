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

// Resource editing stays with the bundled rcedit so builds work without elevation;
// when signing is requested, sign-win.ps1 signs the branded exe + installer afterwards.
const config = {
  ...pkg.build,
  afterPack: resolve(desktopDir, pkg.build.afterPack),
  win: {
    ...pkg.build.win,
    signAndEditExecutable: false,
  },
};

const tmpDir = mkdtempSync(join(tmpdir(), 'petzone-dist-'));
const configPath = join(tmpDir, 'electron-builder.json');
writeFileSync(configPath, JSON.stringify(config, null, 2));

try {
  execFileSync('vite build', { cwd: desktopDir, shell: true, stdio: 'inherit' });
  execFileSync('node ../../scripts/prepare-desktop-build.mjs', { cwd: desktopDir, shell: true, stdio: 'inherit' });
  // Keep electron-builder from downloading winCodeSign (its archive needs symlink
  // privileges on Windows); signing is performed afterwards by sign-win.ps1.
  const builderEnv = { ...process.env };
  for (const key of ['CSC_LINK', 'CSC_FILE', 'CSC_KEY_PASSWORD', 'WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD']) {
    delete builderEnv[key];
  }
  const sign = (target) =>
    execFileSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${join(rootDir, 'scripts/sign-win.ps1')}" -Target ${target}`, {
      cwd: rootDir,
      shell: true,
      stdio: 'inherit',
    });

  // Stage 1: package the app folder (branded by after-pack.cjs).
  execFileSync(`electron-builder --win dir --config "${configPath}"`, {
    cwd: desktopDir,
    shell: true,
    stdio: 'inherit',
    env: builderEnv,
  });

  // Stage 2: sign the app exe BEFORE the installer archives it.
  if (signing) sign('unpacked');

  // Stage 3: build the NSIS installer from the already-packaged (signed) app folder.
  // --prepackaged prevents electron-builder from repacking and stripping the exe signature.
  execFileSync(`electron-builder --win nsis --prepackaged "${join(desktopDir, 'release/win-unpacked')}" --config "${configPath}"`, {
    cwd: desktopDir,
    shell: true,
    stdio: 'inherit',
    env: builderEnv,
  });

  // Stage 4: sign the installer/uninstaller itself.
  if (signing) sign('installer');
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
