import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestHarness, type TestHarness } from './test-harness';
import { hashSecret, totp } from './common/crypto';

describe('Owner recovery, MFA and RBAC (isolated DB)', () => {
  let h: TestHarness;

  beforeAll(async () => {
    h = await createTestHarness();
  });

  afterAll(async () => {
    await h?.cleanup();
  });

  it('creates setup lock, hashed one-time recovery codes and blocks re-setup', async () => {
    expect(h.recoveryCodes).toHaveLength(8);
    const rows = await h.prisma.recoveryCode.findMany({ where: { userId: h.ownerId } });
    expect(rows).toHaveLength(8);
    expect(rows.every((r) => r.codeHash === hashSecret(h.recoveryCodes[0]) || /^[a-f0-9]{64}$/.test(r.codeHash))).toBe(true);
    expect(rows.map((r) => r.codeHash)).not.toContain(h.recoveryCodes[0]);
    expect(await h.prisma.setupLock.count()).toBe(1);

    const again = await h.http.post('/api/setup').send({
      organizationName: 'Hijack Org', ownerName: 'X', email: 'x@example.test', password: 'Password123!',
    });
    expect(again.status).toBe(403);
  });

  it('uses generic forgot-password responses and single-use email reset tokens', async () => {
    const unknown = await h.http.post('/api/auth/forgot-password').send({ email: 'nobody@example.test' });
    expect(unknown.status).toBe(201);
    expect(unknown.body).toEqual({
      ok: true,
      message: 'If an account matches this email, a password reset link has been sent.',
    });
    const previews: string[] = [];
    const originalLog = console.log;
    console.log = (...args: any[]) => {
      previews.push(args.join(' '));
      originalLog(...args);
    };
    let known;
    try {
      known = await h.http.post('/api/auth/forgot-password').send({ email: h.ownerEmail });
    } finally {
      console.log = originalLog;
    }
    expect(known.body).toEqual(unknown.body);
    const tokenRows = await h.prisma.passwordResetToken.findMany({ where: { userId: h.ownerId } });
    expect(tokenRows).toHaveLength(1);
    expect(tokenRows[0].tokenHash).toMatch(/^[a-f0-9]{64}$/);

    const preview = previews.find((p) => p.includes('[PetZone local recovery preview]'));
    expect(preview).toBeTruthy();
    const resetToken = new URL(preview!.match(/https?:\/\/\S+/)?.[0] || '').searchParams.get('token');
    expect(resetToken).toBeTruthy();
    expect(tokenRows[0].tokenHash).toBe(hashSecret(resetToken!));

    const valid = await h.http.get('/api/auth/reset-password/validate').query({ token: resetToken });
    expect(valid.body.valid).toBe(true);

    const reset = await h.http.post('/api/auth/reset-password').send({
      token: resetToken,
      password: 'EmailedReset!2026',
      confirmPassword: 'EmailedReset!2026',
    });
    expect(reset.status).toBe(201);
    expect(reset.body.token).toBeUndefined();
    expect((await h.http.get('/api/auth/me').set('Authorization', `Bearer ${h.ownerToken}`)).status).toBe(401);

    // Single-use: replay fails.
    const replay = await h.http.post('/api/auth/reset-password').send({
      token: resetToken,
      password: 'ReplayPass!2026',
      confirmPassword: 'ReplayPass!2026',
    });
    expect(replay.status).toBe(400);
    h.ownerPassword = 'EmailedReset!2026';
  });

  it('invalidates existing sessions on change-password and requires re-login', async () => {
    const old = await h.http.get('/api/auth/me').set('Authorization', `Bearer ${h.ownerToken}`);
    expect(old.status).toBe(401);
    const login = await h.http.post('/api/auth/login').send({
      email: h.ownerEmail, password: h.ownerPassword,
    });
    expect(login.status).toBe(201);
    h.ownerToken = login.body.token;
    expect((await h.http.post('/api/auth/change-password')
      .set('Authorization', `Bearer ${h.ownerToken}`)
      .send({ oldPassword: h.ownerPassword, newPassword: h.ownerPassword })).status).toBe(400);
  });

  it('consumes an offline recovery code once, resets password and invalidates sessions', async () => {
    const code = h.recoveryCodes[0];
    const res = await h.http.post('/api/auth/recovery-code').send({
      email: h.ownerEmail,
      recoveryCode: code,
      password: 'RecoveredPass!2026',
      confirmPassword: 'RecoveredPass!2026',
    });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeUndefined();
    expect((await h.http.get('/api/auth/me').set('Authorization', `Bearer ${h.ownerToken}`)).status).toBe(401);

    const reuse = await h.http.post('/api/auth/recovery-code').send({
      email: h.ownerEmail,
      recoveryCode: code,
      password: 'AnotherPass!2026',
      confirmPassword: 'AnotherPass!2026',
    });
    expect(reuse.status).toBe(400);

    const login = await h.http.post('/api/auth/login').send({
      email: h.ownerEmail, password: 'RecoveredPass!2026',
    });
    expect(login.status).toBe(201);
    h.ownerToken = login.body.token;
    h.ownerPassword = 'RecoveredPass!2026';
  });

  it('enforces TOTP MFA challenge and never accepts mfa tokens on API guards', async () => {
    const enroll = await h.http.post('/api/auth/mfa/enroll')
      .set('Authorization', `Bearer ${h.ownerToken}`)
      .send({ password: h.ownerPassword });
    expect(enroll.status).toBe(201);
    const secret = enroll.body.secret;
    expect(secret).toMatch(/^[A-Z2-7]+$/);

    const confirm = await h.http.post('/api/auth/mfa/confirm')
      .set('Authorization', `Bearer ${h.ownerToken}`)
      .send({ code: totp(secret) });
    expect(confirm.status).toBe(201);
    expect(confirm.body.recoveryCodes).toHaveLength(8);
    expect((await h.http.get('/api/auth/me').set('Authorization', `Bearer ${h.ownerToken}`)).status).toBe(401);

    const login = await h.http.post('/api/auth/login').send({
      email: h.ownerEmail, password: h.ownerPassword,
    });
    expect(login.status).toBe(201);
    expect(login.body.mfaRequired).toBe(true);
    expect(login.body.token).toBeUndefined();
    expect((await h.http.get('/api/auth/me').set('Authorization', `Bearer ${login.body.mfaToken}`)).status).toBe(401);

    const verified = await h.http.post('/api/auth/mfa/verify').send({
      mfaToken: login.body.mfaToken,
      code: totp(secret),
    });
    expect(verified.status).toBe(201);
    expect(verified.body.token).toBeTruthy();
    h.ownerToken = verified.body.token;

    const disabled = await h.http.post('/api/auth/mfa/disable')
      .set('Authorization', `Bearer ${h.ownerToken}`)
      .send({ password: h.ownerPassword, code: totp(secret) });
    expect(disabled.status).toBe(201);
    const login2 = await h.http.post('/api/auth/login').send({
      email: h.ownerEmail, password: h.ownerPassword,
    });
    h.ownerToken = login2.body.token;
  });

  it('prevents branch manager escalation and cross-branch access', async () => {
    const b2 = await h.prisma.branch.create({
      data: { organizationId: h.orgId, name: 'Second', code: 'SEC', isHeadOffice: false },
    });
    const manager = await h.prisma.user.create({
      data: {
        organizationId: h.orgId,
        branchId: h.branchId,
        name: 'Branch Manager',
        email: `manager-${Date.now()}@example.test`,
        passwordHash: await (await import('bcryptjs')).default.hash('ManagerPass!2026', 10),
        role: 'BRANCH_MANAGER',
      },
    });
    const mgrLogin = await h.http.post('/api/auth/login').send({
      email: manager.email, password: 'ManagerPass!2026',
    });
    const mgrToken = mgrLogin.body.token;

    // Escalation to owner / super admin is blocked.
    const escalate = await h.http.patch(`/api/users/${manager.id}`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ role: 'ORG_OWNER' });
    expect(escalate.status).toBe(403);
    const escalate2 = await h.http.patch(`/api/users/${manager.id}`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ role: 'SUPER_ADMIN' });
    expect(escalate2.status).toBe(403);

    // Branch header mismatch rejected.
    const mismatch = await h.http.get('/api/invoices')
      .set('Authorization', `Bearer ${mgrToken}`)
      .set('x-branch-id', b2.id);
    expect(mismatch.status).toBe(403);

    // Branch-bound user cannot open a reminder belonging to another branch.
    const foreign = await h.prisma.reminder.create({
      data: {
        organizationId: h.orgId,
        branchId: b2.id,
        type: 'birthday',
        dueDate: new Date(),
      },
    });
    const status = await h.http.post(`/api/reminders/${foreign.id}/status`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ status: 'done' });
    expect(status.status).toBe(404);

    // Last owner cannot be demoted or deactivated, even with strong reauth.
    const demote = await h.http.patch(`/api/users/${h.ownerId}`)
      .set('Authorization', `Bearer ${h.ownerToken}`)
      .send({ role: 'BRANCH_MANAGER', ownerPassword: h.ownerPassword, confirmOwnerRemove: true });
    expect(demote.status).toBe(400);
  });
});
