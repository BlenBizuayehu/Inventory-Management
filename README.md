# TotalEnergies Lubricants — Inventory Management

Inventory, purchasing, transfer, sales and receivables system for a TotalEnergies lubricants
distributor: supplier invoices are placed into warehouses (stores), transferred to shops and sold
for cash or on credit, with batch-level stock, cost and profit tracking and PDF/Excel reports.

| Folder | What it is |
|---|---|
| `inventory_management_backend/` | Express 5 + Mongoose 8 API (JWT auth, MongoDB transactions) |
| `inventory_management_frontend/` | React 19 + Vite 6 single-page app |

## Requirements

- Node.js 20
- MongoDB **running as a replica set** (stock, sales and payments use transactions). MongoDB
  Atlas is a replica set; a local `mongod` must be started with `--replSet`.

## Install and run locally

```bash
# Backend
cd inventory_management_backend
npm ci
cp .env.example .env        # then fill in MONGO_URI and JWT_SECRET
npm start                    # http://localhost:5000  (health: /api/health)

# Frontend (second terminal)
cd inventory_management_frontend
npm ci
cp .env.example .env        # VITE_API_URL=http://localhost:5000
npm run dev                  # http://localhost:5173
```

Every variable is described in `inventory_management_backend/.env.example` and
`inventory_management_frontend/.env.example`. Never commit `.env` files.

### First owner account

Owner accounts are created only by the setup script (not by the API). Set the values in your
shell for this one command; the password is never printed:

```bash
cd inventory_management_backend
OWNER_USERNAME=owner OWNER_EMAIL=owner@example.com OWNER_PASSWORD='<at least 12 characters>' \
  npm run create-owner -- --db <database-name>
```

`--db` must equal the database named in `MONGO_URI`. The owner then creates other users in the app.

## Tests

```bash
cd inventory_management_backend && npm test    # Jest + in-memory MongoDB replica set
cd inventory_management_frontend && npm test   # Vitest + Testing Library
cd inventory_management_frontend && npm run lint
cd inventory_management_frontend && npm run build
```

Backend tests never touch a real database: each test file starts its own in-memory replica set
(the first run downloads a MongoDB binary; set `MONGOMS_SYSTEM_BINARY` to reuse one). The suite
includes an end-to-end workflow test (owner setup → product and supplier → invoice → placement →
transfer → cash sale → credit sale → partial and full payment → reports). CI
(`.github/workflows/ci.yml`) runs all of the above on every push to `main` and every pull request.

## Product catalogue

`inventory_management_backend/data/totalenergies-catalogue.json` holds TotalEnergies product names
copied from the official TotalEnergies Ethiopia lubricants catalogue, each with its source URL.
It contains names and product families only: no SKUs, pack sizes, prices or specifications.

```bash
npm run catalogue:import                                   # preview, writes nothing
npm run catalogue:import -- --apply --db <database> --yes  # apply
```

The import is permanent and idempotent: it adds missing products, links existing products with
the same name, and never overwrites or deletes anything.

## Demo data

A removable demo (its own store and two shops, 3 suppliers, 8 customers, 2 invoices, 4 transfers,
25 sales over the last four weeks of which 8 are on credit, and 5 payments) can be added for
demonstrations. Run the catalogue import and create the owner first.

```bash
npm run seed:check                                # preview (writes nothing)
npm run seed:check -- --records                   # preview, listing every record
npm run seed -- --db <database> --yes             # add the demo
npm run seed:remove                               # preview removal
npm run seed:remove -- --db <database> --yes      # remove the demo
```

- Prices in the demo are **invented** (`data/illustrative-prices-etb.json`) and are only set on
  demo products that have no price; removal resets them only if nobody changed them.
- Demo users are created only when `DEMO_ADMIN_PASSWORD` / `DEMO_STAFF_PASSWORD` are set (12+
  characters, never printed). Existing users are never changed.
- Re-running is safe (nothing is duplicated, no stock moves twice). Records that clash with real
  data are skipped and reported. Each run reports how many sale numbers it used; sale numbers are
  never reused, even after removal.
- Writing needs `--db` matching the connected database plus `--yes`, and is refused for
  `NODE_ENV=production` or a database name containing "prod" (override: `--allow-production`).
  Removal deletes demo records only and refuses if real records use the demo shops or store.
- The demo never runs automatically and is not meant for a production database.

## Live demo

A one-click public demo runs as a **separate deployment** of this backend (`DEMO_MODE=true`)
on its own `inventory-demo` database, with a reset script and a server-side write allowlist.
See [docs/DEMO.md](docs/DEMO.md) for isolation, allowed actions, reset and setup.

