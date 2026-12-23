# PetZone ERP documentation

| Guide | Read it when you want to… |
| --- | --- |
| [API.md](API.md) | Integrate a client, understand payloads, or debug an endpoint |
| [DATABASE.md](DATABASE.md) | Understand the data model, demo flags, migrations and money handling |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Install the server, move to PostgreSQL, build the Windows installer and Android app, set up HTTPS and backups |
| [OPERATIONS.md](OPERATIONS.md) | Run the shop: opening, billing, day close, reminders, stock, users, incidents |

The main [README](../README.md) covers features, demo logins, repository layout and quick start.

## Common commands

```bash
npm run setup                  # SQLite schema + demo data
npm run dev:server             # API on :4000
npm run dev:desktop            # Electron + Vite
npm run dev:mobile             # Expo dev server
npm test                       # unit tests
npm run test:smoke             # end-to-end API suite (API must be running)
npm run dist:win               # Windows NSIS installer
npm run build:android          # release APK (after expo prebuild)
npm run db:postgres:schema     # generate PostgreSQL Prisma schema
```

## Demo accounts

Password for every demo user: `Demo@1234`. Owner: `owner@pawcare.demo`.
See the [README](../README.md#what-is-working) for the full list and branch codes.
