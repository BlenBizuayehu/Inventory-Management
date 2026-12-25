// Removable demo data (Services/demoSeedService.js explains what it adds).
//
//   npm run seed:check                                   preview: what would be created (writes nothing)
//   npm run seed:check -- --records                      preview, listing every record
//   npm run seed -- --db <database> --yes                add the demo data
//   npm run seed:remove                                  preview removal (writes nothing)
//   npm run seed:remove -- --db <database> --yes         remove the demo data
//
// Safety:
//   - Writing needs --db <name> matching the database in MONGO_URI, and --yes.
//   - Production is refused (NODE_ENV=production, or a database name containing "prod")
//     unless --allow-production is also given.
//   - Run `npm run catalogue:import` and `npm run create-owner` first. The demo never runs on
//     server start.
//   - Demo user passwords come only from DEMO_ADMIN_PASSWORD / DEMO_STAFF_PASSWORD and are
//     never printed. Without them no demo users are created. Existing users are never changed.
//   - Take a backup before writing to any database that holds real data.
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const { planDemo, applyDemo, planRemoval, removeDemo } = require('../Services/demoSeedService');

const argValue = (argv, name) => {
  const i = argv.indexOf(name);
  return i !== -1 ? argv[i + 1] : undefined;
};

const statusText = (status) => (typeof status === 'string' ? status : `skip (${status.conflict})`);

const printPlan = (plan, { records, log }) => {
  for (const [type, c] of Object.entries(plan.counts)) {
    log(`  ${type.padEnd(9)} create ${c.create}, already there ${c.exists}, skip ${c.conflict}`);
  }
  for (const step of plan.steps.filter((s) => typeof s.status !== 'string')) log(`    skip ${step.key} (${step.label}): ${step.status.conflict}`);
  if (records) for (const step of plan.steps) log(`    ${step.key.padEnd(24)} ${statusText(step.status).padEnd(10)} ${step.label}`);
  log(`  sale numbers: up to ${plan.saleNumbersNeeded} would be used (counter now ${plan.saleCounter === null ? 'not started' : plan.saleCounter}).`);
};

const printRemoval = (plan, log) => {
  for (const [k, n] of Object.entries(plan.counts)) log(`  ${k.padEnd(16)} ${n}`);
  if (plan.keepSuppliers.length) log(`  kept: ${plan.keepSuppliers.length} demo supplier(s) used by real invoices`);
  if (plan.keepUsers.length) log(`  kept: ${plan.keepUsers.length} demo user(s) referenced by real records`);
  for (const p of plan.prices) log(`  price of ${p.name}: ${p.reset ? 'reset to no price' : 'changed since the demo, left as it is'}`);
  for (const b of plan.blockers) log(`  BLOCKED: ${b}`);
};

// Runs one command on the current mongoose connection. Returns the exit code.
const run = async ({ argv = [], env = process.env, log = console.log, error = console.error } = {}) => {
  const apply = argv.includes('--apply');
  const remove = argv.includes('--remove');
  const confirmed = argv.includes('--yes');
  const dbArg = argValue(argv, '--db');
  const dbName = mongoose.connection.name;
  log(`Connected to database "${dbName}".`);

  const writing = (apply || remove) && confirmed;
  if (apply && !confirmed) {
    error('seed: adding demo data needs --db <database-name> and --yes. Nothing was written.');
    return 1;
  }
  if (writing) {
    if (!dbArg) {
      error('seed: pass --db <database-name> to confirm which database to change. Nothing was written.');
      return 1;
    }
    if (dbArg !== dbName) {
      error(`seed: --db "${dbArg}" does not match the connected database "${dbName}". Nothing was written.`);
      return 1;
    }
    const looksProduction = env.NODE_ENV === 'production' || /prod/i.test(dbName);
    if (looksProduction && !argv.includes('--allow-production')) {
      error(`seed: "${dbName}" looks like a production database (NODE_ENV or name). Refusing. Nothing was written.`);
      return 1;
    }
  }

  if (remove) {
    if (!writing) {
      log('Demo removal preview:');
      printRemoval(await planRemoval(), log);
      log('Preview only: nothing was written. Add --db <database-name> --yes to remove.');
      return 0;
    }
    const result = await removeDemo();
    printRemoval(result, log);
    if (!result.removed) {
      error('seed: real records use the demo locations, so nothing was removed. Move or delete them first.');
      return 1;
    }
    log('Demo data removed. Catalogue products were not touched. Sale numbers already used stay used.');
    return 0;
  }

  if (!apply) {
    const plan = await planDemo({ env });
    if (!plan.ready) {
      for (const p of plan.problems) error(`seed: ${p}`);
      return 1;
    }
    log(`Demo preview (actions recorded by owner "${plan.owner}"):`);
    printPlan(plan, { records: argv.includes('--records'), log });
    log('Preview only: nothing was written.');
    return 0;
  }

  const result = await applyDemo({ env });
  if (!result.ready) {
    for (const p of result.problems) error(`seed: ${p}`);
    return 1;
  }
  const tally = {};
  for (const r of result.results) tally[r.result] = (tally[r.result] || 0) + 1;
  log(`Demo applied: ${tally.created || 0} created, ${tally.exists || 0} already there, ${tally.skipped || 0} skipped.`);
  for (const r of result.results.filter((x) => x.result === 'skipped')) log(`  skipped ${r.key} (${r.label}): ${r.reason}`);
  log(`Sale numbers used: ${result.saleNumbersConsumed} (counter ${result.saleCounterBefore === null ? 'not started' : result.saleCounterBefore} -> ${result.saleCounterAfter === null ? 'not started' : result.saleCounterAfter}).`);
  return 0;
};

const main = async () => {
  dotenv.config();
  if (!process.env.MONGO_URI) {
    console.error('seed: MONGO_URI is not set.');
    process.exitCode = 1;
    return;
  }
  // No automatic index or collection creation: previews must not write. Writing builds the
  // indexes it needs explicitly (createIndexes, never dropping any).
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
  try {
    process.exitCode = await run({ argv: process.argv.slice(2) });
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  main().catch((err) => {
    console.error(`seed: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { run };
