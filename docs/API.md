# PetZone API

Base URL: `http://<host>:4000/api`

- JSON everywhere.
- `Authorization: Bearer <jwt>` on every endpoint except `POST /auth/login`, `GET /setup/status`, `POST /setup` and `GET /health`.
- Branch-scoped endpoints accept `?branchId=<id>` (and `x-branch-id` header). If omitted the user's branch is used. Head-office owners may pass `branchId=all` on Today, Reports and stock reporting.
- Errors: `{ statusCode, message, error }`. Validation errors return an array in `message`.
- Money is in rupees, rounded to paise. Dates are ISO strings.

## Auth and setup

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/auth/login` | `{ email, password }` → `{ token, user, organization, branches }` |
| GET | `/auth/me` | Refreshes `{ user, organization, branches }` |
| GET | `/setup/status` | `{ needsSetup, demoExists, hasOrganization }` |
| POST | `/setup` | Creates a clean organization + owner + first branch + default services. Demo data stays separate |
| GET | `/health` | Service health |

## Organization, branches, users

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/settings` | `{ organization, branches, counts }` |
| PATCH | `/settings` | Owner only. Business name, GSTIN, state, UPI, GST-inclusive, invoice terms |
| GET | `/settings/audit?page=1` | `{ rows, total, page, take }` |
| GET/POST | `/branches` | List / create (`name` required, `code` auto) |
| PATCH | `/branches/:id` | GSTIN, state, UPI, invoice prefix, address |
| GET/POST | `/users` | List / create (`name`, `email`, `role`, `password` ≥ 8) |
| PATCH | `/users/:id` | Edit, disable, reset password |

## Customers and pets

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/customers?search=&page=1` | `{ rows, total, page, take }`, includes pets |
| POST | `/customers` | Name + 10-digit phone required; duplicate phone rejected |
| GET | `/customers/:id` | Full profile, pets, invoices, packages, loyalty, `stats` |
| PATCH | `/customers/:id` | Profile, consent, membership |
| POST | `/customers/:id/loyalty` | `{ points, type?, notes? }` |
| POST | `/customers/:id/membership` | `{ membership: NONE|SILVER|GOLD|PLATINUM, expiry? }` |
| GET | `/pets?search=` | Pets with owner and counts |
| POST | `/pets` | `{ customerId, name, species, breed?, dob?, weightKg?, allergies?, … }` |
| GET | `/pets/:id` | Health passport: vaccinations, dewormings, medical, appointments, stays, vet visits |
| PATCH | `/pets/:id` | Profile fields |
| GET | `/pets/:id/timeline` | Unified owner/pet timeline |
| POST | `/pets/:id/vaccinations` | `{ vaccine, date, nextDue?, batchNo?, vetName? }` |
| POST | `/pets/:id/dewormings` | `{ product, date, nextDue? }` |

## Billing

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/invoices?from=&to=&status=&search=` | List with items, customer, payments |
| GET | `/invoices/next-number` | Preview the next invoice number |
| GET | `/invoices/outstanding` | Credit invoices with balance |
| GET | `/invoices/parked` / POST `/invoices/parked` / POST `/invoices/parked/:id/delete` | Parked bills |
| POST | `/invoices` | Creates a GST invoice (see payload below) |
| GET | `/invoices/:id` | Invoice + organization + print data |
| POST | `/invoices/:id/payments` | `{ method: cash|upi|card|advance|bank, amount, ref? }` |
| POST | `/invoices/:id/return` | `{ items:[{ invoiceItemId, qty }], reason?, restock?, docType? }` → credit note |
| POST | `/invoices/:id/void` | Authorized void; keeps the document auditable |

Create invoice payload:

