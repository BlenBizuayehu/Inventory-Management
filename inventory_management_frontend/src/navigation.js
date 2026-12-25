// Dashboard pages and who may open them. `any` lists permissions of which one is enough
// ("role:admin" means that role); an empty list means any signed-in user. Used by the
// navbar, the sidebar and the route guards; the backend enforces the same rules.
export const DASHBOARD = '/owner/dashboard';

export const NAV_MAIN = [
  { path: 'overview', label: 'Inventory', any: [] },
  { path: 'products', label: 'Products', any: [] },
  { path: 'invoice', label: 'Purchases', any: ['purchases.view', 'purchases.create'] },
  { path: 'transfer', label: 'Transfers', any: ['transfers.view'] },
  { path: 'sales', label: 'Sales', any: ['sales.create', 'sales.view'] },
  { path: 'customers', label: 'Customers', any: ['sales.view', 'sales.create'] },
  { path: 'users', label: 'Users', any: ['userManagement.view'] },
  { path: 'reports', label: 'Reports', any: ['reports.view'] },
];

export const NAV_MORE = [
  { path: 'suppliers', label: 'Suppliers', any: ['suppliers.view'] },
  { path: 'credits', label: 'Receivables', any: ['sales.view'] },
  { path: 'settings', label: 'Settings', any: [] },
  { path: 'product-prices', label: 'Prices', any: ['priceManagement.view', 'priceManagement.edit'] },
  { path: 'shops', label: 'Shops', any: [] },
  { path: 'stores', label: 'Stores', any: ['inventoryManagement.view', 'transfers.view', 'purchases.create'] },
  { path: 'user-shop', label: 'Assign shop to user', any: ['role:admin'] },
];

export const dashboardPath = (path) => `${DASHBOARD}/${path}`;
