# Deployment guide

PetZone ERP has three deployable parts:

```
┌─────────────────────────┐        ┌──────────────────────────┐
│ Windows desktop (Electron)│──────▶│                          │
└─────────────────────────┘  HTTPS  │  NestJS API (central)    │
┌─────────────────────────┐        │  Prisma · PostgreSQL     │
│ Android app (Expo/RN)    │──────▶│  backups · audit logs    │
└─────────────────────────┘        └──────────────────────────┘
```

One API instance and one database serve every branch. Clients are stateless; they keep a local
offline queue and a cached catalogue but never store their own copy of financial history.

---

## 1. Server requirements

| Item | Minimum | Recommended |
| --- | --- | --- |
| OS | Windows 10/11, Ubuntu 22.04 | Ubuntu 24.04 LTS |
| CPU | 2 vCPU | 4 vCPU |
| RAM | 2 GB | 8 GB |
| Disk | 20 GB SSD | 100 GB SSD + daily off-site backup |
| Node.js | 20 LTS | 22 LTS |
| PostgreSQL | 15 | 16 |
| TLS | required for phones outside the LAN | Caddy or Nginx + Let's Encrypt |

The API is a single Node process. It is safe to run one instance; for high availability run behind
a load balancer with sticky sessions disabled (JWT is stateless) and a single PostgreSQL primary.

---

## 2. Environment

Create `apps/server/.env` from `.env.example` and set real values:

```ini
# PostgreSQL for a central multi-branch install
DATABASE_URL="postgresql://petzone:STRONG_PASSWORD@127.0.0.1:5432/petzone?schema=public"

# Generate once: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
JWT_SECRET="64+ random hex characters, never commit this"

PORT=4000
PUBLIC_API_URL="https://api.yourbusiness.in"
```

For a **single-machine shop PC** you may keep SQLite (`file:./petzone.db`) and skip section 3.
That mode is fully offline but has no central reporting across computers.

> Changing `JWT_SECRET` signs out every device. Do it deliberately, e.g. after staff leave.

---

## 3. PostgreSQL (central install)

PostgreSQL is **not required** for local development, and it is not installed on the build machine
used to prepare this repository. The schema generator produces a PostgreSQL schema identical to the
SQLite model:

```bash
cd apps/server
npm run db:postgres:schema          # writes prisma/schema.postgres.prisma

# one-time database + role
sudo -u postgres psql -c "CREATE USER petzone WITH PASSWORD 'STRONG_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE petzone OWNER petzone;"

# create and apply migrations (run from a machine that holds DATABASE_URL)
npx prisma migrate dev --name init --schema prisma/schema.postgres.prisma
npx prisma migrate deploy --schema prisma/schema.postgres.prisma
```

Commit `prisma/migrations/` once generated. On every release run only `migrate deploy` — never
`migrate reset` on a database that has real invoices.

### First-run setup (no demo data)

`prisma/seed.ts` is intentionally a no-op. After the schema is pushed/migrated, start the API and
complete the setup wizard in the desktop app to create the organization, owner account and first
branch. `POST /api/setup` is public only while zero organizations exist and is blocked afterwards.

### Migrating SQLite → PostgreSQL

1. Stop the API and take a SQLite backup (section 6).
2. Apply the PostgreSQL schema and migrations.
3. Run the API once against SQLite and export business data with the desktop **Settings → Data &
   backup → Export snapshot** (JSON).
4. Keep the SQLite file archived. There is intentionally no automatic one-click import of financial
   history across engines; a controlled migration script reviewed by an operator is required.

---

## 4. Run the API as a service

### Linux (systemd)

```ini
# /etc/systemd/system/petzone-api.service
[Unit]
Description=PetZone ERP API
After=network.target postgresql.service

[Service]
Type=simple
User=petzone
WorkingDirectory=/opt/petzone/apps/server
EnvironmentFile=/opt/petzone/apps/server/.env
ExecStart=/usr/bin/node dist/main.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now petzone-api
curl -s http://127.0.0.1:4000/api/health
```

### Windows (NSSM or Task Scheduler)

```powershell
nssm install PetZoneAPI "C:\Program Files\nodejs\node.exe" "C:\petzone\apps\server\dist\main.js"
nssm set PetZoneAPI AppDirectory "C:\petzone\apps\server"
nssm set PetZoneAPI AppEnvironmentExtra "PORT=4000"
nssm start PetZoneAPI
```

Run the service under a dedicated Windows account that owns the app folder, not an administrator
desktop session.

---

## 5. HTTPS

