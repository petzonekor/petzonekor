import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { HttpErrorFilter } from './common/http-exception.filter';

export type TestHarness = {
  app: INestApplication;
  prisma: any;
  http: ReturnType<typeof request>;
  orgId: string;
  branchId: string;
  ownerId: string;
  ownerEmail: string;
  ownerPassword: string;
  recoveryCodes: string[];
  ownerToken: string;
  cleanup: () => Promise<void>;
};

/** Creates a brand-new isolated SQLite database; never touches the live DB. */
export async function createTestHarness(): Promise<TestHarness> {
  const id = randomBytes(6).toString('hex');
  const schemaDir = path.resolve(__dirname, '..', 'prisma');
  const dbFile = path.join(schemaDir, `test-${id}.db`);
  const databaseUrl = `file:./test-${id}.db`;
  const jwtSecret = randomBytes(48).toString('hex');

  process.env.DATABASE_URL = databaseUrl;
  process.env.JWT_SECRET = jwtSecret;
  process.env.PORT = '0';
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_FROM;

  const prismaCli = path.resolve(__dirname, '..', '..', '..', 'node_modules', 'prisma', 'build', 'index.js');
  execFileSync(
    process.execPath,
    [prismaCli, 'db', 'push', '--schema', path.join(schemaDir, 'schema.prisma'), '--skip-generate'],
    { cwd: path.resolve(__dirname, '..'), env: process.env, stdio: 'pipe' },
  );

  // Import the compiled Nest build AFTER env vars are set: tsc emits decorator
  // metadata required for dependency injection (esbuild/Vitest does not).
  const { AppModule } = await import('../dist/app.module');
  const { PrismaClient } = await import('@prisma/client');

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: false }));
  app.useGlobalFilters(new HttpErrorFilter());
  await app.init();

  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const http = request(app.getHttpServer());

  const ownerEmail = `owner-${id}@example.test`;
  const ownerPassword = 'OwnerPass!2026#Test';
  const setup = await http.post('/api/setup').send({
    organizationName: `Test Org ${id}`,
    ownerName: 'Test Owner',
    email: ownerEmail,
    password: ownerPassword,
    state: 'Karnataka',
    gstin: '29ABCDE1234F1Z5',
    branchName: 'Main',
    branchCode: 'MAIN',
    invoicePrefix: 'TST',
  });
  if (setup.status !== 201) {
    throw new Error(`Test setup failed (${setup.status}): ${JSON.stringify(setup.body)}`);
  }

  const login = await http.post('/api/auth/login').send({ email: ownerEmail, password: ownerPassword });
  if (login.status !== 201) {
    throw new Error(`Test login failed (${login.status}): ${JSON.stringify(login.body)}`);
  }

  const cleanup = async () => {
    await prisma.$disconnect();
    await app.close();
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      const f = dbFile + suffix;
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          // best effort
        }
      }
    }
  };

  return {
    app,
    prisma,
    http,
    orgId: setup.body.organizationId,
    branchId: setup.body.branchId,
    ownerId: setup.body.userId,
    ownerEmail,
    ownerPassword,
    recoveryCodes: setup.body.recoveryCodes,
    ownerToken: login.body.token,
    cleanup,
  };
}
