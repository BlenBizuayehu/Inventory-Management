// Database indexes.
//
//   npm run db:indexes                                  read-only check (writes nothing)
//   npm run db:indexes:build -- --db <database> --yes   create missing indexes
//
// The server does not build indexes by itself in production (config/DB.js): run the build
// once after deploying a version with new indexes. It only adds indexes, never drops any.
// A unique index cannot be built while duplicates exist: the check counts them and says where
// to look. Take a database snapshot before building on a real database.
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const { checkIndexes, buildIndexes, problemsIn } = require('../Services/indexService');

const argValue = (argv, name) => {
  const i = argv.indexOf(name);
  return i !== -1 ? argv[i + 1] : undefined;
};

const printReport = (report, log) => {
  for (const e of report) {
    if (!e.missing.length && !e.mismatched.length) continue;
    for (const m of e.missing) {
      log(`  MISSING ${e.model} ${JSON.stringify(m.key)}${m.unique ? ' (unique)' : ''}${m.duplicates ? `: ${m.duplicates} duplicate value group(s) block it.` : ''}`);
      if (m.hint) log(`          ${m.hint}`);
    }
    for (const m of e.mismatched) log(`  DIFFERENT ${e.model} ${JSON.stringify(m.key)}: existing index "${m.existing}" has other options; change it by hand.`);
  }
  const total = report.reduce((n, e) => n + e.ok, 0);
  log(`  ${total} index(es) in place, ${problemsIn(report)} problem(s).`);
};

// Runs on the current mongoose connection. Returns the exit code.
const run = async ({ argv = [], log = console.log, error = console.error } = {}) => {
  const build = argv.includes('--build');
  const dbName = mongoose.connection.name;
  log(`Connected to database "${dbName}".`);
  if (build) {
    const dbArg = argValue(argv, '--db');
    if (!dbArg || !argv.includes('--yes')) {
      error('db-indexes: building needs --db <database-name> and --yes. Nothing was written.');
      return 1;
    }
    if (dbArg !== dbName) {
      error(`db-indexes: --db "${dbArg}" does not match the connected database "${dbName}". Nothing was written.`);
      return 1;
    }
    const failures = await buildIndexes();
    for (const f of failures) {
      error(`  FAILED ${f.model}: ${f.error}`);
      if (f.hint) error(`         ${f.hint}`);
    }
  }
  const report = await checkIndexes();
  printReport(report, log);
  if (problemsIn(report)) {
    error(build ? 'db-indexes: some indexes could not be built (see above).' : 'db-indexes: indexes are missing. Run npm run db:indexes:build -- --db <database> --yes after a snapshot.');
    return 1;
  }
  log(build ? 'All indexes are built.' : 'All indexes are in place. Nothing was written.');
  return 0;
};

const main = async () => {
  dotenv.config();
  if (!process.env.MONGO_URI) {
    console.error('db-indexes: MONGO_URI is not set.');
    process.exitCode = 1;
    return;
  }
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
  try {
    process.exitCode = await run({ argv: process.argv.slice(2) });
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  main().catch((err) => {
    console.error(`db-indexes: ${err.message}`);
    process.exitCode = 1;
  });
}

module.exports = { run };
