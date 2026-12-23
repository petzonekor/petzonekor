# PetZone ERP documentation

| Guide | Read it when you want to… |
| --- | --- |
| [API.md](API.md) | Integrate a client, understand payloads, or debug an endpoint |
| [DATABASE.md](DATABASE.md) | Understand the data model, migrations and money handling |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Install the server, move to PostgreSQL, build the Windows installer and Android app, set up HTTPS and backups |
| [OPERATIONS.md](OPERATIONS.md) | Run the shop: opening, billing, day close, reminders, stock, users, incidents |

The main [README](../README.md) covers features, first-run setup, repository layout and quick start.

## Common commands

```bash
npm run setup                  # SQLite schema only (clean first-run database)
npm run dev:server             # API on :4000
npm run dev:desktop            # Electron + Vite
npm run dev:mobile             # Expo dev server
npm test                       # unit tests
npm run test:smoke             # 53-check end-to-end API suite (API must be running)
npm run dist:win               # Windows NSIS installer
npm run build:android          # release APK (after expo prebuild)
npm run db:postgres:schema     # generate PostgreSQL Prisma schema
```

## First-run setup

No accounts or sample data are preinstalled. Start the API, open the desktop app, and complete the setup wizard to create the business, owner login and first branch. Setup is locked once an organization exists.
