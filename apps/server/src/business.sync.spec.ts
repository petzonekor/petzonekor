import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { createTestHarness, type TestHarness } from './test-harness';

describe('Billing, stock, reminders and offline sync (isolated DB)', () => {
  let h: TestHarness;
  let product: any;
  let productId: string;
  let serviceId: string;
  let batchA: string;
  let batchB: string;
  let customerId: string;

  const auth = () => ({ Authorization: `Bearer ${h.ownerToken}` });

  beforeAll(async () => {
    h = await createTestHarness();
    product = await h.prisma.product.create({
      data: {
        organizationId: h.orgId, name: 'Pedigree Adult 3kg', sku: 'PED-3KG',
        category: 'Food', purchasePrice: 500, sellingPrice: 800, gstRate: 18,
      },
    });
    productId = product.id;
    const service = await h.prisma.product.create({
      data: {
        organizationId: h.orgId, name: 'Grooming Session', sku: 'SRV-GROOM',
        category: 'Service', sellingPrice: 600, gstRate: 18, isService: true,
      },
    });
    serviceId = service.id;
    const batch1 = await h.prisma.batch.create({
      data: {
        productId, branchId: h.branchId, batchNo: 'BATCH-A', qty: 3,
        expiryDate: new Date('2027-01-31T00:00:00Z'), purchasePrice: 500,
      },
    });
    const batch2 = await h.prisma.batch.create({
      data: {
        productId, branchId: h.branchId, batchNo: 'BATCH-B', qty: 2,
        expiryDate: new Date('2027-06-30T00:00:00Z'), purchasePrice: 510,
      },
    });
    batchA = batch1.id;
    batchB = batch2.id;
    await h.prisma.stockLevel.create({
      data: { productId, branchId: h.branchId, qty: 5, minStock: 2 },
    });
    const customer = await h.prisma.customer.create({
      data: {
        organizationId: h.orgId, branchId: h.branchId, name: 'Ananya', phone: '9876543210',
        state: 'Karnataka', advanceBalance: 200, consentWhatsapp: true,
      },
    });
    customerId = customer.id;
  });

  // Keep stock/batch fixtures deterministic and independent of test order.
  beforeEach(async () => {
    await h.prisma.stockMovement.deleteMany({ where: { productId } });
    await h.prisma.batch.update({ where: { id: batchA }, data: { qty: 3 } });
    await h.prisma.batch.update({ where: { id: batchB }, data: { qty: 2 } });
    await h.prisma.stockLevel.upsert({
      where: { productId_branchId: { productId, branchId: h.branchId } },
      create: { productId, branchId: h.branchId, qty: 5, minStock: 2 },
      update: { qty: 5 },
    });
  });

  afterAll(async () => {
    await h?.cleanup();
  });

  it('rejects a sale when batches cannot cover the stock level without partial writes', async () => {
    // Batch total (5) is enough, stock level says 10 -> must reject atomically.
    await h.prisma.stockLevel.update({
      where: { productId_branchId: { productId, branchId: h.branchId } },
      data: { qty: 10 },
    });
    const res = await h.http.post('/api/invoices').set(auth()).send({
      clientId: 'insufficient-batch-test',
      items: [{ productId, qty: 6, unitPrice: 800, gstRate: 18 }],
      payments: [{ method: 'cash', amount: 5664 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Insufficient stock');
    expect(await h.prisma.invoice.count({ where: { clientId: 'insufficient-batch-test' } })).toBe(0);
    expect(await h.prisma.stockMovement.count({ where: { refType: 'invoice' } })).toBe(0);
    expect((await h.prisma.stockLevel.findUnique({
      where: { productId_branchId: { productId, branchId: h.branchId } },
    }))!.qty).toBe(10);
    await h.prisma.stockLevel.update({
      where: { productId_branchId: { productId, branchId: h.branchId } },
      data: { qty: 5 },
    });
  });

  it('allocates FEFO batches, records every batch movement, and deduplicates offline clientId', async () => {
    const payload = {
      clientId: 'offline-bill-001',
      customerId,
      items: [
        { productId, qty: 4, unitPrice: 800, gstRate: 18 },
        { productId: serviceId, qty: 1, unitPrice: 600, gstRate: 18 },
      ],
      payments: [{ method: 'cash', amount: 1000 }, { method: 'advance', amount: 200 }],
    };
    const res = await h.http.post('/api/invoices').set(auth()).send(payload);
    expect(res.status).toBe(201);
    const inv = res.body;
    expect(inv.duplicate).toBeUndefined();
    expect(inv.paid).toBe(1200);
    expect(inv.total).toBeGreaterThan(1200);
    expect(inv.balance).toBeCloseTo(Number((inv.total - 1200).toFixed(2)), 2);

    // Retry with same clientId returns the exact same invoice without deducting stock again.
    const retry = await h.http.post('/api/invoices').set(auth()).send(payload);
    expect(retry.status).toBe(201);
    expect(retry.body.id).toBe(inv.id);
    expect(retry.body.duplicate).toBe(true);

    expect((await h.prisma.batch.findUnique({ where: { id: batchA } }))!.qty).toBe(0);
    expect((await h.prisma.batch.findUnique({ where: { id: batchB } }))!.qty).toBe(1);
    expect((await h.prisma.stockLevel.findUnique({
      where: { productId_branchId: { productId, branchId: h.branchId } },
    }))!.qty).toBe(1);
    expect((await h.prisma.customer.findUnique({ where: { id: customerId } }))!.advanceBalance).toBe(0);

    const moves = await h.prisma.stockMovement.findMany({
      where: { refType: 'invoice', refId: inv.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(moves).toHaveLength(2);
    expect(moves.map((m) => [m.batchId, m.qty])).toEqual([[batchA, -3], [batchB, -1]]);
  });

  it('rejects overpayment and never allows concurrent payments to exceed the balance', async () => {
    const inv = await h.prisma.invoice.create({
      data: {
        organizationId: h.orgId, branchId: h.branchId, invoiceNo: 'TST/INV/CONC/0001',
        fy: '2026-27', customerId, date: new Date(), subtotal: 1000, taxableValue: 1000,
        cgst: 90, sgst: 90, total: 1180, paid: 0, balance: 1180, status: 'unpaid',
      },
    });
    const tooMuch = await h.http.post(`/api/invoices/${inv.id}/payments`).set(auth())
      .send({ method: 'cash', amount: 1181 });
    expect(tooMuch.status).toBe(400);

    // Two concurrent payments of 800 each: only one can succeed.
    const results = await Promise.allSettled([
      h.http.post(`/api/invoices/${inv.id}/payments`).set(auth()).send({ method: 'cash', amount: 800 }),
      h.http.post(`/api/invoices/${inv.id}/payments`).set(auth()).send({ method: 'upi', amount: 800 }),
    ]);
    const statuses = results.map((r) => (r.status === 'fulfilled' ? r.value.status : 'rejected'));
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 400 || s === 409)).toHaveLength(1);
    const after = await h.prisma.invoice.findUnique({ where: { id: inv.id } });
    expect(after!.paid).toBe(800);
    expect(after!.balance).toBe(380);
  });

  it('restores exact batches on return, rejects excess returns, never restocks services, and blocks voiding after credit notes', async () => {
    const inv = await h.http.post('/api/invoices').set(auth()).send({
      clientId: 'return-test-001',
      customerId,
      items: [
        { productId, qty: 2, unitPrice: 800, gstRate: 18 },
        { productId: serviceId, qty: 1, unitPrice: 600, gstRate: 18 },
      ],
      payments: [{ method: 'cash', amount: 2596 }],
    });
    expect(inv.status).toBe(201);
    expect(inv.body.balance).toBe(0);
    const invoiceId = inv.body.id;
    const foodLine = inv.body.items.find((i: any) => i.productId === productId);
    const serviceLine = inv.body.items.find((i: any) => i.productId === serviceId);

    const levelBefore = (await h.prisma.stockLevel.findUnique({
      where: { productId_branchId: { productId, branchId: h.branchId } },
    }))!.qty;

    // Return more than sold -> rejected.
    const excess = await h.http.post(`/api/invoices/${invoiceId}/return`).set(auth())
      .send({ items: [{ invoiceItemId: foodLine.id, qty: 3 }] });
    expect(excess.status).toBe(400);

    const ret = await h.http.post(`/api/invoices/${invoiceId}/return`).set(auth()).send({
      clientId: 'return-client-001',
      items: [
        { invoiceItemId: foodLine.id, qty: 2 },
        { invoiceItemId: serviceLine.id, qty: 1 },
      ],
    });
    expect(ret.status).toBe(201);
    expect(ret.body.refundDue).toBeGreaterThan(0);

    // Duplicate clientId returns the same credit note without restocking again.
    const dup = await h.http.post(`/api/invoices/${invoiceId}/return`).set(auth()).send({
      clientId: 'return-client-001',
      items: [{ invoiceItemId: foodLine.id, qty: 2 }],
    });
    expect(dup.body.duplicate).toBe(true);
    expect(dup.body.id).toBe(ret.body.id);

    // Exact consumed batch quantities restored (FEFO took 2 from batchA; batchB untouched).
    expect((await h.prisma.batch.findUnique({ where: { id: batchA } }))!.qty).toBe(3);
    expect((await h.prisma.batch.findUnique({ where: { id: batchB } }))!.qty).toBe(2);
    expect((await h.prisma.stockLevel.findUnique({
      where: { productId_branchId: { productId, branchId: h.branchId } },
    }))!.qty).toBe(levelBefore + 2);
    expect(await h.prisma.stockMovement.count({
      where: { refType: 'sales_return', productId: serviceId },
    })).toBe(0);

    // Voiding an invoice with credit notes is disallowed.
    const voidRes = await h.http.post(`/api/invoices/${invoiceId}/void`).set(auth());
    expect(voidRes.status).toBe(400);
  });

  it('voids an invoice atomically and restores stock without touching service inventory', async () => {
    const created = await h.http.post('/api/invoices').set(auth()).send({
      clientId: 'void-test-001',
      items: [{ productId, qty: 1, unitPrice: 800, gstRate: 18 }],
      payments: [{ method: 'cash', amount: 944 }],
    });
    expect(created.status).toBe(201);
    const levelBefore = (await h.prisma.stockLevel.findUnique({
      where: { productId_branchId: { productId, branchId: h.branchId } },
    }))!.qty;

    const voidRes = await h.http.post(`/api/invoices/${created.body.id}/void`).set(auth());
    expect(voidRes.status).toBe(201);
    expect(voidRes.body.status).toBe('void');
    expect((await h.prisma.stockLevel.findUnique({
      where: { productId_branchId: { productId, branchId: h.branchId } },
    }))!.qty).toBe(levelBefore + 1);
    expect(await h.prisma.stockMovement.count({ where: { refType: 'invoice_void' } })).toBe(1);
  });

  it('namespaces SyncLog clientId by organization and strips the prefix in status', async () => {
    const res = await h.http.post('/api/sync/invoices').set(auth()).send({
      deviceId: 'test-device',
      invoices: [{
        clientId: 'sync-bill-001',
        customerId,
        items: [{ productId, qty: 1, unitPrice: 800, gstRate: 18 }],
        payments: [{ method: 'cash', amount: 944 }],
      }],
    });
    expect(res.status).toBe(201);
    expect(res.body.results[0].status).toBe('synced');

    const log = await h.prisma.syncLog.findUnique({
      where: { clientId_entity: { clientId: `${h.orgId}:sync-bill-001`, entity: 'invoice' } },
    });
    expect(log).toBeTruthy();
    expect(log!.organizationId).toBe(h.orgId);
    expect(log!.clientId).toBe(`${h.orgId}:sync-bill-001`);

    const status = await h.http.get('/api/sync/status').set(auth());
    expect(status.status).toBe(200);
    expect(status.body.logs[0].clientId).toBe('sync-bill-001');

    // Replay is idempotent.
    const replay = await h.http.post('/api/sync/invoices').set(auth()).send({
      deviceId: 'test-device',
      invoices: [{
        clientId: 'sync-bill-001',
        customerId,
        items: [{ productId, qty: 1, unitPrice: 800, gstRate: 18 }],
        payments: [{ method: 'cash', amount: 944 }],
      }],
    });
    expect(replay.body.results[0].status).toBe('duplicate');
  });

  it('isolates global clientId collisions across organizations', async () => {
    const org2 = await h.prisma.organization.create({
      data: { name: 'Other Org', setupComplete: true },
    });
    const branch2 = await h.prisma.branch.create({
      data: { organizationId: org2.id, name: 'Main', code: 'MAIN', invoicePrefix: 'OTH' },
    });
    const user2 = await h.prisma.user.create({
      data: {
        organizationId: org2.id, branchId: branch2.id, name: 'Other Owner',
        email: 'other-owner@example.test',
        passwordHash: await bcrypt.hash('OtherOwner!2026', 10),
        role: 'ORG_OWNER',
      },
    });
    void user2;
    const login2 = await h.http.post('/api/auth/login').send({
      email: 'other-owner@example.test', password: 'OtherOwner!2026',
    });
    expect(login2.status).toBe(201);
    const auth2 = { Authorization: `Bearer ${login2.body.token}` };
    const otherProduct = await h.prisma.product.create({
      data: {
        organizationId: org2.id, name: 'Other Food', sku: 'OTH-FOOD',
        category: 'Food', sellingPrice: 400, gstRate: 18,
      },
    });

    // Existing clientId belongs to org 1 -> must never return org 1's invoice or stock.
    const collided = await h.http.post('/api/invoices').set(auth2).send({
      clientId: 'offline-bill-001',
      items: [{ productId: otherProduct.id, qty: 1, unitPrice: 400, gstRate: 18 }],
      payments: [{ method: 'cash', amount: 472 }],
    });
    expect(collided.status).toBe(409);

    // Same clientId in sync log for org 2 must not collide with org 1's log.
    const sync2 = await h.http.post('/api/sync/invoices').set(auth2).send({
      deviceId: 'other-device',
      invoices: [{ clientId: 'sync-bill-001', items: [] }],
    });
    expect(sync2.status).toBe(201);
    expect(sync2.body.results[0].status).toBe('error');
    expect(sync2.body.results[0].error).not.toContain('Unique constraint');
    expect(await h.prisma.syncLog.count({ where: { organizationId: org2.id } })).toBe(1);
    expect(await h.prisma.syncLog.count({ where: { organizationId: h.orgId } })).toBe(1);
  });

  it('deduplicates generated reminders across repeated and concurrent runs', async () => {
    const pet = await h.prisma.pet.create({
      data: {
        organizationId: h.orgId, branchId: h.branchId, customerId,
        name: 'Milo', species: 'Dog',
        dob: new Date(new Date().getFullYear(), new Date().getMonth(), Math.min(new Date().getDate() + 1, 28)),
        isActive: true,
      },
    });
    void pet;
    const [a, b, c] = await Promise.all([
      h.http.post('/api/reminders/generate').set(auth()),
      h.http.post('/api/reminders/generate').set(auth()),
      h.http.post('/api/reminders/generate').set(auth()),
    ]);
    for (const res of [a, b, c]) {
      expect([201, 400]).toContain(res.status);
    }
    const count = await h.prisma.reminder.count({
      where: { organizationId: h.orgId, branchId: h.branchId },
    });
    expect(count).toBeGreaterThan(0);
    const keys = (await h.prisma.reminder.findMany({
      where: { organizationId: h.orgId, branchId: h.branchId },
      select: { dedupeKey: true },
    })).map((r) => r.dedupeKey);
    expect(keys.every((k) => !!k)).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
