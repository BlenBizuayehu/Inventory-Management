// middleware/demoGuard.js - what a demo user may do (see config/demo.js).
//
// Demo users may read everything their role allows, and may make only these writes. Everything
// else (deleting, editing past records, users, settings, products and images, categories, shops,
// stores, shop assignments, profile and password changes) is refused with 403, whatever the
// frontend shows. The normal role and permission checks still run after this guard.

// [method, path pattern] pairs. Paths are matched without the query string.
const ID = '[0-9a-fA-F]{24}';
const ALLOWED_WRITES = [
  ['POST', new RegExp('^/api/sales/?$')], //                       record a sale
  ['POST', new RegExp('^/api/invoices/?$')], //                    record a purchase invoice
  ['POST', new RegExp('^/api/batches/placements/?$')], //          place purchased stock
  ['POST', new RegExp(`^/api/prices/batch-create/${ID}/?$`)], //   price a purchase
  ['PUT', new RegExp(`^/api/prices/set-current/${ID}/?$`)], //     set a selling price
  ['POST', new RegExp('^/api/prices/current-prices/?$')], //       read-only lookup sent as POST
  ['POST', new RegExp('^/api/transfers/?$')], //                   transfer stock to a shop
  ['POST', new RegExp(`^/api/transfers/${ID}/correction/?$`)], //  audited transfer correction
  ['POST', new RegExp('^/api/customers/?$')], //                   add a customer
  ['PUT', new RegExp(`^/api/customers/${ID}/?$`)], //              edit a customer
  ['POST', new RegExp(`^/api/credits/${ID}/pay/?$`)], //           record a credit payment
  ['POST', new RegExp('^/api/suppliers/?$')], //                   add a supplier
  ['PUT', new RegExp(`^/api/suppliers/${ID}/?$`)], //              edit a supplier
];

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const DISABLED_MESSAGE = 'This action is disabled in the live demo. The demo lets you browse everything '
  + 'and record sales, purchases, transfers, customers and payments; deleting records, editing '
  + 'history, managing users and changing settings are turned off.';

const isAllowedDemoRequest = (method, url) => {
  const m = String(method || '').toUpperCase();
  if (READ_METHODS.has(m)) return true;
  const path = String(url || '').split('?')[0];
  return ALLOWED_WRITES.some(([am, re]) => am === m && re.test(path));
};

module.exports = { isAllowedDemoRequest, ALLOWED_WRITES, DISABLED_MESSAGE };
