/**
 * Brands the packaged executable on machines where electron-builder cannot
 * download/extract winCodeSign (the archive contains macOS symlinks that need a
 * privilege a standard Windows session does not have).
 *
 * When no code-signing certificate is configured (CSC_LINK unset), electron-builder
 * packs the plain Electron binary and this script sets the icon and version resources
 * with the bundled rcedit before the NSIS installer is assembled. When a certificate
 * is supplied, electron-builder edits and signs the executable itself, so this step
 * is skipped to avoid invalidating the Authenticode signature.
 */
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

module.exports = async function afterPack(context) {
  if (process.platform !== 'win32') return;
  if (process.env.CSC_LINK || process.env.CSC_FILE) {
    console.log('[after-pack] code signing enabled; leaving resource editing and signing to electron-builder');
    return;
  }

  const appDir = path.join(__dirname);
  const rcedit = path.join(appDir, 'rcedit.exe');
  const icon = path.join(appDir, 'icon.ico');
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);

  if (!existsSync(rcedit)) {
    console.warn('[after-pack] rcedit.exe not found; skipping executable branding');
    return;
  }
  if (!existsSync(exe)) {
    console.warn(`[after-pack] executable not found at ${exe}`);
    return;
  }

  const version = context.packager.appInfo.version;
  execFileSync(rcedit, [
    exe,
    '--set-icon', icon,
    '--set-file-version', version,
    '--set-product-version', version,
    '--set-version-string', 'CompanyName', 'PetZone',
    '--set-version-string', 'FileDescription', 'PetZone ERP',
    '--set-version-string', 'ProductName', 'PetZone ERP',
    '--set-version-string', 'LegalCopyright', 'PetZone ERP',
    '--set-version-string', 'OriginalFilename', 'PetZone ERP.exe',
  ]);
  console.log(`[after-pack] branded ${path.basename(exe)} with icon and version ${version}`);
};
