# Database and data model

Prisma is the single source of truth: [`apps/server/prisma/schema.prisma`](../apps/server/prisma/schema.prisma).
SQLite is used for development, the single-PC install and offline demos; PostgreSQL is generated from
the same file for a central multi-branch deployment.

```
npm run db:push                  # create/update the SQLite schema
npm run db:seed                  # demo organization + demo data
npm run db:postgres:schema       # generate prisma/schema.postgres.prisma
npm run db:studio                # Prisma Studio (development only)
```

---

## 1. Tenancy, branch and identity

Every business row is scoped to an `organizationId`. Operationally scoped rows also carry
`branchId`. Financial documents additionally carry `userId` and `createdAt`, so any invoice,
payment, return, transfer or stock movement can be traced to a person, place and time.

| Model | Purpose |
| --- | --- |
| `Organization` | Tenant. GSTIN, state, UPI id, GST-inclusive flag, invoice terms, `isDemo` |
| `Branch` | Store with GSTIN, state, invoice prefix, UPI id, head-office flag |
| `User` | Staff login, role, branch, hashed password, active flag |
| `AuditLog` | Append-only record of sensitive actions (actor, branch, entity, metadata) |
| `DocumentSequence` | Per-branch, per-fiscal-year counters for invoices and notes |

Roles: `ORG_OWNER`, `SUPER_ADMIN`, `BRANCH_MANAGER`, `CASHIER`, `GROOMER`, `BOARDING_STAFF`,
`VETERINARIAN`, `INVENTORY_MANAGER`, `ACCOUNTANT`.

---

## 2. Customers, pets and clinical data

| Model | Notes |
| --- | --- |
| `Customer` | Owner profile, consent flags, membership tier, loyalty points, advance balance |
| `Pet` | Belongs to a customer; species, breed, DOB, weight, allergies, medical notes |
| `Vaccination` / `Deworming` | Due dates drive reminders; certificates keep batch and vet name |
| `MedicalRecord` | **Veterinarian only.** Chief complaint, diagnosis, prescription, treatment, labs, follow-up |
| `VetAppointment` | Booked or walk-in queue, assigned vet, status, consultation invoice link |
| `LoyaltyTransaction` | Points ledger; membership changes are separate audited events |

Clinical rows are never edited in place by non-vets and never deleted. A correction is a new record.

---

## 3. Catalogue, stock and purchasing

| Model | Notes |
| --- | --- |
| `Product` | SKU, barcode, HSN, GST rate, cost/selling price, min stock, category, pack size |
| `StockLevel` | Quantity per product per branch (`@@unique([productId, branchId])`) |
| `Batch` | Batch number, expiry, quantity, purchase cost — used for FIFO deduction |
| `StockMovement` | Every increase/decrease with type, quantity, cost, actor, reference |
| `Supplier` | Contact and payment terms |
| `Purchase` / `PurchaseItem` | Supplier invoice, GST, batches, payments |
| `PurchaseReturn` | Debit note against a purchase |
| `StockTransfer` / `StockTransferItem` | Inter-branch request → approve → dispatch → receive |

Rules:

- Stock is **only** increased by purchases, purchase-return reversals and received transfers.
- Manual adjustments (`adjustment_out`, `damage`, `expired`) can only reduce stock.
- Sales deduct stock FIFO inside the same database transaction as the invoice.
- `StockMovement` is the stock ledger; reports reconstruct from it, so nothing is ever silently deleted.

---

## 4. Billing

| Model | Notes |
| --- | --- |
| `Invoice` | Number, type, customer, totals, tax split, status, `clientId` (unique), `isDemo` |
| `InvoiceItem` | Description, HSN/SAC, quantity, price, discount, GST rate, tax amounts |
| `Payment` | Cash/UPI/card/advance/bank, amount, reference, timestamp, branch, user |
| `SalesReturn` / `SalesReturnItem` | Credit/debit note with its own number and tax break-up |
| `ParkedBill` | Suspended POS cart, not a financial document |
| `Delivery` | Address, driver, status for delivery orders |

Document numbers: `PREFIX/INV|CRN|DBN/FY/0001`, allocated from `DocumentSequence` inside the invoice
transaction. The fiscal year starts on 1 April.

