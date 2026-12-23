# PetZone ERP

Multi-branch pet business management for India — retail POS with GST billing, grooming, boarding, veterinary records, CRM, inventory, accounts and WhatsApp reminders. One API serves the Windows desktop counter, Android floor app and head-office reporting.

**Stack:** NestJS 11 + Prisma 6 + SQLite (dev/single machine) / PostgreSQL (central) · Electron 33 + React 18 + TypeScript + Tailwind · Expo SDK 52 + React Native 0.76

---

## What is working

| Area | Status |
| --- | --- |
| API server (auth, server-enforced RBAC, branch context, audit) | Working, 53-check end-to-end smoke suite passes |
| GST billing (CGST/SGST/IGST, inclusive/exclusive, split tenders, credit, returns, idempotency) | Working |
| Desktop app (Electron + React) — role-aware Today, Quick Bill, Customers & Pets, Services, Stock & Reports, Settings | Working, typechecks and builds |
| Mobile app (Expo/React Native) — role-aware Today, Quick Bill, Customers & Pets, Services, Stock, settings/reminders | Working, typechecks and bundles |
| Clean first-run database | Empty by default: the first launch opens the setup wizard to create the business, owner account and first branch. No demo data, users or credentials ship with the product. |
| PostgreSQL central database | Schema generator + initial migration SQL provided; **not executed on this machine** because PostgreSQL/Docker is not installed |
| Windows installer (NSIS) | `apps/desktop/release/PetZone ERP Setup 1.0.0.exe` (unsigned), also copied to `C:\Users\Admin\Documents\Softwares` and installed on this PC |
| Android APK / AAB | `C:\Users\Admin\Documents\Softwares\PetZone ERP.apk` and `PetZone ERP.aab`; signed and linked to the public HTTPS tunnel |

There are **no default logins**. On first launch, the owner creates the organization, owner credentials, branch, GST/contact/invoice details and UPI id from the setup wizard. Setup is blocked once any organization exists.

---

## Quick start (single machine)

Requirements: Node.js 20+, npm 10+.

```bash
cd petzone
npm install
cp .env.example apps/server/.env       # Windows: copy .env.example apps\server\.env
npm run setup                          # prisma db push (no seed; clean first-run DB)
npm run dev:server                     # API on http://localhost:4000/api
npm run dev:desktop                    # Vite + Electron
```

Open the Android app:

```bash
npm run dev:mobile                     # Expo dev server
# press "a" for an emulator, or scan the QR with Expo Go
```

The APK built for this machine defaults to the current public HTTPS tunnel URL (`apps/mobile/src/lib/api.ts`, mirrored in `apps/mobile/app.json`). You can also point any phone at a LAN address or a new tunnel URL by tapping **Server address** on the login screen (also under **Settings** once signed in). The Android emulator can use `http://10.0.2.2:4000/api`.

A public HTTPS endpoint is running via a Cloudflare quick tunnel. Start/recreate it with:

```powershell
npm run start:public
```

