// Resets the live-demo database (Services/demoResetService.js, docs/DEMO.md).
//
//   DEMO_MODE=true npm run demo:reset -- --db <demo-database-name> --yes
//
// Refuses (changing nothing) unless DEMO_MODE=true, the database in MONGO_URI is named
// inventory-demo* / inventory_demo*, --db names that same database, and --yes is given.
// Prints counts only; never prints passwords, tokens or the connection string.
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const { resetDemo, refusal } = require('../Services/demoResetService');

const argValue = (argv, name) => {
  const i = argv.indexOf(name);
  return i !== -1 ? argv[i + 1] : undefined;
};

// Runs on the current mongoose connection. Returns the exit code.
const run = async ({ argv = [], env = process.env, log = console.log, error = console.error } = {}) => {
  const dbName = mongoose.connection.name;
  const reason = refusal({ env, dbName });
  if (reason) {
    error(`demo-reset: refused: ${reason} Nothing was changed.`);
    return 1;
  }
  if (argValue(argv, '--db') !== dbName || !argv.includes('--yes')) {
    error(`demo-reset: pass --db ${dbName} --yes to confirm. Nothing was changed.`);
    return 1;
  }
  const result = await resetDemo({ env });
  log(`Demo database "${result.database}" reset.`);
  log(`  cleared: ${Object.entries(result.cleared).map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing (empty database)'}`);
  log(`  catalogue: ${result.catalogue.created} products, ${result.catalogue.categories} categories`);
  log(`  sample data: ${Object.entries(result.created).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  for (const s of result.skipped) log(`  skipped ${s}`);
  return 0;
};

if (require.main === module) {
  dotenv.config();
  (async () => {
    if (!process.env.MONGO_URI) {
      console.error('demo-reset: MONGO_URI is not set.');
      process.exitCode = 1;
      return;
    }
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
    try {
      process.exitCode = await run({ argv: process.argv.slice(2) });
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error(`demo-reset: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { run };