`Invoice.clientId` is unique. Offline retries with the same `clientId` return the original invoice
(`duplicate: true`) and never deduct stock twice.

Financial corrections are documents, not edits: returns create credit notes, voids keep the original
number and reason, and the audit log records who did it.

---

## 5. Services

| Model | Notes |
| --- | --- |
| `GroomingService` | Price, duration, SAC, GST rate |
| `GroomingAppointment` | Pet, groomer, slot, consent, status, package usage, invoice link |
| `GroomingPackage` / `PackagePurchase` | Prepaid sessions, validity, remaining sessions |
| `BoardingKennel` | Type, capacity, daily rate, active flag |
| `BoardingStay` | Dates, daily rate, deposit, consent, vaccination verified, status |
| `BoardingCareLog` | Food, medication, walk, note entries with timestamps |

Double booking is prevented in application logic: a groomer cannot have overlapping appointments,
and a kennel cannot have overlapping stays. Check-in requires consent plus a verified, non-expired
vaccination. Check-out computes nights × rate + extras, applies the deposit as `advance`, and creates
the invoice once.

---

## 6. Reminders, expenses, sync

| Model | Notes |
| --- | --- |
| `ReminderTemplate` | WhatsApp body with placeholders (`{owner}`, `{pet}`, `{date}`, `{business}` …) |
| `Reminder` | Type (vaccination, deworming, birthday, payment), due date, status, sent/opened timestamps |
| `Expense` | Expense ledger with category, amount, branch, actor |
| `SyncLog` | One row per synchronised client document; drives duplicate detection and status reporting |

`Reminder` status moves `pending → opened → sent/done/skipped`. Opening a `wa.me` link only marks
`opened`; the product never claims delivery without a human confirmation. Consent/opt-out is checked
before a link is produced.

---

## 7. Money representation

Amounts are stored as `Float` rupees and rounded to paise with `round2` at every boundary. This keeps
GST maths identical across the API and both clients and matches how Indian retail bills are printed.

For a bank-grade ledger you may later migrate monetary columns to `Decimal @db.Decimal(12, 2)`:

1. Generate the PostgreSQL schema.
2. Change the money fields in `schema.postgres.prisma` to `Decimal`.
3. Create a migration and a data copy that casts `numeric(12,2)`.
4. Update the shared calculation helpers to use a decimal library.

The current rounding rules are covered by unit tests in `src/common/gst.spec.ts`.

---

## 8. Demo data

`prisma/seed.ts` creates:

- Organization **PawCare Pet Zone (Demo)** with `isDemo = true`
- Branches `PCZ` (Indiranagar, head office) and `PCK` (Koramangala)
- 50 products across 14 categories, 5 suppliers, stock levels and batches
- 20 customers, 30 pets with vaccinations/deworming
- 10 staff/groomers, 5 veterinarians, 2 boarding staff, cashiers and accountants
- Grooming services, packages, kennels, appointments, stays, vet visits
- Purchases, invoices with mixed payment methods, credit balances and reminders

Demo invoices, appointments, stays and clinical records carry `isDemo`. The setup wizard creates a
new organization; demo records are never attached to it. To start clean in development:

```bash
rm apps/server/prisma/petzone.db
npm run setup
```

Never run the reset above against a live database.

---

## 9. Migrations and releases

Development (SQLite):

```bash
npm run db:push        # fast schema sync
```

Production (PostgreSQL):

```bash
npm run db:postgres:schema
npx prisma migrate deploy --schema prisma/schema.postgres.prisma
```

`migrate deploy` is additive and reproducible. Do not use `migrate reset` on production. Keep
`prisma/migrations` under version control once the first migration is created.

---

## 10. Integrity checklist

- One database transaction per invoice: header, items, payments, sequence, stock deduction, movements.
- Unique constraints: invoice `clientId`, stock level per product/branch, document sequence per
  branch/FY/type.
- Every sensitive action writes an `AuditLog` with actor, branch, entity and metadata.
- Financial and medical rows are immutable in practice; corrections are new documents.
- Foreign keys are declared in Prisma, so SQLite and PostgreSQL both enforce them.
- Backups must be verified by restoring into a scratch database (see `docs/DEPLOYMENT.md`).