```json
{
  "clientId": "optional-unique-id-from-device",
  "customerId": "optional-for-walk-in",
  "type": "retail",
  "items": [
    { "productId": "...", "description": "Royal Canin 3kg", "qty": 1, "unitPrice": 2899, "gstRate": 18, "hsn": "2309", "discount": 0 }
  ],
  "orderDiscount": 0,
  "inclusive": true,
  "payments": [
    { "method": "cash", "amount": 1000 },
    { "method": "upi", "amount": 1899 }
  ],
  "delivery": { "address": "...", "charges": 0 }
}
```

Rules enforced server-side:

- Stock is deducted FIFO inside the same transaction as the invoice; it can only be deducted once per invoice.
- Credit/partial bills require a customer.
- Payments cannot exceed the total.
- Discounts above 15% need a manager/accountant role.
- `clientId` is unique: a repeated submission returns the original invoice with `duplicate: true`.
- The response includes `taxableValue`, `cgst`, `sgst`/`igst`, `roundOff`, `total`, `paid`, `balance`, `amountInWords`, UPI link and print data.

## Inventory and purchasing

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/products?search=&category=&low=1` | Products with branch stock, nearest expiry |
| GET | `/products/categories` | Category list |
| GET | `/products/:id` | Detail |
| POST/PATCH | `/products`, `/products/:id` | Create/update (manager/inventory roles) |
| POST | `/products/:id/adjust` | `{ qty: -n, type: adjustment_out|damage|expired, notes? }` — reductions only |
| POST | `/products/:id/convert` | `{ bagQty, unitsPerBag?, looseProductId?, loosePrice? }` bulk → loose |
| GET | `/stock`, `/stock/expiring`, `/stock/dead` | Stock levels/alerts |
| GET/POST/PATCH | `/suppliers`, `/suppliers/:id` | Supplier master |
| GET | `/purchases?from=&to=` | Purchases with items and payments |
| POST | `/purchases` | `{ supplierId, invoiceNo, date, items:[{ productId, qty, unitCost, gstRate?, batchNo?, expiryDate? }] }` |
| POST | `/purchases/:id/pay` | `{ amount, method, ref? }` |
| POST | `/purchases/:id/return` | `{ items:[{ purchaseItemId, qty }], reason? }` |

## Inter-branch transfers

`GET /transfers`, `GET /transfers/:id`, `POST /transfers`, `POST /transfers/:id/approve`, `/dispatch`, `/receive`, `/cancel`.

Receive body: `{ items: [{ id, receivedQty }] }`. Receiving is the only step that adds stock at the destination.

## Grooming

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH | `/grooming/services`, `/grooming/services/:id` | Service catalogue (price, duration, SAC, GST) |
| GET/POST | `/grooming/packages` | Prepaid packages |
| POST | `/grooming/packages/:id/sell` | `{ customerId, petId?, price?, paid? }` |
| GET | `/grooming/appointments?from=&to=&status=` | Calendar |
| GET | `/grooming/availability?date=` | Groomers, services, taken slots |
| POST | `/grooming/appointments` | `{ customerId, petId, serviceId, date, startTime, groomerId?, consent }` |
| PATCH | `/grooming/appointments/:id` | Reschedule, notes, consent |
| POST | `/grooming/appointments/:id/complete` | `{ price?, discount?, payments?, staffNotes?, feedback?, rating?, usePackage? }` — creates the invoice or deducts a package session |

A groomer cannot be booked twice in an overlapping slot.

## Boarding

| Method | Path | Notes |
| --- | --- | --- |
| GET/POST/PATCH | `/boarding/kennels`, `/boarding/kennels/:id` | Kennels/rooms, capacity, daily rate |
| GET | `/boarding/stays?status=&from=&to=` | Stays |
| GET | `/boarding/occupancy` | `{ occupied, capacity, occupancy, checkInsToday, checkOutsToday }` |
| GET | `/boarding/stays/:id` | Stay with care logs |
| POST | `/boarding/stays` | `{ customerId, petId, kennelId, checkIn, checkOut, dailyRate?, deposit?, consent, vaccinationVerified }` |
| PATCH | `/boarding/stays/:id` | Care plans, consent, vaccination verification, kennel move (overlap checked) |
| POST | `/boarding/stays/:id/check-in` | Requires consent, verified vaccination and a non-expired certificate |
| POST | `/boarding/stays/:id/check-out` | `{ checkOut?, extraCharges?, extraNotes?, depositApplied?, payments? }` → invoice |
| POST | `/boarding/stays/:id/care-logs` | `{ type: food|medication|walk|note, notes, at? }` |

## Veterinary

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/vet/vets` | Veterinarian profiles |
| GET | `/vet/appointments?date=&status=` | Queue/calendar |
| POST | `/vet/appointments` | `{ customerId, petId, vetId?, date, startTime? , isWalkIn?, reason? }` |
| PATCH | `/vet/appointments/:id` | Reschedule/status |
| POST | `/vet/appointments/:id/complete` | `{ consultationFee, gstRate?, payments?, notes? }` → invoice |
| GET | `/vet/pets/:petId/history` | Clinical history |
| GET | `/vet/pets/:petId/vitals` | Weight/temperature series |
| POST/PATCH | `/vet/records`, `/vet/records/:id` | **Veterinarian only** clinical notes, diagnosis, prescription, treatment, lab, follow-up |

