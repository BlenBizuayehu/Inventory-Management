// Finds business records that still point at a product, category, store, shop or supplier.
// Deleting a referenced record would orphan stock, sales or invoices, so callers refuse it.
const mongoose = require('mongoose');

const model = (name) => mongoose.model(name);

const firstReference = async (checks) => {
  for (const [label, query] of checks) {
    if (await query) return label;
  }
  return null;
};

const productReferences = (id) => firstReference([
  ['invoice items', model('InvoiceItem').exists({ product: id })],
  ['store stock', model('InventoryStore').exists({ product: id })],
  ['shop stock', model('InventoryShop').exists({ product: id })],
  ['sales', model('Sale').exists({ 'items.product': id })],
  ['transfers', model('Transfer').exists({ 'products.product': id })],
  ['placements', model('Placement').exists({ product: id })],
  ['price records', model('ProductPrice').exists({ product: id })],
]);

const categoryReferences = (id) => firstReference([
  ['products', model('Product').exists({ category: id })],
]);

const storeReferences = (id) => firstReference([
  ['store stock', model('InventoryStore').exists({ store: id })],
  ['placements', model('Placement').exists({ store: id })],
  ['transfers', model('Transfer').exists({ fromLocation: String(id) })],
]);

const shopReferences = (id) => firstReference([
  ['shop stock', model('InventoryShop').exists({ shop: id })],
  ['sales', model('Sale').exists({ shop: id })],
  ['transfers', model('Transfer').exists({ toLocation: String(id) })],
  ['credits', model('Credit').exists({ shop: id })],
  ['customers', model('Customer').exists({ shop: id })],
]);

const supplierReferences = (supplier) => firstReference([
  ['invoices', model('Invoice').exists({ $or: [{ supplier: supplier._id }, { supplierName: supplier.name }] })],
]);

const refusal = (res, what, label) => res.status(409).json({
  success: false,
  message: `This ${what} is used by existing ${label} and cannot be deleted.`,
  error: `This ${what} is used by existing ${label} and cannot be deleted.`,
});

module.exports = { productReferences, categoryReferences, storeReferences, shopReferences, supplierReferences, refusal };
