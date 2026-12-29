#!/usr/bin/env node
/**
 * Interactive, server-side owner recovery for local administrators.
 *
 * Usage (on the machine hosting the API, with direct DB access):
 *   npm run owner:recover -w @petzone/server
 *
 * Identity is verified by physical/local access to the server host plus an
 * explicit confirmation phrase. Every action is recorded in AuditLog.
 * This script never prints passwords, hashes, or existing recovery codes.
 */
import { createInterface } from 'node:readline';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Loading @prisma/client also loads apps/server/.env (DATABASE_URL, JWT_SECRET).
const { PrismaClient } = await import('@prisma/client');
const bcrypt = (await import('bcryptjs')).default;

const prisma = new PrismaClient();
const rl = createInterface({ input: process.stdin, output: process.stdout });

function ask(prompt) {
  return new Promise((resolve) => rl.question(prompt, resolve));
}

function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    process.stdout.write(prompt);
    let value = '';
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    const onData = (buf) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('Cancelled'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        if (ch >= ' ') value += ch;
      }
    };
    const cleanup = () => {
      stdin.off('data', onData);
      if (stdin.isTTY) stdin.setRawMode(wasRaw);
      stdin.pause();
    };
    stdin.on('data', onData);
  });
}

function hashSecret(value) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters (set in apps/server/.env)');
  }
  return createHmac('sha256', secret).update(value).digest('hex');
}

function safeEqual(a, b) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}
function newRecoveryCodes(count = 8) {
  return Array.from({ length: count }, () => {
    const raw = base32(randomBytes(15)).slice(0, 24);
    return `${raw.slice(0, 6)}-${raw.slice(6, 12)}-${raw.slice(12, 18)}-${raw.slice(18, 24)}`;
  });
}

async function pickOwner() {
  const owners = await prisma.user.findMany({
    where: { role: 'ORG_OWNER' },
    include: { organization: { select: { name: true } }, branch: { select: { name: true, code: true } } },
    orderBy: { createdAt: 'asc' },
  });
  if (!owners.length) {
    console.log('No ORG_OWNER account exists. Use first-run setup instead.');
    return null;
  }
  console.log('\nOrganization owners:');
  owners.forEach((o, i) => {
    console.log(
      `  ${i + 1}. ${o.name} <${o.email}> | org=${o.organization?.name} | branch=${o.branch?.name || '-'} | active=${o.isActive} | mfa=${o.mfaEnabled}`,
    );
  });
  const choice = (await ask('\nSelect owner number (or blank to cancel): ')).trim();
  if (!choice) return null;
  const owner = owners[Number(choice) - 1];
  if (!owner) {
    console.log('Invalid selection.');
    return null;
  }
  return owner;
}

async function main() {
  console.log('=== PetZone ERP - Server-side Owner Recovery ===');
  console.log('This tool runs directly on the server host. All actions are audited.');
  const confirm = (await ask('Type RECOVER to continue: ')).trim();
  if (confirm !== 'RECOVER') {
    console.log('Cancelled.');
    return;
  }
  const owner = await pickOwner();
  if (!owner) return;

  console.log('\nChoose an action:');
  console.log('  1. Reset owner password (invalidates all sessions and reset links)');
  console.log('  2. Generate new offline recovery codes (shown once)');
  console.log('  3. Disable MFA for this owner');
  console.log('  4. Unlock / reactivate this owner account');
  const action = (await ask('Action (1-4, blank to cancel): ')).trim();

  if (action === '1') {
    const password = await askHidden('New password (min 8 chars): ');
    if (password.length < 8) throw new Error('Password must be at least 8 characters');
    const confirmPassword = await askHidden('Confirm new password: ');
    if (!safeEqual(password, confirmPassword)) throw new Error('Passwords do not match');
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: owner.id },
        data: {
          passwordHash: await bcrypt.hash(password, 10),
          tokenVersion: { increment: 1 },
          isActive: true,
        },
      });
      await tx.passwordResetToken.deleteMany({ where: { userId: owner.id } });
      await tx.auditLog.create({
        data: {
          organizationId: owner.organizationId,
          branchId: owner.branchId,
          userId: owner.id,
          action: 'CLI_OWNER_PASSWORD_RESET',
          entity: 'User',
          entityId: owner.id,
          meta: JSON.stringify({ via: 'server_cli' }),
        },
      });
    });
    console.log('\nPassword updated. All existing sessions and email reset links are invalidated.');
    console.log('Sign in with the new password. No session token was issued.');
  } else if (action === '2') {
    const code = (await askHidden('Owner password (or blank + RESET-CODES confirmation): ')).trim();
    if (code && !(await bcrypt.compare(code, owner.passwordHash))) {
      throw new Error('Password verification failed');
    }
    if (!code) {
      const phrase = (await ask('Type RESET-CODES to continue without password: ')).trim();
      if (phrase !== 'RESET-CODES') throw new Error('Confirmation failed');
    }
    const codes = newRecoveryCodes();
    await prisma.$transaction(async (tx) => {
      await tx.recoveryCode.deleteMany({ where: { userId: owner.id } });
      await tx.recoveryCode.createMany({
        data: codes.map((c) => ({
          organizationId: owner.organizationId,
          userId: owner.id,
          codeHash: hashSecret(c),
        })),
      });
      await tx.user.update({ where: { id: owner.id }, data: { tokenVersion: { increment: 1 } } });
      await tx.auditLog.create({
        data: {
          organizationId: owner.organizationId,
          branchId: owner.branchId,
          userId: owner.id,
          action: 'CLI_OWNER_RECOVERY_CODES_GENERATED',
          entity: 'User',
          entityId: owner.id,
          meta: JSON.stringify({ via: 'server_cli', count: codes.length }),
        },
      });
    });
    console.log('\nSave these codes offline now. They are shown ONCE and cannot be retrieved later:');
    codes.forEach((c) => console.log('  ' + c));
    console.log('Previous codes and sessions are now invalid.');
  } else if (action === '3') {
    const phrase = (await ask('Type DISABLE-MFA to confirm: ')).trim();
    if (phrase !== 'DISABLE-MFA') throw new Error('Confirmation failed');
    await prisma.$transaction(async (tx) => {
      await tx.mfaEnrollment.deleteMany({ where: { userId: owner.id } });
      await tx.user.update({
        where: { id: owner.id },
        data: { mfaEnabled: false, tokenVersion: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          organizationId: owner.organizationId,
          branchId: owner.branchId,
          userId: owner.id,
          action: 'CLI_OWNER_MFA_DISABLED',
          entity: 'User',
          entityId: owner.id,
          meta: JSON.stringify({ via: 'server_cli' }),
        },
      });
    });
    console.log('\nMFA disabled. All sessions were invalidated; sign in again.');
  } else if (action === '4') {
    const phrase = (await ask('Type REACTIVATE-OWNER to confirm: ')).trim();
    if (phrase !== 'REACTIVATE-OWNER') throw new Error('Confirmation failed');
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: owner.id },
        data: { isActive: true, tokenVersion: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          organizationId: owner.organizationId,
          branchId: owner.branchId,
          userId: owner.id,
          action: 'CLI_OWNER_REACTIVATED',
          entity: 'User',
          entityId: owner.id,
          meta: JSON.stringify({ via: 'server_cli' }),
        },
      });
    });
    console.log('\nOwner account reactivated. Existing sessions remain invalidated.');
  } else {
    console.log('Cancelled.');
  }
}

main()
  .catch((e) => {
    console.error('Recovery failed:', e?.message || e);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl.close();
    await prisma.$disconnect();
  });
