// Stock consistency check and (separately) a limited repair.
//
//   npm run stock:check                                  read-only report (default)
//   npm run stock:repair -- --db <database-name> --yes   recompute totals from batches
//
// The check never writes. It reports, for store and shop stock:
//   - totals that differ from their batch breakdown
//   - negative or non-whole quantities, loose pieces not fewer than the pack size
//   - more than one stock record for the same product and location
// and, for invoice lines, stock placed beyond what was bought.
//
// The repair only does what is safe to do automatically:
//   - sets each total to the sum of its batch breakdown
//   - carries loose pieces that fill a pack into packs (the piece count is unchanged)
// It never deletes records, merges duplicates, or changes negative or fractional values: those
// are reported for a person to decide. --db must match the database in MONGO_URI and --yes is
// required. Take a backup first. Do not run it against production without one.

const dotenv = require('dotenv');
dotenv.config();

const mongoose = require('mongoose');

const piecesOf = (b) => (b.packs || 0) * (b.packSize || 1) + (b.pieces || 0);
const badNumber = (v) => v !== undefined && v !== null && (!Number.isInteger(v) || v < 0);

const inspectInventory = (docs, totalField, locationField, kind) => {
  const issues = [];
  const fixes = [];
  const seen = new Map();
  for (const doc of docs) {
    const key = `${doc.product}:${doc[locationField]}`;
    if (seen.has(key)) {
      issues.push({ kind, type: 'duplicate', id: String(doc._id), other: String(seen.get(key)), product: String(doc.product), location: String(doc[locationField]) });
    } else {
      seen.set(key, doc._id);
    }

    const breakdown = doc.batchBreakdown || [];
    let fixable = true;
    let overflow = false;
    for (const b of breakdown) {
      if (!b.batchNumber) {
        issues.push({ kind, type: 'missing-batch-number', id: String(doc._id), packs: b.packs, pieces: b.pieces });
      }
      if (badNumber(b.packs) || badNumber(b.pieces) || badNumber(b.packSize) || (b.packSize !== undefined && b.packSize < 1)) {
        issues.push({ kind, type: 'invalid-batch-quantity', id: String(doc._id), batchNumber: b.batchNumber, packs: b.packs, pieces: b.pieces, packSize: b.packSize });
        fixable = false;
      } else if ((b.pieces || 0) >= (b.packSize || 1) && (b.packSize || 1) > 1) {
        issues.push({ kind, type: 'pieces-overflow', id: String(doc._id), batchNumber: b.batchNumber, pieces: b.pieces, packSize: b.packSize });
        overflow = true;
      }
    }
    const sum = breakdown.reduce((s, b) => s + piecesOf(b), 0);
    const total = doc[totalField];
    if (badNumber(total)) {
      issues.push({ kind, type: 'invalid-total', id: String(doc._id), total });
    }
    if (total !== sum) {
      issues.push({ kind, type: 'total-mismatch', id: String(doc._id), total, breakdownSum: sum });
    }
    if (fixable && (total !== sum || overflow)) {
      const normalized = breakdown.map((b) => {
        const size = b.packSize || 1;
        const p = piecesOf(b);
        return { ...b, packs: Math.floor(p / size), pieces: p % size };
      });
      fixes.push({ kind, id: doc._id, set: { [totalField]: sum, batchBreakdown: normalized } });
    }
  }
  return { issues, fixes };
};