Phones must reach the API over HTTPS in production. Example with Caddy (automatic certificates):

```
api.yourbusiness.in {
    reverse_proxy 127.0.0.1:4000
}
```

Then set the clients:

- **Desktop** → login screen **Server address** `https://api.yourbusiness.in/api`.
- **Mobile** → Settings → API server → `https://api.yourbusiness.in/api`.

CORS is currently open (`cors: true`). Restrict it to your own origins before exposing the API to
the public internet, and keep the API behind the TLS proxy — do not publish port 4000 directly.

### Quick public tunnel on this machine

For the demo build on this Windows PC, a Cloudflare quick tunnel publishes the local API over HTTPS
without a domain or account. It is started by:

```powershell
npm run start:public
# or: C:\Users\Admin\Documents\Softwares\Start PetZone Server.cmd
```

The script starts the API if needed, opens the tunnel, waits for `/api/health` to succeed, and writes
the current URL to:

```text
C:\Users\Admin\Documents\Softwares\PetZone Server URL.txt
```

A shortcut in `shell:startup` runs it after login. The APK shipped here is built with the URL that
was current when it was generated. **Cloudflare quick-tunnel URLs change every time the tunnel is
restarted.** If the app cannot reach the server, read the URL file and enter it in the app’s
**Server address** field.

This is for demos and development only. For production, use a named Cloudflare tunnel, Caddy/Nginx
with your own domain, or a VPN. The JWT secret is randomized in `apps/server/.env`; sessions are
invalidated whenever it changes.

---

## 6. Backups and restore drill

### What to back up

| Item | How |
| --- | --- |
| PostgreSQL database | `pg_dump -Fc -f petzone-$(date +%F).dump petzone` nightly |
| SQLite file (single-PC mode) | copy `apps/server/prisma/petzone.db` while the API is stopped |
| Business snapshot | desktop **Settings → Data & backup → Save backup** (portable JSON) |
| Uploaded photos/documents | object storage or the configured cloud bucket |
| `.env` and deployment config | secrets manager, not git |

Retain 30 daily, 12 weekly and 12 monthly copies, with at least one copy off-site.

### Restore drill (do this quarterly)

```bash
# 1. Stop the API
sudo systemctl stop petzone-api

# 2. Restore into a scratch database and verify counts
createdb petzone_verify
pg_restore -d petzone_verify petzone-2026-12-01.dump
psql petzone_verify -c "select count(*) from \"Invoice\";"
psql petzone_verify -c "select count(*) from \"MedicalRecord\";"

# 3. Only after verification, replace production
sudo -u postgres dropdb petzone_restore_check 2>/dev/null || true
```

There is deliberately **no destructive one-click restore** inside the app. Restoring financial or
medical history is an operator procedure with a verified backup and a written change record.

Before any restore: export the current JSON snapshot, record the reason and operator name in the
audit log, and never delete the old database until the new one has been verified.

---

## 7. Desktop installer

```bash
npm install
npm run icons                 # regenerate build/icon.png if needed
npm run dist:win              # NSIS installer → apps/desktop/release/
```

Artifacts:

```
apps/desktop/release/PetZone ERP Setup 1.0.0.exe     # installer, custom directory
apps/desktop/release/win-unpacked/                   # portable folder
```

The NSIS installer creates a Start-menu entry and desktop shortcut, and allows choosing the install
directory. It installs per machine/user as configured by electron-builder.

**Windows code signing.** Provide a trusted Authenticode code-signing certificate (`.pfx` from a CA)
via environment variables at build time — never commit the certificate or password:

```powershell
$env:CSC_LINK = 'C:\path\to\petzone-code-signing.pfx'
$env:CSC_KEY_PASSWORD = 'your-pfx-password'
npm run dist:win
```

`scripts/dist-win.mjs` detects `CSC_LINK`/`CSC_FILE` and enables `signAndEditExecutable` only for
signed builds; electron-builder then edits the exe resources, signs the application exe and the NSIS
installer/uninstaller with a timestamp, and `build/after-pack.cjs` automatically skips its fallback
`rcedit.exe` branding so the signature stays valid. Without `CSC_LINK`, the build works in a standard
non-elevated Windows session (using `rcedit.exe`), but the installer is unsigned and Windows may show
a SmartScreen warning.

Deployment steps for each counter PC:

1. Run the installer.
2. Launch PetZone ERP and enter the server address on the login screen.
3. Sign in with that branch's staff account.
4. Print a test receipt on the actual 80 mm printer before go-live.

