# Security, Financial Integrity & Database Migration Notes

## Server hardening (implemented)

- **CORS allowlist** (`apps/server/src/main.ts`): localhost dev origins, configured `PUBLIC_APP_URL` / `PUBLIC_API_URL` / `VITE_API_URL` / `CORS_ORIGINS`, `capacitor://localhost`, `ionic://localhost`, and `null` (Electron `file://`). Disallowed origins receive **no** `Access-Control-Allow-Origin` header instead of a 500.
- **Helmet** security headers, 2 MB JSON/urlencoded body limit, 900 requests/minute/IP global limiter (uses Cloudflare `CF-Connecting-IP` when the API runs behind a local tunnel), and a global exception filter that never returns stack traces, SQL errors or file paths.
- **Query-string hygiene:** error logs strip query strings so password reset tokens are never written to logs. Email delivery errors do not log raw SMTP error details in production.
- **Authorization is authoritative on the server:** `JwtAuthGuard` / `JwtStrategy` reload role, branch and organization from the database on every request and check `tokenVersion` and MFA state. Branch-bound staff fail closed when `branchId` is missing. `x-branch-id` headers that disagree with the account's branch are rejected (403).
- **First-run setup** requires loopback or a matching `x-bootstrap-token` (`BOOTSTRAP_TOKEN`), and is claimed once atomically via the `SetupLock` singleton row. Setup is locked permanently once an organization exists.
- **Offline idempotency:** `SyncLog.clientId` is globally unique in the existing SQLite schema, so it is stored namespaced as `${organizationId}:${clientId}` and stripped in `/api/sync/status` responses. `createInvoice` / `createReturn` never return another organization's or branch's document on a `clientId` collision (409 Conflict instead).
- **Reminders:** deterministic `${organizationId}|${branchId}|${type}|...|YYYY-MM-DD` `dedupeKey` with a unique index; generation and all reminder actions are branch-scoped.
- **Electron (`apps/desktop/electron/main.js`):** `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, navigation locked to local app/dev URLs, `setWindowOpenHandler` allowlists only `https://wa.me/*` and `upi://pay*`, IPC handlers verify the main window sender, and backup/CSV payloads are bounded to 10 MB with filename validation.
- **Mobile (`apps/mobile/src/lib/api.ts`):** `EXPO_PUBLIC_API_URL` build-time configuration (see `apps/mobile/.env.example`) plus in-app **Settings → API SERVER** override; single in-flight `syncOutbox` guard; active branch always restored in `finally`; last sync errors surfaced in Settings.

## GST and money rounding (P1-07)

`apps/server/src/common/gst.ts` is the single authoritative calculation engine:

- All line amounts (`gross`, `discount`, `taxableValue`, `cgst`, `sgst`, `igst`, `total`) are rounded to **paise** with `round2()`; CGST/SGST split uses `cgst = round2(gst / 2)` and `sgst = round2(gst - cgst)` so the two halves always sum to the exact tax amount (no 1-paise loss).
- GST-inclusive prices are back-calculated so the printed line total equals the shelf price. Inter-state sales use IGST only.
- Order-level discounts scale taxable/tax components proportionally; the invoice grand total is rounded to the nearest rupee with the difference recorded in `roundOff`.
- All server-side writes (payments, advances, credit balances, returns) pass through `round2()` and perform balance checks inside Prisma transactions with guarded conditional updates (`updateMany` with `balance >= amount`).

**Known limitation:** monetary columns remain `Float` in the live SQLite database to preserve existing business data without destructive migrations. For new PostgreSQL deployments, `NUMERIC(12,2)` (mapped to Prisma `Decimal`) is the recommended target; converting existing `Float` columns requires an audited, verified backup and explicit operator approval, so it is deliberately **not** part of the additive migration.

## PostgreSQL migration (reviewed SQL, not locally executed)

Files:
- `apps/server/prisma/migrations/20261229_owner_recovery_and_dedupe/migration.sql` (forward, additive)
- `apps/server/prisma/migrations/20261229_owner_recovery_and_dedupe/down.sql` (reversible rollback)

What it adds: `User.tokenVersion`, `User.mfaEnabled`, `SetupLock`, `PasswordResetToken`, `RecoveryCode`, `MfaEnrollment`, `Reminder.dedupeKey` plus unique index. No existing table, column, index or unique constraint is dropped. It backfills `SetupLock` for already-initialized databases.

**Important:** PostgreSQL/Docker are not installed on the development PC, so this SQL has been reviewed but **not executed** locally. Procedure for a real PostgreSQL deployment:

1. Take and verify a full logical backup (`pg_dump`) of the target database.
2. Generate the PostgreSQL Prisma schema with `npm run db:postgres:schema -w @petzone/server` and review drift with `npx prisma migrate diff`.
3. Apply `migration.sql` inside a transaction to staging first; run `npm test` with `DATABASE_URL` pointing to staging.
4. Apply to production during a maintenance window. If a problem occurs, restore from the verified backup or apply `down.sql` (which only drops objects created by the forward migration).

## External blockers (require operator action)

| Area | Requirement | Status |
| --- | --- | --- |
| Email reset delivery | Verified SMTP credentials and `SMTP_FROM` in `apps/server/.env` | Not configured on this PC; local console preview only in non-production |
| Windows trust on other PCs | CA-issued Authenticode code-signing certificate | Local self-signed PFX trusted on this PC only; SmartScreen will warn elsewhere |
| Permanent API URL | Named Cloudflare tunnel on your own domain | Quick tunnel URL changes on restart; mobile default is overridable in Settings |
| PostgreSQL execution | PostgreSQL server / Docker | Not installed on this PC; migration SQL reviewed only |

## Builds and tests

```powershell
npm test                  # builds server, runs 28 isolated-DB + GST tests
npm run build:server
npm run build:desktop
npx tsc --noEmit -p apps/mobile/tsconfig.json
```

`.github/workflows/ci.yml` runs all of the above on every non-master push and PR to master. `npm run test:smoke` is a separate 53-check end-to-end suite that expects the API running on a clean first-run database; it is intentionally not part of CI.
