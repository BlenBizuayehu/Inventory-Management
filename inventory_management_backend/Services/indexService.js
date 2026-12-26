// Database indexes: a read-only comparison of the indexes the models declare with the ones the
// database has, and an explicit build step. Unique indexes cannot be built while duplicate
// values exist, so the check counts those duplicates (read-only) and says where to look.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

// Loads every model (including the sale counter) so all declared indexes are known.
const loadModels = () => {
  const dir = path.join(__dirname, '..', 'models');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) require(path.join(dir, file));
  require('./saleNumber');
  return mongoose.modelNames().map((name) => mongoose.model(name)).sort((a, b) => a.modelName.localeCompare(b.modelName));
};

const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameOptions = (existing, options) => Boolean(existing.unique) === Boolean(options.unique)
  && JSON.stringify(existing.partialFilterExpression || null) === JSON.stringify(options.partialFilterExpression || null);

const existingIndexes = async (collection) => {
  try {
    return await collection.indexes();
  } catch (err) {
    if (err.code === 26 || err.codeName === 'NamespaceNotFound') return []; // collection does not exist yet
    throw err;
  }
};

// Number of value groups that would break a unique index (read-only aggregation).
const duplicateGroups = async (collection, key, options) => {
  const group = Object.fromEntries(Object.keys(key).map((k) => [k.replace(/\./g, '_'), `$${k}`]));
  const pipeline = [
    ...(options.partialFilterExpression ? [{ $match: options.partialFilterExpression }] : []),
    { $group: { _id: group, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
    { $count: 'groups' },
  ];
  const [result] = await collection.aggregate(pipeline).toArray();
  return result ? result.groups : 0;
};

const HINTS = {
  InventoryStore: 'Run npm run stock:check: it lists duplicate store stock records, which must be merged by hand.',
  InventoryShop: 'Run npm run stock:check: it lists duplicate shop stock records, which must be merged by hand.',
};

// Read-only. Returns one entry per model with missing and mismatched indexes.
const checkIndexes = async () => {
  const report = [];
  for (const model of loadModels()) {
    const existing = await existingIndexes(model.collection);
    const entry = { model: model.modelName, collection: model.collection.collectionName, ok: 0, missing: [], mismatched: [] };
    for (const [key, options = {}] of model.schema.indexes()) {
      const found = existing.find((ix) => sameKey(ix.key, key));
      if (found && sameOptions(found, options)) {
        entry.ok += 1;
      } else if (found) {
        entry.mismatched.push({ key, unique: Boolean(options.unique), existing: found.name });
      } else {
        const duplicates = options.unique && existing.length ? await duplicateGroups(model.collection, key, options) : 0;
        entry.missing.push({ key, unique: Boolean(options.unique), duplicates, hint: duplicates ? HINTS[model.modelName] : undefined });
      }
    }
    report.push(entry);
  }
  return report;
};

const problemsIn = (report) => report.reduce((n, e) => n + e.missing.length + e.mismatched.length, 0);

// Creates missing indexes (createIndexes only adds; it never drops an index). Returns failures.
const buildIndexes = async () => {
  const failures = [];
  for (const model of loadModels()) {
    try {
      await model.createIndexes();
    } catch (err) {
      failures.push({ model: model.modelName, error: err.message, hint: HINTS[model.modelName] });
    }
  }
  return failures;
};

// Connection options: in production indexes are built explicitly (npm run db:indexes:build),
// never as a side effect of starting the server, where a failure would go unnoticed.
const connectOptions = (env = process.env) => ({ autoIndex: env.NODE_ENV !== 'production' });

// Logs missing indexes at start-up so a skipped or failed build is visible in the server log.
const reportIndexes = async (log = console.warn) => {
  const report = await checkIndexes();
  const problems = problemsIn(report);
  if (problems) {
    const names = report.flatMap((e) => [
      ...e.missing.map((m) => `${e.model} ${JSON.stringify(m.key)} missing${m.duplicates ? ` (${m.duplicates} duplicate groups)` : ''}`),
      ...e.mismatched.map((m) => `${e.model} ${JSON.stringify(m.key)} different`),
    ]);
    log(`WARNING: ${problems} database index problem(s): ${names.join('; ')}. Run npm run db:indexes for details.`);
  }
  return problems;
};

module.exports = { loadModels, checkIndexes, buildIndexes, problemsIn, connectOptions, reportIndexes };
