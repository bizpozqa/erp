# Biz ERP: multi-tenant SaaS foundation

The core platform for a multi-company business management SaaS: tenants (companies), branches,
users, roles and permissions, subscriptions and plans, a module registry, settings, audit logs and
dashboards. Business modules (POS, Inventory, Accounting, HR, ...) are registered as placeholders
only and get built module by module on top of this core.

## Try it in your browser

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/bizpozqa/erp?quickstart=1)

Click the button, then **Create codespace**. The first start takes about 5 minutes (it installs,
builds and loads the demo data); after that, open the **Ports** tab and click the globe icon next to
**Biz ERP (4000)**. Sign in with the demo accounts below. Stop the codespace when you are done
(github.com/codespaces) so it doesn't use your free hours.

## Stack

| Layer | Choice |
| --- | --- |
| Database | PostgreSQL 16 with Row-Level Security (tenant isolation inside the database) |
| API | Node.js 20+, Fastify 5, Drizzle ORM, Zod |
| Web | React 19, Vite, React Router, TanStack Query, Tailwind CSS 3 |
| Auth | Server-side sessions (httpOnly cookie), Argon2id, CSRF tokens |
| Tests | Vitest against a real PostgreSQL database |

```
apps/api        REST API (src/modules/<area>, src/core, src/plugins, src/db)
apps/web        Web app (src/components/ui design system, src/layout, src/features/<area>)
packages/shared Permission keys, module manifests (registry), navigation, validation schemas
docs/           Architecture notes and how to add a module
```

## Run it locally

Requirements: Node.js 20+, pnpm 9, PostgreSQL 14+.

```bash
# 1. Database roles: the app role must NOT be superuser and must NOT bypass RLS.
psql -U postgres <<'SQL'
CREATE ROLE erp_owner LOGIN PASSWORD 'erp_owner_dev' CREATEDB;
CREATE ROLE erp_app   LOGIN PASSWORD 'erp_app_dev' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE biz_erp OWNER erp_owner;
CREATE DATABASE biz_erp_test OWNER erp_owner;
SQL

# 2. Install and configure
pnpm install
cp apps/api/.env.example apps/api/.env

# 3. Create schema + demo data
pnpm db:reset          # drop, migrate, seed (development only)

# 4. Start API (:4000) and web app (:5173)
pnpm dev
```

Open http://localhost:5173.

### Demo accounts

| Who | Sign in | Password |
| --- | --- | --- |
| Platform Super Admin | `/admin/login`, admin@bizerp.local | Admin@12345 |
| Platform Support (read-only) | `/admin/login`, support@bizerp.local | Support@12345 |
| Acme Retail owner | company `ACME`, user `acme.owner` | Demo@12345 |
| Acme manager (all branches) | `ACME` / `acme.manager` | Demo@12345 |
| Acme branch manager (Downtown only) | `ACME` / `acme.bm.downtown` | Demo@12345 |
| Acme branch manager (Mall + Airport) | `ACME` / `acme.bm.mall` | Demo@12345 |
| Acme cashier (Downtown) | `ACME` / `acme.cashier` | Demo@12345 |
| Globex Foods owner (trial) | `GLOBEX` / `globex.owner` | Demo@12345 |

Other demo users: `acme.accountant`, `acme.stock`, `acme.cashier.mall`, `acme.former` (inactive),
`globex.manager`, `globex.bm.soho`, `globex.supervisor`, `globex.cashier`, `globex.accountant`.

## Tests

```bash
pnpm test
```

55 tests across four files in `apps/api/test`:

- **tenant-isolation**: Company A cannot read, edit, delete or link Company B's branches, users or roles
  by ID; tenant IDs in bodies/headers are ignored; with no tenant context the database returns no
  rows; RLS refuses cross-tenant writes; composite foreign keys refuse cross-tenant links; the app
  role cannot bypass RLS.
- **branch-access**: single- and multi-branch managers see and switch only to their branches, see only
  their branches' users, can only assign their own branches, and never strip access they cannot see.
- **permissions**: menus and APIs follow dynamic roles; custom roles apply immediately; privilege
  escalation is blocked; disabled or out-of-plan modules remove their permissions; audit diffs.
- **auth-security**: generic login errors, httpOnly/SameSite cookies, logout revocation, lockout, inactive
  users, session revocation on deactivation and suspension, CSRF, validation, forced password change,
  one-time reset tokens without account enumeration, expired subscriptions, plan limits, provisioning.

## Production build

```bash
pnpm build                                   # builds web (apps/web/dist) and API (apps/api/dist)
cd apps/api
node dist/migrate.js                         # uses DATABASE_OWNER_URL
NODE_ENV=production COOKIE_SECURE=true WEB_DIST_DIR=../web/dist node dist/server.js
```

The API serves the web app, so one Node process and one PostgreSQL database are all that is needed.
Run it behind HTTPS (Nginx, Caddy or a platform load balancer). Shared PHP hosting cannot run it;
use a VPS or a Node.js host with PostgreSQL.

## Deploy with Docker (VPS)

`docker-compose.yml` runs PostgreSQL, the app and Caddy (automatic HTTPS). On a server with Docker:

```bash
export DOMAIN=erp.example.com POSTGRES_PASSWORD=<strong> APP_DB_PASSWORD=<strong> SEED_DEMO=true
docker compose up -d --build
```

Point the domain's A record at the server first so Caddy can get a certificate. On start the app
creates the runtime database role, applies migrations and, with `SEED_DEMO=true`, loads the demo data
once into an empty database. To build straight from GitHub instead of a checkout, set
`APP_SOURCE=https://github.com/<owner>/biz-erp.git#main` (add a read-only token for a private repo).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ADDING_A_MODULE.md](docs/ADDING_A_MODULE.md).
