# Operations runbook

How to run PetZone ERP day to day without losing money, stock or medical history.

---

## 1. Opening the shop

1. Start the API host (or confirm the central server is reachable).
2. On each counter, launch **PetZone ERP**; the login screen shows the last server address.
3. Sign in with the staff member's own account — never a shared login.
4. Check **Today**:
   - Cash/UPI split looks plausible
   - Credit follow-ups and overdue balances
   - Grooming, boarding and vet appointments for the day
   - Low stock, near-expiry and food reorder signals
   - Vaccination, deworming and birthday reminders
5. Confirm the printer (80 mm) with a test print if the till was powered off.

If the API is unreachable, the app shows **Offline**. Essential selling continues from the cached
catalogue; the queue badge counts bills waiting to sync.

---

## 2. Taking a bill

1. **Quick Bill** → scan barcode or search product, customer or pet.
2. Add services (grooming, boarding, vet consultation), apply a discount, choose payment.
3. Split tenders (cash + UPI + card) or put the balance on credit for a registered owner.
4. Save. The server assigns the invoice number; the screen offers 80 mm / A5 / A4 print and UPI QR.
5. Park a bill (F8) if the customer steps away; parked bills are not financial documents.

Rules the system enforces:

| Rule | Why |
| --- | --- |
| Credit or partial payment requires a customer | Otherwise the balance is uncollectable |
| Cashier discounts capped at 15% | Larger discounts need a manager/accountant login |
| Payments cannot exceed the total | Prevents tender mistakes |
| One stock deduction per invoice | Stock and margin stay truthful |
| Unique `clientId` per device bill | Retries never duplicate invoices |

### Offline bills

A bill taken offline is queued with a `clientId` and shown as *waiting to sync*. When the API is
reachable, open **Settings → Offline queue → Sync now** (mobile) or wait for the queue to drain.
Per-bill results are reported as `synced`, `duplicate` or `error`. An `error` keeps the bill in the
queue for correction — it is never silently dropped.

Never delete the outbox or clear app storage while bills are queued.

---

## 3. Closing the day

1. **Stock & Reports** → day-end (Z) report: cash, UPI, card, invoice count, discounts.
2. Count the drawer and match the cash figure. Record any difference as an expense/note with a reason.
3. **Reports → Sales / GST** → export CSV/PDF for the accountant (GSTR-ready rate-wise tax).
4. Follow up credit balances from **Today → payment follow-ups** or **Reports → outstanding**.
5. Confirm the offline queue is empty on every device.
6. Check low-stock and expiry lists and raise purchases/transfers before the next busy day.

Orders that must not be skipped: credit notes for returns (never edit a paid invoice), purchase
entries for new stock (adjustments cannot add stock), and vaccination entries before a boarding
check-in.

---

## 4. WhatsApp reminders

1. Open the bell icon on mobile or **Today → reminders** on desktop.
2. Choose a reminder; the app builds a `wa.me` link from the approved template and the owner's number.
3. WhatsApp opens with the message pre-filled. Send it yourself.
4. Mark the reminder **done** only after confirming with the owner.

The product never claims delivery on its own. Statuses are `pending → opened → sent/done/skipped`,
and opt-outs stop new links from being generated. Templates support placeholders such as `{owner}`,
`{pet}`, `{date}`, `{amount}` and `{business}` — edit them under Settings/Reminders templates.

---

## 5. Grooming

- Book against a groomer and a service; overlapping slots are rejected.
- Record owner consent before the pet is handled.
- Attach before/after photos where the flow supports it.
- Complete the appointment: the invoice is created and, if a prepaid package is used, exactly one
  session is deducted.
- Feedback and rating stay with the appointment for service quality tracking.

## 6. Boarding

- Reserve a kennel for explicit dates; overlapping stays are rejected.
- Check-in requires signed consent **and** verified, non-expired vaccination records.
- Log food, medication, walks and notes daily.
- Check-out computes nights × rate + extras, applies the deposit, and creates the invoice once.
- Do not move a pet to an occupied kennel; use the move action so the overlap check runs.

## 7. Veterinary

- Front desk books consultations or adds walk-ins to the queue.
- Only a `VETERINARIAN` login can write clinical records: complaint, diagnosis, prescription,
  treatment, labs, follow-up.
- The product records the vet's decisions; it does not diagnose or suggest treatment.
- Vaccination certificates recorded here feed reminders and boarding verification.
- Billing is separate from the clinical record; correcting a record means adding a new entry.

---

## 8. Stock control

| Action | Where | Notes |
| --- | --- | --- |
| Receive stock | Purchases | Only purchases (and received transfers) add stock |
| Return to supplier | Purchase return | Debit note, stock reduces |
| Damage/expiry/shrinkage | Product → Adjust | Reductions only, reason required, audited |
| Bulk → loose | Product → Convert | Creates/moves loose units with linked movements |
| Branch transfer | Transfers | Request → approve → dispatch → receive; stock arrives only on receive |

Physical counts: compare the system quantity with the shelf, investigate differences, then adjust
with a reason. Repeated shrinkage on the same SKU is a process signal, not a data-entry chore.

---

## 9. Users and permissions

- Create one account per person with the least role they need.
- Cashiers: billing, customers, read-only stock.
- Groomers/boarding: their service flows; clinical records remain invisible.
- Inventory: products, purchases, transfers, stock.
- Accounts: reports, expenses, discount overrides.
- Managers: branch operations and approvals.
- Owner/super admin: organization, branches, users, settings.

Disable an account immediately when someone leaves. Changing `JWT_SECRET` invalidates every session
at once; prefer disabling the single user first.

Sensitive actions land in **Settings → Audit log** with actor, branch, entity and timestamp. Review
it weekly for discounts, voids, adjustments and permission changes.

---

## 10. Backups

- Nightly `pg_dump` (or SQLite file copy) plus a portable JSON snapshot from **Settings → Data &
  backup**.
- Keep 30 daily, 12 weekly and 12 monthly copies; one copy off-site.
- Photos/documents live in the configured storage bucket and are backed up separately.
- Test a restore into a scratch database every quarter and record the result.

Full commands: [DEPLOYMENT.md § Backups and restore drill](DEPLOYMENT.md#6-backups-and-restore-drill).

---

## 11. Incident checklist

**Wrong invoice printed**
1. Do not delete it. Issue a credit note/return for the wrong lines.
2. Rebill correctly.
3. Note the reason in the audit log.

**Wrong payment method recorded**
Record the correction as a new payment/refund entry with a reference; never edit history in the
database.

**Duplicate customer or pet**
Merge is not automatic. Move future records to the canonical profile, mark the duplicate inactive
with a note, and keep history intact.

**Suspected stock loss**
Export stock movements for the SKU and date range, check adjustments and transfers, then decide.
Do not overwrite quantities to "make it match".

**Lost phone with a signed-in session**
Disable the user, change the password, and rotate `JWT_SECRET` if the phone had owner rights. Queued
offline bills on that device are lost only if the device is not recovered; export them first if it is.

**Server down at opening**
Switch counters to offline billing from cache. Do not create a second parallel database. When the
API returns, sync before taking new online bills.

---

## 12. Data retention

- Invoices, credit notes, payments and stock movements: retain for the statutory period required by
  GST law (currently 6 years from the due date of the annual return). Never purge them to save space.
- Medical records and vaccination history: retain for the life of the practice relationship; export
  on owner request.
- Audit logs: retain at least 1 year, ideally the same period as financial records.
- Demo data can be deleted once a real organization exists, after exporting anything needed.
