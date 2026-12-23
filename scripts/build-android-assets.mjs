/**
 * Generates the JS bundle + native assets used by the Android release build.
 *
 * Gradle's Expo CLI integration resolves the entry point from the workspace
 * root in this monorepo, so the bundle is produced here instead and Gradle's
 * createBundleReleaseJsAndAssets task is disabled in apps/mobile/android/app/build.gradle.
 *
 * usage: node scripts/build-android-assets.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mobile = join(root, 'apps', 'mobile');
const entry = join(mobile, 'index.ts');
const bundle = join(mobile, 'android', 'app', 'src', 'main', 'assets', 'index.android.bundle');
const assets = join(mobile, 'android', 'app', 'src', 'main', 'res');

if (!existsSync(entry)) {
  console.error('Missing apps/mobile/index.ts');
  process.exit(1);
}
mkdirSync(dirname(bundle), { recursive: true });
mkdirSync(assets, { recursive: true });

const expoPackage = join(dirname(require.resolve('expo/package.json')), 'package.json');
const expoBin = require.resolve(
  join(dirname(expoPackage), JSON.parse(require('node:fs').readFileSync(expoPackage, 'utf8')).bin.expo),
);

console.log('Bundling Android release assets with Expo CLI…');
execFileSync(
  process.execPath,
  [
    expoBin,
    'export:embed',
    '--entry-file', entry,
    '--platform', 'android',
    '--dev', 'false',
    '--bundle-output', bundle,
    '--assets-dest', assets,
  ],
  { cwd: mobile, stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production' } },
);
console.log(`Wrote ${bundle}`);
