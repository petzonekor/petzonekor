# PetZone ERP

Multi-branch pet business management for India — GST retail POS, CRM & pets, grooming, boarding, veterinary records, inventory, accounts and WhatsApp reminders. One central API on your Windows PC serves both the **Windows desktop counter** and the **Android floor app**.

**Stack:** NestJS 11 + Prisma 6 + SQLite (single PC) / PostgreSQL (central) · Electron 33 + React 18 + TypeScript + Tailwind · Expo SDK 52 + React Native 0.76

---

## Downloads (published in [GitHub Releases](https://github.com/petzonekor/petzonekor/releases))

| Asset | Use |
| --- | --- |
| `PetZone ERP Setup 1.0.0.exe` | Windows installer (desktop counter app) |
| `PetZone ERP.apk` | Android install — direct sideload on any phone |
| `PetZone ERP.aab` | Android App Bundle — for Play Store upload |

The Android APK/AAB are signed with the project release key. The Windows installer is signed with a locally generated, self-signed Authenticode certificate that is trusted on this PC; on another PC SmartScreen will still warn until a CA-issued code-signing certificate is used (see [DEPLOYMENT.md](docs/DEPLOYMENT.md#windows-code-signing)). On Android allow **Install unknown apps** when prompted.

---

## 1. Start the central server on your Windows PC

Both apps talk to one API running on this PC (`http://localhost:4000/api`) plus a public HTTPS tunnel for Android phones.

**First time on a new PC:**

```powershell
cd C:\Users\Admin\petzone
npm install
copy .env.example apps\server\.env
# Edit apps\server\.env and set JWT_SECRET to a long random string (64+ chars).
# There is no hardcoded fallback secret.
npm run build:server
npm run setup                    # creates the SQLite schema only — NO demo data
```

**Start the API + public HTTPS tunnel:**

```powershell
npm run start:public
```

Or double-click `C:\Users\Admin\Documents\Softwares\Start PetZone Server.cmd` (also wired into the Windows Startup folder). This:
- Starts the API on `127.0.0.1:4000` if it is not running
- Starts `cloudflared` quick tunnel if one is not running
- Waits until the HTTPS URL is reachable and writes it to `C:\Users\Admin\Documents\Softwares\PetZone Server URL.txt`

Check that the API is healthy: open `http://127.0.0.1:4000/api/health` → `{"ok":true,...}`.

> **Quick-tunnel URLs change when cloudflared restarts.** If Android cannot connect, run `Start PetZone Server.cmd`, read the new URL from `PetZone Server URL.txt`, and enter it under **Server address** on the Android login screen (or **Settings** after signing in). For a permanent URL, use a named Cloudflare tunnel on your own domain — see [DEPLOYMENT.md](docs/DEPLOYMENT.md#quick-public-tunnel-on-this-machine).

---

## 2. First-run setup (no demo accounts)

1. Install and open **PetZone ERP** on the Windows PC.
2. The **setup wizard** opens automatically on an empty database. Fill in:
   - **Owner name, Email (login), Password, Confirm password** — these become your permanent owner login (at least 8 characters; use 12+ with mixed case, number and symbol). Save it in a password manager.
   - **Business name, branch name, branch code** (short tag like `MAIN` or `KOR` — used in invoice numbers such as `MAIN/INV/2026-27/0001`), **GSTIN, state, GST-inclusive flag, UPI id, invoice prefix, phone/address**.
3. Setup can be claimed once atomically and is locked permanently afterwards. Localhost setup is allowed; remote setup requires `BOOTSTRAP_TOKEN` configured in `apps/server/.env`. Setup prints **8 one-time offline recovery codes** — copy them into a password manager immediately (they are shown only once and stored only as hashes). There are no preinstalled users, customers, bills or medical records.
4. Sign in with the owner email/password. From **Settings → Users** and **Settings → Branches** you can add staff and outlets.
5. Configure SMTP in `apps/server/.env` for email password reset links and enable TOTP MFA from the owner account. See [OWNER_RECOVERY.md](docs/OWNER_RECOVERY.md) for the full recovery runbook.

### Roles and access (enforced on the server, not just in the UI)

| Role | Access |
| --- | --- |
| `ORG_OWNER` | Everything across all branches: users, branches, org settings, branding, security, reports and financial data |
| `SUPER_ADMIN` | Broad admin access, cannot create owners or org-wide settings |
| `BRANCH_MANAGER` | All operations **within the assigned outlet only** |
| `CASHIER` | Billing, customers/pets, payments, reports for assigned branch |
| `VETERINARIAN` | Clinical records and vet appointments only |
| `GROOMER` | Grooming appointments and services only |
| `BOARDING_STAFF` | Boarding kennels, stays and check-in/out only |
| `INVENTORY_MANAGER` | Stock, purchases, transfers |
| `ACCOUNTANT` | Read-only financials, reports and dashboard |

Clinical records are vet-only; branch managers cannot see other outlets' data; discounts above 15% require manager/accountant approval.

---

## 3. Install and connect the Android app

1. Copy `PetZone ERP.apk` to your phone and install it (allow sideloading).
2. On the login screen check **Server address**: it defaults to the HTTPS tunnel URL bundled at build time. If the PC's tunnel restarted, paste the current URL from `PetZone Server URL.txt` (e.g. `https://xxxx.trycloudflare.com/api`), including `/api`.
3. Sign in with the **same owner or staff account** created on the desktop.
4. Offline billing works when Wi-Fi drops: bills queue in the outbox and sync idempotently on reconnect (never duplicated).

The desktop app on this PC uses `http://localhost:4000/api` by default, so it works even without internet. On another Windows machine, set the API URL to the HTTPS tunnel URL.

---

## 4. Daily operation and backups

- **Database file:** `C:\Users\Admin\petzone\apps\server\prisma\petzone.db`
- **Back up:** stop the API, copy `petzone.db` to a safe location (e.g. dated folder or external drive), then restart. Never restore over a live database without verifying the backup first.
- **Server URL:** `C:\Users\Admin\Documents\Softwares\PetZone Server URL.txt`
- **Startup:** `C:\Users\Admin\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\PetZone Server.lnk`
- **Audit log:** sensitive actions are recorded with actor, branch and timestamp. Financial and medical history is never overwritten — corrections use credit/debit notes, returns or audited edits.

---

## 5. Developer setup, tests and builds

Requirements: Node.js 20+, npm 10+, JDK/SDK/NDK for Android builds.

```bash
npm install
copy .env.example apps\server\.env   # set a real JWT_SECRET
npm run setup                        # prisma db push (no seed)
npm run dev:server                   # API on :4000
npm run dev:desktop                  # Vite + Electron
npm run dev:mobile                   # Expo dev server

npm test                             # GST unit tests + isolated-DB security, recovery, billing, sync tests
npm run test:smoke                   # 53-check end-to-end API suite (API must be running on a clean DB)

npm run build:server                 # compile NestJS API
npm run dist:win                     # Windows NSIS installer (apps/desktop/release)
npm run build:android                # release APK
npm run build:android:bundle         # release AAB
```

See [docs/OWNER_RECOVERY.md](docs/OWNER_RECOVERY.md) for owner recovery and MFA, [docs/SECURITY.md](docs/SECURITY.md) for hardening, money rounding and PostgreSQL migration/rollback, [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for signing, PostgreSQL and backups, [docs/OPERATIONS.md](docs/OPERATIONS.md) for the daily runbook, [docs/DATABASE.md](docs/DATABASE.md) for the data model, and [docs/API.md](docs/API.md) for endpoints.

---

## 6. Features

- **Five main destinations:** Today, Quick Bill, Customers & Pets, Services, Stock & Reports. Notifications and settings are separate header icons. Role-focused views replace these for department staff.
- **Premium light UI:** `#F8FAFC` canvas, white cards, `#2563EB` primary, traffic-light states (green paid/active, amber due/low, red overdue/expired).
- **GST billing:** server-computed CGST/SGST/IGST, inclusive/exclusive pricing, split tenders, credit notes, returns, idempotent `clientId`, 80 mm / A5 / A4 layouts and dynamic UPI QR.
- **Branch-aware documents:** every financial document carries organization, branch, user and timestamp; branch GSTIN, state, UPI id and invoice prefix drive tax and numbering.
- **Grooming:** per-groomer double-booking prevention, consent, package session deduction.
- **Boarding:** kennel overlap check, consent + vaccination gate, deposit as advance balance, check-out creates the invoice.
- **Veterinary:** vet-only clinical records appended to a pet's health passport; history is never overwritten.
- **Inventory:** FIFO batch deduction, low/expiry/dead-stock alerts, purchases add stock, bulk-to-loose conversion with linked movements, inter-branch transfers.
- **CRM & reminders:** Silver/Gold/Platinum loyalty tiers, points ledger, packages, consent-aware `wa.me` reminder links (status becomes `opened`, never `delivered`, unless a human confirms).

---

## 7. GitHub sync and releases

Source of truth: `https://github.com/petzonekor/petzonekor` (`master`). Save and push all local changes with:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\sync-github.ps1
```

Installer and Android binaries are attached to the [v1.0.0 release](https://github.com/petzonekor/petzonekor/releases/tag/v1.0.0). Git credentials are stored for this Windows user, so pushes need no token entry.

---

## Safety rules baked into the product

- Financial and medical history is never overwritten. Corrections are credit/debit notes, returns or audited edits.
- Every sensitive action writes an audit log with user, branch and timestamp.
- Passwords are hashed with bcrypt; JWTs expire after 16 hours.
- No destructive one-click restore. Database restore is a controlled operator procedure with a verified backup.
- WhatsApp delivery is never claimed without confirmation.