The product records decisions; it never diagnoses.

## Reminders

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/reminders/templates` | Templates with placeholders |
| PATCH | `/reminders/templates/:id` | `{ name?, body?, isActive? }` (owner/manager) |
| GET | `/reminders?status=&type=` | Reminder list |
| GET | `/reminders/activity` | Recent activity |
| POST | `/reminders/generate` | Generates vaccination, deworming, birthday and payment follow-ups |
| POST | `/reminders/:id/whatsapp` | Returns `{ url, message, phone, deliveryConfirmed:false, notice }`, marks `opened` |
| POST | `/reminders/:id/status` | `{ status: pending|opened|sent|done|skipped }` |

Consent/opt-out is respected before a WhatsApp URL is produced. Delivery is never auto-marked.

## Today, reports, operations, sync

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/dashboard?date=&branchId=` | Revenue/split/credit/profit, appointments, check-ins, due care, low stock, expiry, reorder, birthdays, reminders |
| GET | `/reports/sales?from=&to=` | Sales summary, by day, payment mix, top items |
| GET | `/reports/gst?from=&to=` | GSTR-ready rate-wise taxable/CGST/SGST/IGST |
| GET | `/reports/pnl?from=&to=` | Revenue, COGS, expenses, profit |
| GET | `/reports/stock` | Cost/retail value, by category, low, expiring, dead stock |
| GET | `/reports/staff?from=&to=` | Staff/service performance |
| GET | `/reports/branches?from=&to=` | Consolidated branch comparison (head office) |
| GET | `/reports/services?from=&to=` | Service revenue |
| GET | `/reports/z-report?date=` | Day-close cash/UPI/card summary |
| GET | `/reports/export?type=sales|gst|stock|staff|expenses&from&to` | CSV download |
| GET/POST | `/expenses` | Expense ledger |
| GET/POST/PATCH | `/deliveries`, `/deliveries/:id` | Delivery/driver tracking |
| GET | `/sync/bootstrap?branchId=` | Full offline snapshot: org, branch, products with stock, customers+pets, services, packages, kennels, staff, templates, pending reminders, recent invoices |
| GET | `/sync/catalogue` | Lighter catalogue snapshot |
| GET | `/sync/status` | Recent sync logs |
| POST | `/sync/invoices` | `{ deviceId, invoices:[{ clientId, branchId, items, payments, … }] }` → per-invoice `synced|duplicate|error` |

## Example

```bash
# Use the owner credentials created in the first-run setup wizard.
TOKEN=$(curl -s -X POST http://localhost:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@yourbusiness.com","password":"your-password"}' | jq -r .token)

curl -s "http://localhost:4000/api/dashboard" -H "Authorization: Bearer $TOKEN" | jq '.revenue'
```