## Database indexes

Indexes are no longer built automatically in production (`autoIndex` is off when
`NODE_ENV=production`; development and tests still build them). At production start-up the server
compares the models' indexes with the database and logs a `WARNING` for anything missing or
different, without blocking start-up.

```bash
npm run db:indexes                                    # read-only check (exit code 1 on problems)
npm run db:indexes:build -- --db <database> --yes     # build missing indexes
```

The check lists missing or mismatched indexes per collection and, for a missing unique index, how
many duplicate groups would block it (resolve inventory duplicates with `stock:check`). Building
needs `--db` matching the connected database plus `--yes`, and reports each index that fails.

## Sale numbers and historical transfers

- Sale numbers are taken from the `counters` collection inside the sale's transaction: a failed
  sale uses no number and concurrent sales never share one. A missing counter is created from the
  highest existing sale number; existing numbers are not changed.
- Transfers recorded before batch tracking ("historical") cannot be edited or deleted. An owner or
  admin can record one correction per historical transfer from its details page: it returns up to
  the transferred quantity of each product from the shop to the originating store, never below
  zero, as a separate linked record with its own inventory activity and a required reason. The
  transfer report lists corrections, and `stock:check` reports historical transfers still
  uncorrected.

## Stock check and repair

```bash
npm run stock:check                                   # read-only report
npm run stock:repair -- --db <database> --yes         # fixes totals and piece carry-over only
```

Run `stock:check` before deploying this version: duplicate inventory records must be resolved by
hand before the unique `{product, store}` index can be built.

## Deployment checklist (Render backend, Vercel frontend)

Backend (Render web service, root `inventory_management_backend`, start command `npm start`):

1. `MONGO_URI` — Atlas connection string including the database name.
2. `JWT_SECRET` — long random value (different per environment); `JWT_EXPIRE` (e.g. `8h`).
3. **`CORS_ORIGINS` — the exact Vercel origin, e.g. `https://your-app.vercel.app`** (comma-separate
   several). Without it only localhost origins are allowed and the deployed frontend cannot call
   the API.
4. `TRUST_PROXY_HOPS=1` (Render runs one proxy in front of the app) and `NODE_ENV=production`.
5. Take an Atlas snapshot, then run `npm run stock:check` and resolve any duplicates, then
   `npm run db:indexes` and, if it reports missing indexes, `npm run db:indexes:build -- --db
   <database> --yes`.
6. Create the owner with `npm run create-owner -- --db <database>` if none exists.
7. Optionally run the catalogue import (preview first).

Frontend (Vercel, root `inventory_management_frontend`, build `npm run build`, output `dist`):

1. **`VITE_API_URL`** — the Render service origin, e.g. `https://your-api.onrender.com` (no
   trailing `/api`). It is read at build time, so redeploy after changing it. There is no
   hard-coded production URL any more.
2. `vercel.json` rewrites all paths to `/index.html`, so deep links load, and sets security
   headers including a Content-Security-Policy. The policy allows `https:` for API calls and
   images, Google Fonts, and OpenStreetMap tiles; tighten `connect-src` to the API origin if
   wanted.

After deploying, check `/api/health`, sign in, and open a report.

## Backup and recovery

- **Before any migration, import or repair**, take an Atlas on-demand snapshot (Atlas → Cluster →
  Backup) or a dump: `mongodump --uri "$MONGO_URI" --out backup-YYYYMMDD`.
- Restore into a **new** database first and verify it:
  `mongorestore --uri "<uri-of-new-db>" --nsFrom '<db>.*' --nsTo '<newdb>.*' backup-YYYYMMDD`.
  Then point `MONGO_URI` at it (or restore over the original only after verifying).
- Uploaded images live in `inventory_management_backend/uploads/` on the server's disk. Render's
  disk is not persistent: images uploaded there are lost on redeploy. Back them up or move image
  storage to an object store (see below).
- Sale numbers come from the `counters` collection; restore it together with `sales`.

## Uploaded images and privacy

- Product images are public. Uploads are checked by their content (JPEG, PNG, GIF or WebP only;
  SVG, HTML and anything else are refused), stored under generated names, and served with
  `nosniff` and a restrictive Content-Security-Policy. Only image files are served from
  `/uploads`.
- **Profile photo uploads are disabled** (the API answers 503) until private image storage is
  configured. Existing profile photos are no longer served or shown; they were not deleted.
- No cloud storage is integrated. The repository history still contains user profile photos
  (`uploads/profile-*`) and other images. Recommended, to be decided by the owner: make the
  repository private or confirm consent for those photos, then remove them in a planned history
  rewrite, and choose private object storage before re-enabling profile photos.
