# AutoDMS / DealerDesk

Dealership operations for vehicle sales, workshop jobs, parts and paint inventory, accounting, and payroll. The browser UI is React/Vite; the API is Express with Microsoft SQL Server.

## Repository map

| Path                                    | Purpose                                                   |
| --------------------------------------- | --------------------------------------------------------- |
| `Software/server.js`                    | HTTP server, authentication, API routing, static frontend |
| `Software/controllers/`                 | Existing HTTP handlers and database operations            |
| `Software/services/`, `Software/utils/` | Shared business rules, posting and reversal helpers       |
| `Software/frontend/src/`                | React screens, navigation and reports                     |
| `Software/migrations/`                  | Versioned SQL migrations, tracked by filename             |
| `Software/__tests__/`                   | Jest regression tests; SQL boundaries are mocked          |
| `Software/mobile-android/`              | Separate mobile client                                    |
| `docs/`                                 | Feature notes, operational guidance and quality status    |

## Prerequisites

Use Windows, Node.js 22.14 or later in the Node 22 release line, npm, SQL Server and Microsoft ODBC Driver 17 for SQL Server. The API uses `msnodesqlv8` and Windows integrated authentication; its Windows service account needs database access. Development and tests must use an isolated database, never a live dealership database. Node 24 is also supported by repository tooling but needs native driver verification before production adoption.

## Install and run

From the repository root in PowerShell:

```powershell
npm ci
npm --prefix Software ci
npm --prefix Software/frontend ci
Copy-Item Software/.env.example Software/.env
```

Fill in `Software/.env` with the isolated SQL Server/database and a random JWT secret. The frontend has its own `Software/frontend/.env.example` for optional overrides. Never commit populated environment files.

For an existing test database, inspect pending migrations before applying them:

```powershell
cd Software
node scripts/run-pending-migrations.js --dry-run
```

The existing schema and migration history must be reconciled with a DBA when provisioning a new database; `schema.sql` is a reference snapshot, not a substitute for migration history. Back up and test restore before schema changes.

Run the API from `Software` with `npm run dev`, and the frontend from `Software/frontend` with `npm run dev`. A production frontend build is served by Express:

```powershell
npm --prefix Software/frontend run build
cd Software
npm start
```

Optional Twilio settings and public URLs are described in `Software/.env.example`. Review `ecosystem.config.js` before using PM2 on a server.

## Checks

```powershell
npm run check
npm run check:dependencies
```

Checks run without a production database. CI checks source security rules, migration integrity, lint regressions, formatting, Jest coverage and the frontend build. Existing lint debt is recorded explicitly; it has not all been repaired. See [quality status](docs/QUALITY.md), [contributing](CONTRIBUTING.md) and [security](SECURITY.md).

## Operations

`GET /api/health` reports process liveness, not database readiness. Authenticated main Administrators can read `/api/admin/health/metrics` for in-memory request counts, 5xx counts and average response duration. Every response gets `X-Request-ID`. Metrics reset on restart and do not replace external monitoring or SQL query diagnostics.

Deployments, migrations and PM2 restarts are manual. CI does not contact the live server or deploy. Back up SQL data and uploaded documents together, retain an offline/offsite copy and periodically verify restoration. GitHub stores application source; it is not a backup destination for customer data or media.
