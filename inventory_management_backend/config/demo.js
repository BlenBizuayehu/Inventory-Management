// config/demo.js - the public live demo.
//
// The demo is a separate deployment of this same backend with DEMO_MODE=true and its own
// MONGO_URI. It never shares a database with the real business:
//   - in demo mode the server refuses to start unless the database name starts with
//     "inventory-demo" or "inventory_demo" (a name that merely contains "demo" is not enough),
//     or exactly equals DEMO_DATABASE_NAME: an explicit, deliberate opt-in for reusing one
//     other database (such as "inventory") as the demo. That database is wiped by every reset;
//   - in demo mode only demo users (isDemo: true) are accepted, and password sign-in is off:
//     visitors enter through POST /api/demo/session, which issues a short-lived token for the
//     shared demo visitor account;
//   - outside demo mode demo users are refused, so a demo account can never act on real data;
//   - demo users may read, and may only make the writes listed in middleware/demoGuard.js.
// See docs/DEMO.md.

const DEMO_DB_PATTERN = /^inventory[-_]demo(?:[-_][a-z0-9]+)*$/i;
const DEMO_VISITOR_USERNAME = 'demo_visitor';
const DEMO_OWNER_USERNAME = 'demo_owner';

const isDemoMode = (env = process.env) => String(env.DEMO_MODE || '').toLowerCase() === 'true';

// DEMO_DATABASE_NAME names one extra database, exactly (case-sensitive), that the operator has
// deliberately given over to the demo. It only matters when DEMO_MODE is on.
const designatedDemoDatabase = (env = process.env) => String(env.DEMO_DATABASE_NAME || '').trim();

const isDemoDatabaseName = (name, env = process.env) => {
  if (typeof name !== 'string' || !name) return false;
  if (DEMO_DB_PATTERN.test(name)) return true;
  const designated = designatedDemoDatabase(env);
  return Boolean(designated) && name === designated;
};

// Throws when demo mode is on and the database is not a dedicated demo database.
const assertDemoDatabase = (dbName, env = process.env) => {
  if (!isDemoMode(env)) return;
  if (!isDemoDatabaseName(dbName, env)) {
    throw new Error(`DEMO_MODE is on but the database "${dbName}" is not a dedicated demo database `
      + '(its name must start with "inventory-demo" or "inventory_demo", or equal DEMO_DATABASE_NAME). Refusing to start.');
  }
};

// Lifetime of a demo visitor token.
const demoTokenLifetime = (env = process.env) => env.DEMO_TOKEN_EXPIRE || '2h';

module.exports = {
  DEMO_DB_PATTERN, DEMO_VISITOR_USERNAME, DEMO_OWNER_USERNAME,
  isDemoMode, isDemoDatabaseName, designatedDemoDatabase, assertDemoDatabase, demoTokenLifetime,
};