It writes the current URL to `C:\Users\Admin\Documents\Softwares\PetZone Server URL.txt`. A Startup
shortcut also launches it. Quick-tunnel URLs change on restart; if the app cannot connect, copy the
new URL into **Server address** on the login screen. See
[DEPLOYMENT.md § Quick public tunnel](docs/DEPLOYMENT.md#quick-public-tunnel-on-this-machine).

The desktop client can keep using `http://localhost:4000/api` on this PC, or the public URL from
the same file on another machine.

---

## Repository layout

```
apps/server     NestJS API, Prisma schema, seed, smoke suite
apps/desktop    Electron main/preload, React renderer, Tailwind UI
apps/mobile     Expo/React Native floor app
docs            API, deployment, database and operations guides
```

### Server modules

`auth`, `setup`, `admin` (org, branches, users, audit), `customers` (+ pets, loyalty, memberships, packages), `inventory` (products, stock levels, batches, adjustments, bulk conversion), `purchases` (+ supplier payments and returns), `transfers` (inter-branch approvals/dispatch/receive), `billing` (invoices, tenders, returns, parked bills, numbering), `grooming`, `boarding`, `vet`, `reminders`, `ops` (expenses, deliveries), `dashboard`, `reports`, `sync`.

---

## Design and behaviour

- **Five main destinations:** Today, Quick Bill, Customers & Pets, Services, Stock & Reports. Notifications and settings are separate header icons, not navigation items.
- **Premium light UI:** `#F8FAFC` canvas, white cards, `#2563EB` primary, traffic-light states (green paid/active, amber due/low, red overdue/expired).
- **Branch-aware:** every financial document carries organization, branch, user and timestamp. Branch GSTIN, state, UPI id and invoice prefix drive tax and numbering.
- **Document numbers:** `PREFIX/INV|CRN|DBN/FY/0001`, allocated per branch and fiscal year inside the invoice transaction.
- **GST:** calculated server-side (`src/common/gst.ts`) and mirrored read-only in the clients. Inclusive prices are back-calculated so the shelf price is the bill total. Amount in words uses the Indian numbering system.
- **Invoices:** 80 mm thermal, A5 and A4 print layouts, UPI QR from branch/business UPI id, tax break-up, payment details. PDF via the print dialog.
- **Clinical records:** only `VETERINARIAN` can create or edit medical records. Staff can book visits, collect fees and read the health passport.
- **Boarding:** overlap check per kennel, consent + vaccination verification gate check-in, deposits held as advance balance, check-out creates the invoice.
- **Grooming:** per-groomer double-booking prevention, consent, package sessions deducted once, completion creates the invoice.
- **Inventory:** FIFO batch deduction, low/expiry/dead-stock alerts, purchases are the only way to add stock (adjustments can only reduce), bulk-to-loose conversion with linked movements.
- **Loyalty:** Silver/Gold/Platinum tiers, points ledger, birthday discounts, prepaid packages.
- **Reminders:** templates with placeholders, consent/opt-out respected, `wa.me` links opened manually. Status becomes `opened`, **never** `delivered`, unless a human confirms.

---

## Offline and sync

The desktop Quick Bill keeps an outbox in `localStorage` (`petzone.outbox.v1`) and the mobile app in AsyncStorage (`petzone.outbox.v1`). Each bill gets a `clientId` before it leaves the device. On reconnect, bills are pushed to `POST /sync/invoices`; the server stores a `SyncLog` per client id and `Invoice.clientId` is unique, so a retry can never create a second invoice or deduct stock twice. Conflict handling keeps the server as source of truth and reports per-bill results (`synced`, `duplicate`, `error`).

Catalogue, customers, services, kennels and pending reminders are cached (`/sync/bootstrap`) so the floor app still sells when Wi-Fi drops.

---

## Roles

`ORG_OWNER`, `SUPER_ADMIN`, `BRANCH_MANAGER`, `CASHIER`, `GROOMER`, `BOARDING_STAFF`, `VETERINARIAN`, `INVENTORY_MANAGER`, `ACCOUNTANT`.

Global JWT guard + role guard; branch managers are scoped to their branch; discounts above 15% require a manager/accountant; clinical records are vet-only; user administration is owner-only.

---

## Tests

```bash
npm test                       # unit tests (GST engine, rounding, words, fiscal year)
npm run test:smoke -w @petzone/server   # 53-check end-to-end API suite (API must be running)
```

The smoke suite covers login/RBAC, dashboard, catalogue, customers/pets, numbering, GST invoice with split payment, partial balance, CGST/SGST, amount in words, UPI link, single stock deduction, idempotent `clientId`, balance collection, credit note + restock, grooming double-booking prevention, boarding, vet RBAC, reminders/WhatsApp, reports, transfers and sync.

---

## Packaging

```bash
npm run dist:win                     # Windows NSIS installer
npm run dist:portable -w @petzone/desktop   # portable folder target
npm run prebuild -w @petzone/mobile  # once: generate the native Android project
npm run build:android                # release APK
npm run build:android:bundle         # release AAB for Play Store
```

Build prerequisites (Electron binary restore, `rcedit`, JDK/SDK/NDK) and signing are documented in
[DEPLOYMENT.md](docs/DEPLOYMENT.md).

Production deployment, PostgreSQL, backups and the mobile release build are covered in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and the daily runbook in [docs/OPERATIONS.md](docs/OPERATIONS.md). Data model and migrations: [docs/DATABASE.md](docs/DATABASE.md). API reference: [docs/API.md](docs/API.md).

---

## GitHub backup and sync

Source of truth: `https://github.com/petzonekor/petzonekor` (`master`). To save and push all local changes in one command:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\sync-github.ps1
```

Git credentials are stored for this Windows user, so pushes need no token entry.

---

## Safety rules baked into the product

- Financial and medical history is never overwritten. Corrections are credit/debit notes, returns or audited edits.
- Every sensitive action writes an audit log with user, branch and timestamp.
- Passwords are hashed with bcrypt; JWTs expire after 16 hours.
- No destructive one-click restore. Database restore is a controlled operator procedure with a verified backup.
- WhatsApp delivery is never claimed without confirmation.
