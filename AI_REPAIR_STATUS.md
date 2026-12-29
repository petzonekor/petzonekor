# AI Repair Status — PetZone ERP

Branch: `ai/petzone-complete-stabilization` (created from master `2337e70`; master untouched; no PR created — requires explicit authorization)
Started: 2026-12-23 · Stabilization completed: 2026-12-29

## Checkpoint 0 — Initial inspection (complete)
- Environment: Node v26.14.0, npm 11.21.3, Git 2.56.1, OpenJDK 17, Android SDK, SQLite DB `apps/server/prisma/petzone.db` with real owner data (preserved).
- Audit inventory: `AI_REPAIR_ISSUES.md` (P0-01..P0-10, P1-01..P1-08, P2-01..P2-04, P3-01..P3-02).
- Backups taken before any schema change:
  - `apps/server/prisma/backups/petzone-pre-repair-20261223-200314.db` (544,768 bytes)
  - `apps/server/prisma/backups/petzone-pre-reminder-dedupe-20261229-105523.db` (602,112 bytes)
  - Backups are gitignored (`.gitignore` updated) to avoid committing business data.

## Checkpoint 1 — Security and owner recovery (complete)
- Additive schema applied via `prisma db execute` + `prisma generate`: `User.tokenVersion`, `User.mfaEnabled`, `SetupLock`, `PasswordResetToken`, `RecoveryCode`, `MfaEnrollment`, `Reminder.dedupeKey`.
- Atomic first-run setup with loopback/`BOOTSTRAP_TOKEN` authorization and 8 one-time hashed recovery codes.
- Email reset tokens (HMAC-SHA256 hashed, 15-minute default TTL, single-use, rate-limited, generic responses, no auto-login, session invalidation, owner notification), offline hashed single-use recovery codes, optional TOTP MFA with AES-256-GCM encrypted secrets, interactive server-side CLI `npm run owner:recover`, second-owner continuity policy.
- RBAC escalation fixes, fail-closed branch scope, authoritative JWT checks, org/branch-scoped catalog and reminder fixes, CORS allowlist (including `null` Origin for Electron), Helmet, body limit, rate limiting, global error hygiene.
- Docs: `docs/OWNER_RECOVERY.md`, `docs/SECURITY.md`; README updated.

## Checkpoint 2 — Financial and inventory integrity (complete)
- Rewritten `billing/billing.module.ts`: transactional FEFO batch allocation with per-batch `StockMovement` and rollback on insufficient batches, guarded advance deduction, atomic `addPayment`, transactional returns with exact batch restock and service-item guard, atomic `voidInvoice` with credit-note protection.
- Org/branch-scoped `clientId` idempotency with 409 on foreign collisions; `SyncLog.clientId` namespaced by `${organizationId}:` (global unique constraint preserved), prefix stripped from `/api/sync/status`.
- GST/money rounding documented (`docs/SECURITY.md`); `round2()` enforced on all server writes.

## Checkpoint 3 — Mobile, desktop, DB/migrations (complete)
- Mobile: `EXPO_PUBLIC_API_URL` + `apps/mobile/.env.example`, in-app URL override, single in-flight `syncOutbox`, branch restore in `finally`, sync error display in Settings.
- Electron: `sandbox: true`, context isolation, navigation lock, `wa.me`/`upi://pay` window-open allowlist, sender-verified IPC, bounded backup/CSV exports.
- Reviewed reversible PostgreSQL migration SQL: `apps/server/prisma/migrations/20261229_owner_recovery_and_dedupe/{migration.sql,down.sql}` (additive; no destructive steps).

## Checkpoint 4 — Tests, CI, docs, delivery (complete)
- Isolated-DB regression suites: `src/recovery.rbac.spec.ts` (6 tests), `src/business.sync.spec.ts` (8 tests), `src/common/gst.spec.ts` (14 tests) — 28 passing, each integration spec creates and deletes its own SQLite DB.
- CI: `.github/workflows/ci.yml`.
- Signed Windows installer re-uploaded to GitHub release `v1.0.0` as `PetZone-ERP-Setup-1.0.0.exe`, replacing the earlier unsigned `84,831,794`-byte asset.
- Desktop first-run setup wizard now displays/copies the 8 one-time owner recovery codes before signing in.
- Live API restarted on port 4000.

