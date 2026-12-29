# AI Repair Issue Register — PetZone ERP

Severity: P0 Critical, P1 High, P2 Medium, P3 Low. Initial findings verified 2026-12-23; resolution statuses verified 2026-12-29 on branch `ai/petzone-complete-stabilization`.

## P0 Critical
| ID | Area | Finding | Status |
| --- | --- | --- | --- |
| P0-01 | Recovery | No password recovery, offline recovery codes, MFA or emergency owner recovery; owner can be permanently locked out | **Fixed** — `auth/recovery.service.ts`, `auth/auth.controller.ts`, `setup/setup.module.ts`, `scripts/owner-recover.mjs`, `docs/OWNER_RECOVERY.md`, 6 recovery/RBAC tests |
| P0-02 | Admin RBAC | `admin.module.ts` `updateUser`: branch manager can set `role: SUPER_ADMIN`; `SUPER_ADMIN` can modify/demote `ORG_OWNER`, create `ORG_OWNER`, change org settings/branches | **Fixed** — owner-only privileged actions, role allowlist, owner reauth, last-owner protection; verified by tests |
| P0-03 | Branch isolation | `common/context.ts` `scopedBranchId()` fails open for branch-bound user with null `branchId`; `resolveBranch()` skips ownership check | **Fixed** — fail-closed scope and authoritative branch checks |
| P0-04 | JWT | `auth/jwt.strategy.ts` trusts stale JWT `branchId` over DB assignment | **Fixed** — role/branch/org/`tokenVersion`/MFA reloaded from DB on every request |
| P0-05 | Setup | `POST /api/setup` public with no bootstrap authorization, no atomic lock, no recovery codes | **Fixed** — loopback or `BOOTSTRAP_TOKEN`, `SetupLock` singleton, 8 hashed one-time recovery codes |
| P0-06 | Catalog scope | `withBranchScope()` applied to branchless models `Product`, `Supplier`, `GroomingPackage` | **Fixed** — scoped only to branch-bearing models in inventory, purchases, grooming |
| P0-07 | Reminders | `openWhatsApp`, `setStatus`, `activity` ignore branch scope; `generate` pulls cross-branch sources | **Fixed** — branch-scoped queries and generation |
| P0-08 | Idempotency | Globally unique `clientId` fields + `SyncLog [clientId, entity]` → cross-tenant collision/info leak; `createInvoice` returned foreign invoice | **Fixed without destructive migration** — `SyncLog.clientId` namespaced `${organizationId}:${clientId}` (stripped in status), invoice/return creation enforces org+branch ownership and returns 409 on foreign collisions; safe sync error strings |
| P0-09 | Billing concurrency | `addPayment` checks balance outside update; `createInvoice` advance check outside transaction | **Fixed** — guarded conditional `updateMany` inside `$transaction`; concurrent payment test passes |
| P0-10 | Backend exposure | `cors: true`, no Helmet, no rate limiting, no body size limit, raw `any` DTOs | **Fixed (core)** — Helmet, CORS allowlist (`null` Origin supported for Electron), 2 MB body limit, 900 req/min/IP limiter, global error filter; DTO typing remains P2-04 |

## P1 High
| ID | Area | Finding | Status |
| --- | --- | --- | --- |
| P1-01 | Stock integrity | `createInvoice` checks stock then decrements; batches may be insufficient with no rollback; only first batch in `StockMovement` | **Fixed** — FEFO batch sufficiency checked before writes inside `$transaction`, one `StockMovement` per batch; insufficient-stock test verifies zero partial writes |
| P1-02 | Returns/void | Return quantity/total checks outside transaction → duplicate returns; restocks service items; loses exact batch quantities | **Fixed** — transactional quantity/total/collision guards, service-item skip, exact consumed-batch restoration via sale movements, void blocked when credit notes exist |
| P1-03 | Reminders | `food_reorder` no dedupe; `tryCreate` dedupe lacks branch and due-date normalization; concurrent `generate` duplicates | **Fixed** — unique `Reminder.dedupeKey` + deterministic org/branch/day key, branch generation lock, concurrency test |
| P1-04 | Mobile | Hardcoded temporary quick-tunnel `DEFAULT_API`; no env-based URL config | **Fixed** — `EXPO_PUBLIC_API_URL` (`.env.example`), in-app Settings override; installed builds keep current tunnel default until overridden |
| P1-05 | Mobile sync | `syncOutbox` no concurrency guard, branch not restored when null/empty, errors hidden | **Fixed** — single in-flight sync promise, `finally` branch restore, last sync errors shown in Settings |
| P1-06 | Electron | `sandbox: false`, arbitrary `https://` window opens, unbounded `app:save-backup` | **Fixed** — sandbox/context isolation, `wa.me`/`upi://pay` allowlist, IPC sender check, 10 MB payload + filename validation |
| P1-07 | Money types | Monetary fields use `Float`; rounding helpers exist but no DB-level integer paise enforcement | **Mitigated & documented** — all server writes and GST math go through `round2()`, guarded transactional balance updates; Float retained to preserve the live SQLite DB without destructive migration; `NUMERIC(12,2)` recommended for new PostgreSQL deployments (`docs/SECURITY.md`) |
| P1-08 | Tokens | No session version / invalidation on password or role change | **Fixed** — `User.tokenVersion` checked by JWT strategy and incremented on password reset/recovery/change, MFA enroll/confirm/disable, CLI recovery |

## P2 Medium
| ID | Area | Finding | Status |
| --- | --- | --- | --- |
| P2-01 | Storage | Desktop localStorage and mobile AsyncStorage store JWT in plaintext | **Mitigated (platform limitation)** — 16-hour JWT expiry, `tokenVersion` invalidation, no credentials in offline outbox payloads |
| P2-02 | Errors | Sync errors persist raw exception text; HTTP errors may leak internals | **Fixed** — `safeSyncError` scrubs paths/SQL/stack traces, `HttpErrorFilter` returns generic 500, query strings stripped from logs |
| P2-03 | Schema | Residual `isDemo` flags on Organization/Invoice/GroomingAppointment/BoardingStay/VetAppointment | **Open (non-security)** — left untouched to avoid destructive schema/data changes on the live DB |
| P2-04 | Validation | Controllers use untyped `@Body() body: any`, no class-validator DTOs | **Open (deferred)** — global `ValidationPipe` plus explicit server-side validation on all critical paths; full DTO migration is a separate refactor |

## P3 Low
| ID | Area | Finding | Status |
| --- | --- | --- | --- |
| P3-01 | CI | No GitHub Actions workflow | **Fixed** — `.github/workflows/ci.yml` (server build + isolated-DB tests + desktop build + mobile typecheck + secret scan) |
| P3-02 | Docs | Owner recovery procedure and rollback docs missing | **Fixed** — `docs/OWNER_RECOVERY.md`, `docs/SECURITY.md`, reversible PostgreSQL migration SQL (`up`/`down`) |
