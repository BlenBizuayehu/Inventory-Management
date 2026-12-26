// Catalogue import: adds catalogue products that are missing, links matching existing products,
// and never changes or deletes anything else.
//
// For each catalogue entry, in order:
//   - a product already has its catalogueKey      -> skip (left exactly as it is)
//   - a product has the same name (any case) and
//     no catalogueKey                              -> link: set catalogueKey, and brand only if empty
//   - otherwise                                    -> create (category found by name, or created)
// Prices, stock, pack sizes and SKUs are never set by the import.
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Category = require('../models/Category');

const DEFAULT_FILE = path.join(__dirname, '..', 'data', 'totalenergies-catalogue.json');

const loadCatalogue = (file = DEFAULT_FILE) => {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const keys = new Set();
  for (const p of data.products) {
    if (!p.catalogueKey || !p.name || !p.category) throw new Error(`Catalogue entry is missing catalogueKey, name or category: ${JSON.stringify(p)}`);
    if (keys.has(p.catalogueKey)) throw new Error(`Duplicate catalogueKey in catalogue: ${p.catalogueKey}`);
    keys.add(p.catalogueKey);
  }
  return data;
};

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Read-only: works out what an import would do.
const planImport = async (catalogue) => {
  const plan = { create: [], link: [], skip: [], categoriesToCreate: [] };
  const newCategories = new Set();
  for (const entry of catalogue.products) {
    const byKey = await Product.findOne({ catalogueKey: entry.catalogueKey }).select('_id name').lean();
    if (byKey) {
      plan.skip.push({ catalogueKey: entry.catalogueKey, name: entry.name, productId: byKey._id, reason: 'already imported' });
      continue;
    }
    const byName = await Product.find({ name: { $regex: `^${escapeRegex(entry.name)}$`, $options: 'i' } }).select('_id name catalogueKey brand').lean();
    const linkable = byName.filter((p) => !p.catalogueKey);
    if (linkable.length === 1) {
      plan.link.push({ catalogueKey: entry.catalogueKey, name: entry.name, productId: linkable[0]._id, setBrand: !linkable[0].brand });
      continue;
    }
    if (linkable.length > 1 || byName.length > 0) {
      plan.skip.push({ catalogueKey: entry.catalogueKey, name: entry.name, reason: linkable.length > 1 ? 'several existing products share this name; link one by hand' : 'existing product with this name is linked to another catalogue key' });
      continue;
    }
    const category = await Category.findOne({ name: entry.category }).select('_id').lean();
    if (!category && !newCategories.has(entry.category)) {
      newCategories.add(entry.category);
      plan.categoriesToCreate.push(entry.category);
    }
    plan.create.push({ catalogueKey: entry.catalogueKey, name: entry.name, category: entry.category });
  }
  return plan;
};

// Applies an import in one transaction. Re-plans inside it, so running twice changes nothing.
const applyImport = async (catalogue) => mongoose.connection.transaction(async (session) => {
  const plan = await planImport(catalogue);
  const byKey = new Map(catalogue.products.map((p) => [p.catalogueKey, p]));
  const categoryIds = {};
  for (const name of plan.categoriesToCreate) {
    const [c] = await Category.create([{ name }], { session });
    categoryIds[name] = c._id;
  }
  for (const item of plan.create) {
    const entry = byKey.get(item.catalogueKey);
    const categoryId = categoryIds[entry.category] || (await Category.findOne({ name: entry.category }).session(session))._id;
    await Product.create([{
      name: entry.name, category: categoryId, unit: entry.unit || 'piece', piecesPerPack: 1,
      brand: entry.brand || catalogue.brand, catalogueKey: entry.catalogueKey,
      description: entry.description,
    }], { session });
  }
  for (const item of plan.link) {
    const entry = byKey.get(item.catalogueKey);
    const set = { catalogueKey: entry.catalogueKey };
    if (item.setBrand) set.brand = entry.brand || catalogue.brand;
    // Only products still without a catalogue key are linked (guards against races).
    await Product.updateOne({ _id: item.productId, catalogueKey: { $exists: false } }, { $set: set }, { session });
  }
  return plan;
});

module.exports = { DEFAULT_FILE, loadCatalogue, planImport, applyImport };