Upgrades: run the newer installer over the old one. Local settings (server address, outbox) live in
the user profile and survive the upgrade. Unsent offline bills remain queued until they sync.

---

## 8. Android release build

### One-time setup

- Install **JDK 17** and the **Android SDK** (platform 35, build-tools 35.0.0).
- The first release build downloads **NDK 26.1.10909125** (React Native 0.76 requirement); accept the
  SDK licences once, or preinstall it with `sdkmanager "ndk;26.1.10909125"`.
- Set `ANDROID_HOME` and add `platform-tools` to `PATH` so `adb` works.
- Generate a signing keystore and keep it out of git:

```bash
keytool -genkeypair -v -keystore petzone-release.keystore \
  -alias petzone -keyalg RSA -keysize 2048 -validity 10000
```

Configure signing in `apps/mobile/android/app/build.gradle` (or `gradle.properties` +
`~/.gradle/gradle.properties`):

```properties
PETZONE_UPLOAD_STORE_FILE=C:/keys/petzone-release.keystore
PETZONE_UPLOAD_KEY_ALIAS=petzone
PETZONE_UPLOAD_STORE_PASSWORD=********
PETZONE_UPLOAD_KEY_PASSWORD=********
```

The APK shipped with this repository was signed with a keystore generated during the build:

```
file:    apps/mobile/android/app/petzone-release.keystore
alias:   petzone
store/key password: PetZone@2026
```

`apps/mobile/android/` is git-ignored, so the key is not committed. Back it up somewhere safe and
replace it with your own key before publishing to the Play Store. Losing the key means you cannot
ship updates for an app already installed from that key.

### Build

```bash
cd apps/mobile
npx expo prebuild --platform android --clean   # generates the native project
cd android
gradlew.bat assembleRelease                    # APK
gradlew.bat bundleRelease                      # AAB for Play Store
```

Outputs:

```
apps/mobile/android/app/build/outputs/apk/release/app-release.apk
apps/mobile/android/app/build/outputs/bundle/release/app-release.aab
```

Install on a test device:

```bash
adb install -r app-release.apk
```

The APK built for this machine defaults to `http://192.168.1.90:4000/api` (the API host LAN IP); the
source default for an emulator is `http://10.0.2.2:4000/api`. On any phone, tap **Server address** on
the login screen — or **Settings → API server** after signing in — if your network uses a different
address. The API listens on `0.0.0.0:4000`, so LAN clients can reach it. Cleartext HTTP is enabled
for LAN installs; use HTTPS for anything that leaves the shop network.

> `expo prebuild` creates the `android/` folder, which is git-ignored. Re-run it after changing
> `app.json` (icons, permissions, package name). Always keep the signing key: Play Store updates
> must be signed with the same key.

### Publishing to Play

1. Upload the `.aab` to the Play Console.
2. Complete the data-safety form: the app handles names, phone numbers, pet medical notes and
   payment references, stored on the operator's own server.
3. Use internal testing first, then staged rollout. Never upload a build that points at a demo
   server.

---

## 9. Upgrade procedure

1. Back up PostgreSQL and note the current release tag.
2. `git fetch && git checkout <tag> && npm ci`.
3. `npm run build:server && npx prisma migrate deploy --schema prisma/schema.postgres.prisma`.
4. Restart the API, confirm `/api/health`, then run `npm run test:smoke` against staging.
5. Deploy the desktop/mobile clients. Older clients keep working during a rolling upgrade because
   the API is additive; check `docs/API.md` for new required fields.

Rollback: redeploy the previous build. Database migrations are forward-only — restore the pre-upgrade
dump only if a migration must be undone, and record the decision.

---

## 10. Troubleshooting

| Symptom | Check |
| --- | --- |
| Phones cannot connect | API process running and bound to `0.0.0.0`, phone on same Wi-Fi/LAN, API base on login/Settings, Windows firewall allowing inbound TCP 4000 on **all profiles** (requires an elevated shell) |
| "API did not respond" on desktop | API service running, server address, `curl <url>/health` |
| Login fails after deploy | `JWT_SECRET` changed (expected re-login) or clock skew |
| Installer build: "cannot compute electron version" | `node node_modules/electron/install.js`; pin the exact Electron version |
| Metro "Cannot find module './lib/source-map-generator'" | corrupted `node_modules`; delete and `npm ci`, avoid parallel installs |
| Expo bundle fails after config change | re-run `npx expo prebuild --clean` |
| Duplicate invoice reported by a client | retry is safe: the server returns the original invoice for the same `clientId` |
| Printer output cut off | choose 80 mm layout and set the printer paper width in the driver |
