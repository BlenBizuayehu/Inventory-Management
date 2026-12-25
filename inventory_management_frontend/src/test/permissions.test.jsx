import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import Navbar from '../components/main/components/Navbar';
import PermissionWrapper from '../components/system/PermissionWrapper';
import ProtectedRoute from '../components/system/ProtectedRoute';
import { AuthContext } from '../context/AuthContext';
import { can } from '../hooks/usePermissions';

const owner = { role: 'owner' };
const admin = { role: 'admin', permissions: {} };
const cashier = { role: 'staff', permissions: { sales: { create: true } } };

const withUser = (user, ui, path = '/owner/dashboard/sales') => render(
  <AuthContext.Provider value={{ currentUser: user, loading: false, login() {}, logout() {}, refresh() {} }}>
    <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
  </AuthContext.Provider>,
);

describe('can()', () => {
  it('follows the backend roles', () => {
    expect(can(owner, 'userManagement.view')).toBe(true);
    expect(can(admin, 'purchases.create')).toBe(true);
    expect(can(admin, 'userManagement.view')).toBe(false);
    expect(can(admin, 'settings.edit')).toBe(false);
    expect(can(admin, 'role:admin')).toBe(true);
    expect(can(cashier, 'sales.create')).toBe(true);
    expect(can(cashier, 'sales.view')).toBe(false);
    expect(can(cashier, 'role:admin')).toBe(false);
    expect(can(null, 'sales.create')).toBe(false);
  });
});

describe('ProtectedRoute', () => {
  const routes = (any) => (
    <Routes>
      <Route path="/login" element={<p>login page</p>} />
      <Route path="/owner/dashboard/sales" element={<ProtectedRoute any={any}><p>secret</p></ProtectedRoute>} />
    </Routes>
  );

  it('sends signed-out users to the login page', () => {
    withUser(null, routes([]));
    expect(screen.getByText('login page')).toBeTruthy();
  });

  it('shows "Not authorized" without the permission', () => {
    localStorage.setItem('token', 't');
    withUser(cashier, routes(['reports.view']));
    expect(screen.getByText('Not authorized')).toBeTruthy();
    expect(screen.queryByText('secret')).toBeNull();
  });

  it('renders the page with one of the permissions', () => {
    localStorage.setItem('token', 't');
    withUser(cashier, routes(['sales.view', 'sales.create']));
    expect(screen.getByText('secret')).toBeTruthy();
  });
});

describe('navigation', () => {
  it('shows a cashier only the pages they can use', () => {
    localStorage.setItem('token', 't');
    withUser(cashier, <Navbar />);
    const labels = screen.getAllByRole('link').map((a) => a.textContent);
    expect(labels).toEqual(['Inventory', 'Products', 'Sales', 'Customers']);
  });

  it('shows an owner every page', () => {
    localStorage.setItem('token', 't');
    withUser(owner, <Navbar />);
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(
      ['Inventory', 'Products', 'Purchases', 'Transfers', 'Sales', 'Customers', 'Users', 'Reports'],
    );
  });

  it('PermissionWrapper hides actions without the permission', () => {
    withUser(cashier, <><PermissionWrapper requiredPermission="products.delete"><button>Delete</button></PermissionWrapper><PermissionWrapper requiredPermission="sales.create"><button>Sell</button></PermissionWrapper></>);
    expect(screen.queryByText('Delete')).toBeNull();
    expect(screen.getByText('Sell')).toBeTruthy();
  });
});
