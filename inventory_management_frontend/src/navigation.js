// Dashboard pages and who may open them. `any` lists permissions of which one is enough
// ("role:admin" means that role); an empty list means any signed-in user. Used by the
// sidebar and the route guards; the backend enforces the same rules.
// `match` lists further paths that belong to the same entry (for the active state and the
// page title); a path ending in "/" matches everything below it.
// `demoHidden` entries are left out of the live demo's menu (the demo backend refuses them).
export const DASHBOARD = '/owner/dashboard';

export const NAV_GROUPS = [
  {
    title: null,
    items: [
      { path: 'overview', label: 'Dashboard', any: [], match: ['inventory/'] },
    ],
  },
  {
    title: 'Catalogue',
    items: [
      { path: 'products', label: 'Products', any: [], match: ['allproducts'] },
      { path: 'product-prices', label: 'Prices', any: ['priceManagement.view', 'priceManagement.edit'], match: ['prices/'] },
    ],
  },
  {
    title: 'Stock',
    items: [
      { path: 'invoices', label: 'Purchases', any: ['purchases.view', 'purchases.create'], match: ['invoice', 'batch-placement/'] },
      { path: 'transfer', label: 'Transfers', any: ['transfers.view'], match: ['transfers/'] },
      { path: 'stores', label: 'Stores', any: ['inventoryManagement.view', 'transfers.view', 'purchases.create'] },
      { path: 'shops', label: 'Shops', any: [] },
    ],
  },
  {
    title: 'Sales',
    items: [
      { path: 'sales', label: 'Sales', any: ['sales.create', 'sales.view'] },
      { path: 'customers', label: 'Customers', any: ['sales.view', 'sales.create'] },
      { path: 'credits', label: 'Receivables', any: ['sales.view'] },
    ],
  },
  {
    title: 'Business',
    items: [
      { path: 'reports', label: 'Reports', any: ['reports.view'] },
      { path: 'suppliers', label: 'Suppliers', any: ['suppliers.view'] },
    ],
  },
  {
    title: 'Administration',
    items: [
      { path: 'users', label: 'Users', any: ['userManagement.view'], demoHidden: true },
      { path: 'user-shop', label: 'Shop assignments', any: ['role:admin'], demoHidden: true },
      { path: 'settings', label: 'Settings', any: [], demoHidden: true },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export const dashboardPath = (path) => `${DASHBOARD}/${path}`;

const covers = (prefix, rest) => (prefix.endsWith('/')
  ? rest.startsWith(prefix)
  : rest === prefix || rest.startsWith(`${prefix}/`));

// The navigation entry a dashboard URL belongs to; the longest matching path wins.
export const navItemFor = (pathname) => {
  const base = `${DASHBOARD}/`;
  const rest = String(pathname || '').startsWith(base) ? pathname.slice(base.length).replace(/\/+$/, '') : '';
  let best = null;
  let bestLength = -1;
  for (const item of NAV_ITEMS) {
    for (const prefix of [item.path, ...(item.match || [])]) {
      if (covers(prefix, rest) && prefix.length > bestLength) {
        best = item;
        bestLength = prefix.length;
      }
    }
  }
  return best;
};
