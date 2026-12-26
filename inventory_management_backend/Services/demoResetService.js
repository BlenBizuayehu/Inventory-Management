// Live-demo reset (config/demo.js, docs/DEMO.md).
//
// Empties the dedicated demo database and rebuilds it from scratch:
//   1. refuses unless DEMO_MODE=true AND the connected database is named inventory-demo* /
//      inventory_demo*, or exactly DEMO_DATABASE_NAME (an explicit opt-in);
//   2. deletes every document in every collection of that database (indexes are kept);
//   3. creates the declared indexes, imports the TotalEnergies catalogue names;
//   4. creates a demo owner (isDemo, random password that is never stored in plain text or
//      shown; password sign-in is off in demo mode, so nobody can sign in as it);
//   5. adds the sample transactions (Services/demoSeedService.js), recorded through the same
//      services as the API, so stock, credit and reports stay consistent;
//   6. creates the shared demo visitor account (admin of the demo database only, isDemo, random
//      password never shown). Its id is stable, so open demo sessions keep working after a reset.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const { loadCatalogue, applyImport } = require('./catalogueService');
const { applyDemo, demoId } = require('./demoSeedService');
const { loadModels } = require('./indexService');
const {
  isDemoMode, isDemoDatabaseName, DEMO_OWNER_USERNAME, DEMO_VISITOR_USERNAME,
} = require('../config/demo');

const randomHash = () => bcrypt.hash(crypto.randomBytes(32).toString('base64url'), 10);

// Returns null when a reset is allowed, otherwise the reason it is refused.
const refusal = ({ env = process.env, dbName = mongoose.connection.name } = {}) => {
  if (!isDemoMode(env)) return 'DEMO_MODE is not "true". The reset only runs on the demo deployment.';
  if (!isDemoDatabaseName(dbName, env)) return `database "${dbName}" is not a dedicated demo database (name must start with "inventory-demo" or "inventory_demo", or equal DEMO_DATABASE_NAME).`;
  return null;
};

const resetDemo = async ({ env = process.env, now = new Date() } = {}) => {
  const dbName = mongoose.connection.name;
  const reason = refusal({ env, dbName });
  if (reason) throw new Error(`demo reset refused: ${reason} Nothing was changed.`);

  const db = mongoose.connection.db;
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const cleared = {};
  for (const { name } of collections) {
    if (name.startsWith('system.')) continue;
    const { deletedCount } = await db.collection(name).deleteMany({});
    cleared[name] = deletedCount;
  }

  for (const model of loadModels()) await model.createIndexes();

  const catalogue = await applyImport(loadCatalogue());

  await User.create({
    _id: demoId('user:demo-owner'), username: DEMO_OWNER_USERNAME, email: `${DEMO_OWNER_USERNAME}@demo.invalid`,
    passwordHash: await randomHash(), role: 'owner', isDemo: true, showInTeam: false,
  });

  // No DEMO_*_PASSWORD values: the seed's optional sign-in users are not created here.
  const seed = await applyDemo({ env: {}, now });
  if (!seed.applied) throw new Error(`demo reset: sample data could not be added: ${(seed.problems || []).join(' ')}`);

  await User.create({
    _id: demoId('user:demo-visitor'), username: DEMO_VISITOR_USERNAME, email: `${DEMO_VISITOR_USERNAME}@demo.invalid`,
    passwordHash: await randomHash(), role: 'admin', isDemo: true, showInTeam: false,
  });

  const created = {};
  for (const r of seed.results) {
    if (r.result === 'created') created[r.type] = (created[r.type] || 0) + 1;
  }
  return {
    database: dbName,
    cleared,
    catalogue: { created: catalogue.create.length, categories: catalogue.categoriesToCreate.length },
    created,
    // The seed's optional sign-in users are skipped on purpose (no passwords are given).
    skipped: seed.results.filter((r) => r.result === 'skipped' && r.type !== 'user').map((r) => `${r.key}: ${r.reason}`),
  };
};

module.exports = { resetDemo, refusal };
