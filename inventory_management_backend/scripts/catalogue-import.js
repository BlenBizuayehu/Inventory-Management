// Catalogue import (TotalEnergies product names, data/totalenergies-catalogue.json).
//
//   npm run catalogue:import                                  preview only, writes nothing
//   npm run catalogue:import -- --apply --db <database> --yes  apply
//
// Adds missing catalogue products and links existing products with the same name. It never
// deletes, never overwrites existing products, and never sets prices or stock. --db must match
// the database in MONGO_URI. Take a backup before applying to a real database.
const dotenv = require('dotenv');
dotenv.config();
const mongoose = require('mongoose');
const { loadCatalogue, planImport, applyImport } = require('../Services/catalogueService');

const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
};

const summary = (plan) => {
  console.log(`  create: ${plan.create.length} product(s)`);
  console.log(`  link existing: ${plan.link.length} product(s)`);
  console.log(`  skip: ${plan.skip.length} product(s)`);
  console.log(`  new categories: ${plan.categoriesToCreate.length ? plan.categoriesToCreate.join(', ') : 'none'}`);
  for (const s of plan.skip.filter((x) => x.reason !== 'already imported')) console.log(`    skipped ${s.name}: ${s.reason}`);
};

const main = async () => {
  const apply = process.argv.includes('--apply');
  if (!process.env.MONGO_URI) {
    console.error('catalogue-import: MONGO_URI is not set.');
    process.exitCode = 1;
    return;
  }
  if (apply && (!argValue('--db') || !process.argv.includes('--yes'))) {
    console.error('catalogue-import: --apply needs --db <database-name> and --yes. Nothing was written.');
    process.exitCode = 1;
    return;
  }
  const catalogue = loadCatalogue();
  // No automatic index or collection creation while previewing.
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
  try {
    const dbName = mongoose.connection.name;
    console.log(`Connected to database "${dbName}". Catalogue: ${catalogue.products.length} products (${catalogue.brand}, names checked ${catalogue.verifiedOn}).`);
    if (!apply) {
      summary(await planImport(catalogue));
      console.log('Preview only: nothing was written.');
      return;
    }
    if (argValue('--db') !== dbName) {
      console.error(`catalogue-import: --db "${argValue('--db')}" does not match "${dbName}". Nothing was written.`);
      process.exitCode = 1;
      return;
    }
    // Only adds the new unique indexes (never drops existing ones).
    await mongoose.model('Product').createIndexes();
    summary(await applyImport(catalogue));
    console.log('Import applied.');
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  main().catch((err) => {
    console.error(`catalogue-import: ${err.message}`);
    process.exitCode = 1;
  });
}