// Read-only. Works on the current mongoose connection.
const checkStock = async (db = mongoose.connection.db) => {
  const stores = await db.collection('inventorystores').find({}).toArray();
  const shops = await db.collection('inventoryshops').find({}).toArray();
  const store = inspectInventory(stores, 'quantity', 'store', 'store');
  const shop = inspectInventory(shops, 'totalQuantity', 'shop', 'shop');

  const issues = [...store.issues, ...shop.issues];
  const items = await db.collection('invoiceitems').find({}).toArray();
  const placements = await db.collection('placements').find({}).toArray();
  const placed = {};
  for (const p of placements) placed[p.invoiceItem] = (placed[p.invoiceItem] || 0) + piecesOf(p);
  for (const item of items) {
    const bought = item.unitMode === 'pack' ? item.quantityBought * (item.piecesPerPack || 1) : item.quantityBought;
    if ((placed[item._id] || 0) > bought) {
      issues.push({ kind: 'invoice', type: 'over-placed', id: String(item._id), bought, placed: placed[item._id] });
    }
  }
  return {
    counts: { storeRecords: stores.length, shopRecords: shops.length, invoiceItems: items.length },
    issues,
    fixes: [...store.fixes, ...shop.fixes],
  };
};

// Applies only the safe fixes found by checkStock. Returns the number of records changed.
const repairStock = async (db = mongoose.connection.db) => {
  const { fixes } = await checkStock(db);
  let changed = 0;
  for (const fix of fixes) {
    const collection = fix.kind === 'store' ? 'inventorystores' : 'inventoryshops';
    const result = await db.collection(collection).updateOne({ _id: fix.id }, { $set: fix.set });
    changed += result.modifiedCount;
  }
  return changed;
};

const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
};

const main = async () => {
  const repair = process.argv.includes('--repair');
  if (!process.env.MONGO_URI) {
    console.error('repair-stock: MONGO_URI is not set.');
    process.exitCode = 1;
    return;
  }
  if (repair && (!argValue('--db') || !process.argv.includes('--yes'))) {
    console.error('repair-stock: --repair needs --db <database-name> and --yes. Nothing was written.');
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
  try {
    const dbName = mongoose.connection.name;
    console.log(`Connected to database "${dbName}".`);
    const report = await checkStock();
    console.log(`Checked ${report.counts.storeRecords} store records, ${report.counts.shopRecords} shop records, ${report.counts.invoiceItems} invoice lines.`);
    if (report.issues.length === 0) {
      console.log('No stock issues found.');
    } else {
      console.log(`${report.issues.length} issue(s):`);
      for (const issue of report.issues) console.log(`  ${JSON.stringify(issue)}`);
    }
    console.log(`${report.fixes.length} record(s) can be fixed automatically (totals and piece carry-over only).`);
    const historical = await checkHistoricalTransfers();
    console.log(`${historical.total} transfer(s) predate batch tracking: ${historical.corrected} corrected, ${historical.uncorrected.length} not corrected.`);
    if (historical.uncorrected.length) console.log(`  Not corrected (review in the app, Transfers > Historical transfers): ${historical.uncorrected.join(', ')}`);

    if (!repair) {
      console.log('Read-only check: nothing was written.');
      return;
    }
    if (argValue('--db') !== dbName) {
      console.error(`repair-stock: --db "${argValue('--db')}" does not match "${dbName}". Nothing was written.`);
      process.exitCode = 1;
      return;
    }
    const changed = await repairStock();
    console.log(`Repaired ${changed} record(s). Duplicates and invalid values above still need a person to decide.`);
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  main().catch((err) => {
    console.error(`repair-stock: ${err.message}`);
    process.exitCode = 1;
  });
}

// Read-only: transfers saved before batch tracking (cannot be edited; correct them in the app).
const checkHistoricalTransfers = async (db = mongoose.connection.db) => {
  const legacy = await db.collection('transfers').find({
    products: { $elemMatch: { $or: [{ allocations: { $exists: false } }, { allocations: { $size: 0 } }] } },
  }).project({ _id: 1 }).toArray();
  const corrected = await db.collection('transfercorrections').distinct('transfer', { transfer: { $in: legacy.map((t) => t._id) } });
  const done = new Set(corrected.map(String));
  return { total: legacy.length, corrected: done.size, uncorrected: legacy.map((t) => String(t._id)).filter((id) => !done.has(id)) };
};

module.exports = { checkStock, repairStock, checkHistoricalTransfers };
