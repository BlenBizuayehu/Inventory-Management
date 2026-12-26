# Live demo

The public "Enter the live demo" button opens the real application on a **separate demo
deployment** with sample data. Visitors need no account and no password. The demo can never
read or change the business's real database.

## How it is isolated

| Layer | What keeps the demo apart |
| --- | --- |
| Deployment | A second instance of the same backend (for example a second Render service) with `DEMO_MODE=true`, its **own** `MONGO_URI` and its **own** `JWT_SECRET`. The production backend is not changed. |
| Database | In demo mode the server refuses to start unless the database name starts with `inventory-demo` or `inventory_demo` (`config/demo.js`). A name that only contains "demo" (such as `elysian-demo`) is refused. Use a separate database, ideally a separate Atlas project or cluster with its own database user. |
| Accounts | Demo users carry `isDemo: true`, which can only be set by the reset script, never through the API. The production backend refuses demo users (sign-in and tokens). The demo backend accepts **only** demo users and has no password sign-in at all. |
| Entry | `POST /api/demo/session` exists only in demo mode (404 elsewhere). It issues a short-lived token (`DEMO_TOKEN_EXPIRE`, default 2h) for the shared `demo_visitor` account and is rate limited per IP (`DEMO_SESSION_MAX` per 15 minutes, default 30). |
| Writes | `middleware/demoGuard.js` runs inside `protect` for every authenticated request by a demo user. It allows reads plus a short list of writes and answers 403 with an explanation for everything else. The usual role and permission checks still run afterwards. |
| Frontend | `VITE_DEMO_API_URL` (the demo backend's origin) is the only setting. During a demo session every API call goes to that origin. No credentials are shipped in the bundle. |

The visitor account is an `admin` **of the demo database only**. Admins already cannot manage
users or change settings, and the demo guard narrows it further.

## What visitors can and cannot do

Allowed (all inside the demo database):

- browse the dashboard, catalogue, prices, stock by store and shop, purchases, transfers, sales,
  customers, receivables, suppliers and reports (including PDF and Excel exports)
- record a sale (`POST /api/sales`), a purchase invoice (`POST /api/invoices`), batch placement
  (`POST /api/batches/placements`), purchase pricing (`POST /api/prices/batch-create/:id`,
  `PUT /api/prices/set-current/:id`), a transfer (`POST /api/transfers`) or a transfer correction
  (`POST /api/transfers/:id/correction`)
- add or edit customers and suppliers, record credit payments (`POST /api/credits/:id/pay`)

Refused with 403 "This action is disabled in the live demo…":

- every `DELETE`, editing past invoices and transfers
- users (register, edit, delete; the list is also closed to admins), shop assignments
- settings, products and images, categories, shops, stores
- profile changes, password changes, profile photo upload
- any other write that is not on the list above

The demo menu hides Users, Shop assignments and Settings. If a visitor reaches a refused action
some other way (for example the "Add a product" form), the page shows the server's explanation.

## Reset

`npm run demo:reset` (backend) empties the demo database and rebuilds it:

1. It refuses, changing nothing, unless `DEMO_MODE=true`, the database in `MONGO_URI` is named
   `inventory-demo*` / `inventory_demo*` (or exactly matches `DEMO_DATABASE_NAME`, see below),
   and `--db <that name> --yes` is given.
2. It deletes every document in every collection of that database (indexes are kept) and
   creates the declared indexes.
3. It imports the TotalEnergies catalogue names (`data/totalenergies-catalogue.json`).
4. It creates `demo_owner` (needed as the author of sample records; nobody can sign in as it)
   and the shared `demo_visitor` account. Both get random passwords that are never shown or stored
   in plain text. The visitor keeps the same id across resets, so open sessions keep working.
5. It adds the sample business (`Services/demoSeedService.js`): 1 store, 2 shops, 3 suppliers,
   8 customers, 10 illustrative prices, 2 purchase invoices, 4 transfers, 25 sales (8 on credit)
   and 5 credit payments. Everything is recorded through the same services the API uses, so stock,
   credit and reports are consistent.

```bash
# on the demo service only (Render shell, or a Render cron job using the same environment)
DEMO_MODE=true npm run demo:reset -- --db inventory-demo --yes
```

Run it once after creating the demo database, then on a schedule, for example a daily Render
cron job with the command above. The output shows counts only, never secrets.

## Reusing an existing database (`DEMO_DATABASE_NAME`)

To use a database whose name does not start with `inventory-demo` (for example the existing
`inventory` database), set `DEMO_DATABASE_NAME` to that exact name on the demo service, alongside
`DEMO_MODE=true`. Only that one name is accepted, case-sensitive, and only in demo mode.

This hands the whole database to the demo: the first reset **erases every record in it**, including
real users, products, sales and customers, and every later reset does it again. Back it up first.
Any other backend still pointing at the same database (without `DEMO_MODE`) will find only demo
accounts afterwards, which it refuses, so nobody will be able to sign in there.

```bash
DEMO_MODE=true DEMO_DATABASE_NAME=inventory npm run demo:reset -- --db inventory --yes
```

## Going online (not done yet)

The code is ready, but **the demo is not live** until these steps are taken by the owner:

> Chosen setup (2026-12-26): the existing `inventory` database was backed up and reset as the
> demo database with `DEMO_DATABASE_NAME=inventory`. So in steps 1-3 below, use that database
> and set `DEMO_DATABASE_NAME=inventory` (and `--db inventory` for the reset) on the backend
> service that serves it. Any backend using `inventory` must run in demo mode from now on.

1. Create a separate MongoDB database named `inventory-demo` (preferably in its own Atlas
   project or cluster, with a database user that can access only that database).
2. Create a second backend service from this repository with: `DEMO_MODE=true`, `MONGO_URI`
   pointing at that database, a new random `JWT_SECRET` (never the production one),
   `CORS_ORIGINS=<frontend origin>`, `NODE_ENV=production`, `TRUST_PROXY_HOPS=1`.
3. Run the reset once on that service, then schedule it.
4. Set `VITE_DEMO_API_URL=<demo backend origin>` on the frontend and redeploy it.
5. Check: `GET <demo>/api/demo/status` answers `{ demo: true }`, and the production backend answers
   404 to `POST /api/demo/session`.
