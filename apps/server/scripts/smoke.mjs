/**
 * End-to-end API smoke test for PetZone ERP.
 *
 * Works with a clean first-run database: if setup has not been completed it
 * creates a throwaway organization, then exercises setup locking, RBAC,
 * GST billing, idempotency, stock, returns, grooming, boarding, veterinary
 * records, reminders, reports, transfers and offline bootstrap data.
 *
 * Run against an existing workspace by setting SMOKE_EMAIL and SMOKE_PASSWORD.
 * Set API_URL to test a different host. Exits non-zero on any failed check.
 */
const BASE = process.env.API_URL || 'http://localhost:4000/api';
const PASSWORD = process.env.SMOKE_PASSWORD || 'Smoke@12345';
const stamp = Date.now().toString(36);
const results = [];
let token = '';
let branchId = '';

const pass = (name, detail = '') => {
  results.push({ ok: true, name, detail });
  console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`);
};
const fail = (name, error) => {
  results.push({ ok: false, name, detail: String(error) });
  console.log(`  FAIL  ${name} — ${error}`);
};
const check = (cond, name, detail) => (cond ? pass(name, detail) : fail(name, detail || 'assertion failed'));

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (options.token !== null) headers.Authorization = `Bearer ${options.token || token}`;
  if (options.branch) headers['x-branch-id'] = options.branch;
  const res = await fetch(`${BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error('API did not start within 60 seconds');
}

const qtyOf = (p) => Number(p?.stock ?? p?.stockQty ?? p?.stockLevels?.[0]?.qty ?? 0);
const rowsOf = (data) => (Array.isArray(data) ? data : data?.rows || []);

async function ensureSetup() {
  const status = await api('/setup/status', { token: null });
  check(status.status === 200, 'Setup status endpoint');
  if (!status.data?.initialized) {
    const email = process.env.SMOKE_EMAIL || `smoke-owner-${stamp}@petzone.test`;
    const created = await api('/setup', {
      method: 'POST',
      token: null,
      body: {
        organizationName: 'Smoke Test Business',
        ownerName: 'Smoke Owner',
        email,
        password: PASSWORD,
        branchName: 'Main Branch',
        branchCode: 'MAIN',
        invoicePrefix: 'SMB',
        gstInclusive: false,
        state: 'Karnataka',
        phone: '9000000000',
        upiId: 'smoke@upi',
      },
    });
    check(created.status === 200 || created.status === 201, 'First-run setup creates a clean workspace', created.data?.message);
    return email;
  }
  if (!process.env.SMOKE_EMAIL) {
    throw new Error('Workspace is already set up. Set SMOKE_EMAIL/SMOKE_PASSWORD for an existing owner account.');
  }
  return process.env.SMOKE_EMAIL;
}

async function main() {
  console.log('PetZone API smoke test\n');
  await waitForServer();
  pass('Server reachable');

  const health = await api('/health', { token: null });
  check(health.status === 200 && health.data?.ok, 'Health endpoint');

  const badLogin = await api('/auth/login', {
    method: 'POST',
    token: null,
    body: { email: 'no-one@invalid.test', password: 'wrong-password' },
  });
  check(badLogin.status === 401, 'Rejects invalid credentials');

  const email = await ensureSetup();
  const login = await api('/auth/login', {
    method: 'POST',
    token: null,
    body: { email, password: PASSWORD },
  });
  check(login.status === 200 || login.status === 201, 'Owner login', login.data?.message);
  token = login.data?.token;
  branchId = login.data?.branches?.[0]?.id;
  check(!!token && !!branchId, 'Token and branch returned', login.data?.organization?.name);

  const setupAgain = await api('/setup', {
    method: 'POST',
    token: null,
    body: { organizationName: 'Another', ownerName: 'Another', email: `another-${stamp}@petzone.test`, password: PASSWORD },
  });
  check(setupAgain.status === 400, 'Setup is locked after first run', setupAgain.data?.message);

  const me = await api('/auth/me');
  check(me.status === 200 && ['ORG_OWNER', 'SUPER_ADMIN'].includes(me.data?.user?.role), 'Current owner profile', me.data?.user?.role);

  const upiSetup = await api(`/branches/${branchId}`, { method: 'PATCH', body: { upiId: 'smoke@upi' } });
  check(upiSetup.status < 300, 'Configure branch UPI for payment links', upiSetup.data?.message);

  const dash = await api(`/dashboard?branchId=${branchId}`);
  check(dash.status === 200 && dash.data?.revenue, 'Today dashboard', `revenue ₹${dash.data?.revenue?.total}`);

  // Create staff used by the RBAC checks. Unique emails keep repeated runs safe.
  const makeUser = async (name, role) =>
    api('/users', {
      method: 'POST',
      body: {
        name,
        email: `smoke-${role.toLowerCase()}-${stamp}@petzone.test`,
        password: PASSWORD,
        role,
        branchId,
      },
    });
  const managerUser = await makeUser('Smoke Manager', 'BRANCH_MANAGER');
  const vetUser = await makeUser('Smoke Vet', 'VETERINARIAN');
  const groomerUser = await makeUser('Smoke Groomer', 'GROOMER');
  check(
    managerUser.status < 300 && vetUser.status < 300 && groomerUser.status < 300,
    'Create manager, clinical and grooming staff',
    managerUser.data?.message || vetUser.data?.message || groomerUser.data?.message,
  );
  const loginStaff = async (email) =>
    api('/auth/login', { method: 'POST', token: null, body: { email, password: PASSWORD } });
  const managerLogin = await loginStaff(managerUser.data?.email);
  const vetLogin = await loginStaff(vetUser.data?.email);
  const groomLogin = await loginStaff(groomerUser.data?.email);
  const managerToken = managerLogin.data?.token;
  const vetToken = vetLogin.data?.token;
  const groomToken = groomLogin.data?.token;
  check(!!managerToken && !!vetToken && !!groomToken, 'Staff logins');

  const vetBilling = await api('/invoices', { token: vetToken });
  const groomVet = await api('/vet/appointments', { token: groomToken });
  check(vetBilling.status === 403, 'Veterinarian cannot open billing');
  check(groomVet.status === 403, 'Groomer cannot open veterinary records');

  const branches = await api('/branches');
  let secondBranch = rowsOf(branches.data).find((b) => b.id !== branchId);
  if (!secondBranch) {
    const created = await api('/branches', {
      method: 'POST',
      body: { name: 'Second Outlet', code: `S${stamp.slice(-4).toUpperCase()}`, city: 'Bengaluru', state: 'Karnataka' },
    });
    check(created.status < 300, 'Create second branch', created.data?.message);
    secondBranch = created.data;
  }
  const managerBranchCheck = await api('/branches', { token: managerToken });
  check(
    managerBranchCheck.status === 200 && rowsOf(managerBranchCheck.data).every((b) => b.id === branchId),
    'Branch-bound role sees only its own outlet',
    `${rowsOf(managerBranchCheck.data).length} branch(es)`,
  );

  // Clean, unique fixture data.
  const phone = `9${String(Date.now()).slice(-9)}`;
  const customer = await api(`/customers?branchId=${branchId}`, {
    method: 'POST',
    body: { name: `Smoke Customer ${stamp}`, phone },
  });
  check(customer.status < 300, 'Create customer', customer.data?.message);
  const pet = await api(`/pets?branchId=${branchId}`, {
    method: 'POST',
    body: { customerId: customer.data?.id, name: 'Smoke Pet', species: 'Dog', breed: 'Labrador' },
  });
  check(pet.status < 300, 'Create pet', pet.data?.message);
  const product = await api(`/products?branchId=${branchId}`, {
    method: 'POST',
    body: {
      name: `Smoke Food ${stamp}`,
      category: 'Dog Food',
      sku: `SMOKE-${stamp.toUpperCase()}`,
      sellingPrice: 500,
      purchasePrice: 300,
      gstRate: 18,
      hsn: '2309',
      unit: 'bag',
      trackStock: true,
      openingStock: 20,
      minStock: 2,
    },
  });
  check(product.status < 300, 'Create tracked product', product.data?.message);
  const productId = product.data?.id;
  const productDetail = await api(`/products/${productId}?branchId=${branchId}`);
  const stockBefore = qtyOf(productDetail.data);

  const otherBranchCustomers = await api(`/customers?branchId=${secondBranch?.id}`, { token });
  check(
    otherBranchCustomers.status === 200 &&
      !rowsOf(otherBranchCustomers.data).some((c) => c.id === customer.data?.id),
    'Explicit branch filter hides another outlet’s customers',
  );

  const next = await api(`/invoices/next-number?branchId=${branchId}`);
  check(next.status === 200 && next.data?.invoiceNo?.includes('/INV/'), 'Invoice number preview', next.data?.invoiceNo);

  const bill = await api(`/invoices?branchId=${branchId}`, {
    method: 'POST',
    body: {
      clientId: `smoke-${stamp}`,
      customerId: customer.data?.id,
      type: 'retail',
      items: [
        { productId, qty: 2, unitPrice: 500, gstRate: 18, hsn: '2309', inclusive: false },
        { description: 'Home delivery handling', qty: 1, unitPrice: 100, gstRate: 18, hsn: '9997', inclusive: false },
      ],
      payments: [
        { method: 'cash', amount: 100 },
        { method: 'upi', amount: 100 },
      ],
    },
  });
  check(bill.status === 200 || bill.status === 201, 'Create GST invoice with split payment', bill.data?.message || bill.data?.invoiceNo);
  const invoiceId = bill.data?.id;
  check(bill.data?.balance > 0 && bill.data?.status === 'partial', 'Partial payment marks bill partially paid', `balance ₹${bill.data?.balance}`);
  check(bill.data?.cgst > 0 && bill.data?.sgst > 0, 'CGST and SGST computed', `₹${bill.data?.cgst} + ₹${bill.data?.sgst}`);
  check(!!bill.data?.amountInWords, 'Amount in words generated');
  check(String(bill.data?.upiLink || '').startsWith('upi://pay'), 'Dynamic UPI link generated');

  const stockAfter = await api(`/products/${productId}?branchId=${branchId}`);
  check(qtyOf(stockAfter.data) === stockBefore - 2, 'Stock deducted exactly once', `${stockBefore} → ${qtyOf(stockAfter.data)}`);

  const duplicate = await api(`/invoices?branchId=${branchId}`, {
    method: 'POST',
    body: {
      clientId: `smoke-${stamp}`,
      customerId: customer.data?.id,
      items: [{ productId, qty: 2, unitPrice: 500, gstRate: 18, inclusive: false }],
      payments: [],
    },
  });
  check(duplicate.status < 300 && duplicate.data?.id === invoiceId, 'Duplicate clientId returns the same invoice (idempotency)');

  const pay = await api(`/invoices/${invoiceId}/payments`, {
    method: 'POST',
    body: { method: 'upi', amount: bill.data?.balance },
  });
  check(pay.status < 300 && pay.data?.balance === 0 && pay.data?.status === 'paid', 'Collect remaining balance', `status ${pay.data?.status}`);

  const invoiceItem = bill.data?.items?.find((i) => i.productId === productId);
  const credit = await api(`/invoices/${invoiceId}/return`, {
    method: 'POST',
    body: { items: [{ invoiceItemId: invoiceItem?.id, qty: 1 }], reason: 'Smoke test return', restock: true },
  });
  check(credit.status < 300 && credit.data?.returnNo?.includes('/CRN/'), 'Credit note with GST', credit.data?.returnNo);
  check(credit.data?.total > 0 && credit.data?.taxableValue > 0, 'Credit note tax computed');
  const stockAfterReturn = await api(`/products/${productId}?branchId=${branchId}`);
  check(qtyOf(stockAfterReturn.data) === stockBefore - 1, 'Return restocks exactly the returned quantity', `${qtyOf(stockAfter.data)} → ${qtyOf(stockAfterReturn.data)}`);

  const services = await api('/grooming/services');
  const serviceId = services.data?.[0]?.id;
  const groomDate = new Date(Date.now() + (60 + Math.floor(Math.random() * 900)) * 86400000).toISOString().slice(0, 10);
  const availability = await api(`/grooming/availability?date=${groomDate}`);
  const groomerId = availability.data?.groomers?.[0]?.id;
  const groomBody = {
    customerId: customer.data?.id,
    petId: pet.data?.id,
    serviceId,
    ...(groomerId ? { groomerId } : {}),
    date: groomDate,
    startTime: `${String(9 + Math.floor(Math.random() * 8)).padStart(2, '0')}:${[0, 15, 30, 45][Math.floor(Math.random() * 4)]}`,
    consent: true,
  };
  const groom1 = await api(`/grooming/appointments?branchId=${branchId}`, { method: 'POST', body: groomBody });
  check(groom1.status < 300, 'Book grooming appointment', groom1.data?.message || groom1.data?.id);
  const groom2 = await api(`/grooming/appointments?branchId=${branchId}`, { method: 'POST', body: groomBody });
  check(groom2.status === 400, 'Prevents groomer double-booking', groom2.data?.message);

  const kennels = await api(`/boarding/kennels?branchId=${branchId}`);
  let kennelId = kennels.data?.[0]?.id;
  if (!kennelId) {
    const created = await api(`/boarding/kennels?branchId=${branchId}`, {
      method: 'POST',
      body: { name: `Smoke Kennel ${stamp}`, type: 'standard', capacity: 1, dailyRate: 800 },
    });
    kennelId = created.data?.id;
    check(created.status < 300, 'Create boarding kennel', created.data?.message);
  }
  const stayOffset = 400 + Math.floor(Math.random() * 3000);
  const stayBody = {
    customerId: customer.data?.id,
    petId: pet.data?.id,
    kennelId,
    checkIn: new Date(Date.now() + stayOffset * 86400000).toISOString(),
    checkOut: new Date(Date.now() + (stayOffset + 3) * 86400000).toISOString(),
    consent: true,
    vaccinationVerified: true,
  };
  const stay1 = await api(`/boarding/stays?branchId=${branchId}`, { method: 'POST', body: stayBody });
  check(stay1.status < 300, 'Reserve boarding stay', stay1.data?.message || stay1.data?.id);
  const stay2 = await api(`/boarding/stays?branchId=${branchId}`, { method: 'POST', body: stayBody });
  check(stay2.status === 400, 'Prevents kennel double-booking', stay2.data?.message);
  const occupancy = await api(`/boarding/occupancy?branchId=${branchId}`);
  check(occupancy.status === 200 && occupancy.data?.capacity > 0, 'Boarding occupancy', `${occupancy.data?.occupied}/${occupancy.data?.capacity}`);

  const vetAppt = await api(`/vet/appointments?branchId=${branchId}`, {
    method: 'POST',
    token: vetToken,
    body: {
      customerId: customer.data?.id,
      petId: pet.data?.id,
      date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      startTime: '11:00',
      type: 'consultation',
      reason: 'Smoke test checkup',
    },
  });
  check(vetAppt.status < 300, 'Veterinarian can create an appointment', vetAppt.data?.message || vetAppt.data?.id);

  const nonVetRecord = await api('/vet/records', {
    token: groomToken,
    method: 'POST',
    body: { petId: pet.data?.id, chiefComplaint: 'Should be blocked' },
  });
  check(nonVetRecord.status === 403, 'Non-veterinarian blocked from clinical records');
  const vetRecord = await api('/vet/records', {
    token: vetToken,
    method: 'POST',
    body: {
      petId: pet.data?.id,
      chiefComplaint: 'Smoke test complaint',
      examination: 'Alert and hydrated',
      diagnosis: 'Smoke test diagnosis',
      prescription: 'Smoke test prescription',
      weightKg: 12.4,
    },
  });
  check(vetRecord.status < 300 && vetRecord.data?.id, 'Veterinarian can append a clinical record', vetRecord.data?.message);
  const history = await api(`/vet/pets/${pet.data?.id}/history`, { token: vetToken });
  check(history.status === 200 && history.data.length > 0, 'Clinical history visible and appended');

  const generated = await api(`/reminders/generate?branchId=${branchId}`, { method: 'POST' });
  check(generated.status < 300, 'Generate reminders from due dates', `${generated.data?.created} created`);
  const reminders = await api(`/reminders?branchId=${branchId}`);
  check(reminders.status === 200 && Array.isArray(reminders.data), 'Reminder list');

  for (const type of ['gst', 'sales', 'pnl', 'z-report']) {
    const report = await api(`/reports/${type}?branchId=${branchId}`);
    check(report.status === 200, `${type} report`, report.data?.message);
  }
  const csvRes = await fetch(`${BASE}/reports/export?type=gst&branchId=${branchId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const csvText = await csvRes.text();
  check(csvRes.ok && csvText.includes('Invoice No'), 'CSV export');

  if (secondBranch?.id) {
    const transfer = await api(`/transfers?branchId=${branchId}`, {
      method: 'POST',
      body: {
        fromBranchId: branchId,
        toBranchId: secondBranch.id,
        items: [{ productId, qty: 1 }],
        notes: `Smoke transfer ${stamp}`,
      },
    });
    check(transfer.status < 300, 'Create inter-branch transfer', transfer.data?.message || transfer.data?.transferNo);
    if (transfer.data?.id) {
      const approve = await api(`/transfers/${transfer.data.id}/approve`, { method: 'POST' });
      const dispatch = await api(`/transfers/${transfer.data.id}/dispatch`, { method: 'POST' });
      const receive = await api(`/transfers/${transfer.data.id}/receive`, { method: 'POST' });
      check(approve.status < 300 && dispatch.status < 300 && receive.status < 300, 'Approve → dispatch → receive transfer');
    }
  }

  const sync = await api(`/sync/bootstrap?branchId=${branchId}`);
  check(sync.status === 200 && sync.data?.products?.length > 0, 'Offline bootstrap data', `${sync.data?.products?.length} products`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('Failures:');
    for (const f of failed) console.log(`  - ${f.name}: ${f.detail}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('\nSmoke test crashed:', e);
  process.exit(1);
});