## Checkpoint 5 — Fresh start (explicit user request, 2026-12-29)
- User explicitly requested deleting all existing data to start fresh. Verified backup taken first: `apps/server/prisma/backups/petzone-before-fresh-start-20261229-112727.db` (606,208 bytes, SHA-256 match, `PRAGMA integrity_check` = ok, 1 organization / 0 invoices).
- Stopped API, removed `petzone.db`, recreated schema with `npx prisma db push --schema prisma/schema.prisma --skip-generate` and `npx prisma generate`.
- Fresh DB verified: 45 tables, **0 rows total**, `integrity=ok`, all additive tables present (`SetupLock`, `PasswordResetToken`, `RecoveryCode`, `MfaEnrollment`, `Reminder.dedupeKey`).
- API restarted: `/api/health` ok, `/api/setup/status` `initialized:false`, `businessName:null`.
- Rebuilt and reinstalled signed Windows desktop app (`Get-AuthenticodeSignature` = `Valid` for both installer `84,846,888` bytes and installed exe `188,818,752` bytes) so the setup wizard shows the recovery codes.
- Fixed a real tunnel-path bug discovered during verification: Express 5 defines `req.ip` as getter-only, so assigning `req.ip` from `CF-Connecting-IP` threw 500 on tunneled requests. Now shadowed via `Object.defineProperty`; tunneled `/api/setup/status` returns 200.
- Restarted dead Cloudflare quick tunnel; new public URL `https://enhancement-toner-frankfurt-attorneys.trycloudflare.com/api` written to `C:\Users\Admin\Documents\Softwares\PetZone Server URL.txt`.
- Re-ran `npm test` after the fix: 3 files, 28 tests passed; DB still 0 rows.

## Commands and real results
| Phase | Command | Result |
| --- | --- | --- |
| 0 | `git checkout -b ai/petzone-complete-stabilization` | Created from master `2337e70` |
| 1 | `npx prisma db execute` + `npx prisma generate` | Additive schema applied to live DB without data loss |
| 1 | `npm run db:postgres:schema` | PostgreSQL schema generation succeeded |
| 2–3 | `npm run build:server` | `nest build` succeeded (0 errors) |
| 4 | `npm test` | **3 files, 28 tests passed** (`gst.spec.ts` 14, `recovery.rbac.spec.ts` 6, `business.sync.spec.ts` 8) |
| 4 | `npm run build:desktop` | Vite production build succeeded (1675 modules) |
| 4 | `npx tsc --noEmit -p apps/mobile/tsconfig.json` | Passed (0 errors) |
| 4 | Live API checks (PID 3044) | `/api/health` ok; `/api/setup/status` `initialized:true`, `businessName:"Pet Zone"`; `Origin: https://evil.example` → no `Access-Control-Allow-Origin`; `Origin: null` → `null` allowed |
| 4/5 | `Get-AuthenticodeSignature 'apps\desktop\release\PetZone ERP Setup 1.0.0.exe'` | `Valid` |
| 5 | `npx tsc --noEmit -p apps/desktop/tsconfig.json` | Passed (0 errors) |
| 5 | Fresh DB row-count check (`node:sqlite`) | `tables=45 total-rows=0 integrity=ok` |
| 5 | Live API after fresh start (PID 3624) | `/api/health` ok; `/api/setup/status` `initialized:false`, `businessName:null` |
| 4/5 | GitHub release `v1.0.0` asset replacement | `PetZone-ERP-Setup-1.0.0.exe` size `84846888` uploaded successfully |

## External blockers (not resolved by code)
- **SMTP credentials**: not configured on this PC; emailed reset links are untested against a real mail server (local non-production console preview tested in isolated DB). Configure `SMTP_*` in `apps/server/.env`.
- **CA-issued Windows code-signing certificate**: local self-signed PFX is trusted on this PC only; other PCs will show SmartScreen warning until a CA certificate is used.
- **PostgreSQL/Docker**: not installed on this PC; reviewed migration SQL has not been executed locally.
- **Permanent HTTPS tunnel**: Cloudflare quick tunnel URL changes on restart; mobile default remains overridable in Settings.
- **PR to master / auto-deploy**: not performed; requires explicit user authorization.
