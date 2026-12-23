/**
 * Generates a PostgreSQL-flavoured Prisma schema from the SQLite schema that
 * ships for local development. The data model is identical; only the
 * datasource provider changes, so a single source of truth is maintained.
 *
 * usage: npm run db:postgres:schema -w @petzone/server
 *        npx prisma migrate dev --schema prisma/schema.postgres.prisma
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const prismaDir = join(here, '..', 'prisma');
const source = join(prismaDir, 'schema.prisma');
const target = join(prismaDir, 'schema.postgres.prisma');

let schema = readFileSync(source, 'utf8');

const before = schema;
schema = schema.replace(/provider\s*=\s*"sqlite"/, 'provider = "postgresql"');

if (schema === before) {
  console.error('Could not find provider = "sqlite" in schema.prisma');
  process.exit(1);
}

schema = `// GENERATED FILE — do not edit by hand.
// Source: prisma/schema.prisma (SQLite). Regenerate with:
//   npm run db:postgres:schema -w @petzone/server
${schema}`;

writeFileSync(target, schema);
console.log(`Wrote ${target}`);
console.log('');
console.log('Create the central database and migrations with:');
console.log('  set DATABASE_URL=postgresql://petzone:password@localhost:5432/petzone');
console.log('  npx prisma migrate dev --name init --schema prisma/schema.postgres.prisma');
console.log('  npx prisma migrate deploy --schema prisma/schema.postgres.prisma');
console.log('');
console.log('Seed demo data against PostgreSQL:');
console.log('  npx prisma db seed --schema prisma/schema.postgres.prisma');
