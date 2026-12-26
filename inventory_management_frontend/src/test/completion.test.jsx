import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  default: { get: vi.fn() },
  errorMessage: (err, fallback) => fallback,
  ASSET_BASE_URL: '',
  API_BASE_URL: '/api',
}));

import api from '../api';
import MainDashboard from '../components/main/pages/MainDashboard';
import ProtectedRoute from '../components/system/ProtectedRoute';
import { AuthContext } from '../context/AuthContext';
import { formatMoney, marginText } from '../utils/priceFormat';
import { currentToken, tokenExpired } from '../utils/session';

const base64url = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (payload) => `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url(payload)}.signature`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

const owner = { role: 'owner' };
const cashier = { role: 'staff', permissions: { sales: { create: true } } };

const renderAt = (user, path, ui) => render(
  <AuthContext.Provider value={{ currentUser: user, loading: false, login() {}, logout() {}, refresh() {} }}>
    <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
  </AuthContext.Provider>,
);

beforeEach(() => localStorage.clear());
afterEach(() => vi.clearAllMocks());

describe('price formatting', () => {
  it('shows money with the configured currency and n/a for missing values', () => {
    expect(formatMoney(12.5, 'ETB')).toBe('ETB 12.50');
    expect(formatMoney(0, 'USD')).toBe('USD 0.00');
    expect(formatMoney(undefined, 'ETB')).toBe('n/a');
    expect(formatMoney(Number.NaN, 'ETB')).toBe('n/a');
  });

  it('has no margin when the buy price is zero or missing', () => {
    expect(marginText(120, 100)).toBe('20.00%');
    expect(marginText(120, 0)).toBe('n/a');
    expect(marginText(120, undefined)).toBe('n/a');
    expect(marginText(undefined, 100)).toBe('n/a');
  });
});

describe('token expiry', () => {
  it('reads the exp claim', () => {
    expect(tokenExpired(jwt({ exp: nowSeconds() - 10 }))).toBe(true);
    expect(tokenExpired(jwt({ exp: nowSeconds() + 3600 }))).toBe(false);
    expect(tokenExpired(jwt({ id: 'no-exp' }))).toBe(false);
    // Unreadable tokens are left for the server to reject.
    expect(tokenExpired('not-a-jwt')).toBe(false);
    expect(tokenExpired(null)).toBe(false);
  });

  it('clears an expired session and keeps a valid one', () => {
    localStorage.setItem('token', jwt({ exp: nowSeconds() - 1 }));
    localStorage.setItem('user', JSON.stringify(owner));
    expect(currentToken()).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();

    const valid = jwt({ exp: nowSeconds() + 3600 });
    localStorage.setItem('token', valid);
    expect(currentToken()).toBe(valid);
  });

  it('sends a user with an expired token to the login page', () => {
    localStorage.setItem('token', jwt({ exp: nowSeconds() - 1 }));
    renderAt(owner, '/owner/dashboard/sales', (
      <Routes>
        <Route path="/login" element={<p>login page</p>} />
        <Route path="/owner/dashboard/sales" element={<ProtectedRoute><p>secret</p></ProtectedRoute>} />
      </Routes>
    ));
    expect(screen.getByText('login page')).toBeTruthy();
    expect(screen.queryByText('secret')).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
  });
});

describe('lazy dashboard routes', () => {
  const dashboard = (
    <Routes>
      <Route path="/login" element={<p>login page</p>} />
      <Route path="/owner/dashboard/*" element={<MainDashboard />} />
    </Routes>
  );

  const mockTransfers = () => {
    api.get.mockImplementation((url) => {
      if (url === '/transfers') {
        return Promise.resolve({ data: { data: [
          { _id: 't-old', transferDate: '2024-01-02', fromLocation: 's1', toLocation: 'h1', products: [{ packs: 2, piecesPerPack: 10, pieces: 1 }] },
          { _id: 't-new', transferDate: '2025-03-04', fromLocation: 's1', toLocation: 'h1', products: [{ pieces: 5 }] },
        ] } });
      }
      if (url === '/transfers/historical') return Promise.resolve({ data: { data: [{ _id: 't-old' }] } });
      if (url === '/transfers/locations') {
        return Promise.resolve({ data: { data: { stores: [{ id: 's1', name: 'Main store' }], shops: [{ id: 'h1', name: 'Shop one' }] } } });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    });
  };

  it('loads a page on demand and marks historical transfers', async () => {
    localStorage.setItem('token', jwt({ exp: nowSeconds() + 3600 }));
    mockTransfers();
    renderAt(owner, '/owner/dashboard/transfers/records', dashboard);

    expect(await screen.findByRole('heading', { name: /transfer records/i })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toMatch(/1 transfer\(s\) were recorded before batch tracking/);

    const [, oldRow, newRow] = screen.getAllByRole('row');
    expect(within(oldRow).getByText('Historical')).toBeTruthy();
    expect(within(oldRow).getByText('21')).toBeTruthy();
    expect(within(oldRow).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(newRow).getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(within(newRow).getByText('Main store')).toBeTruthy();
  });

  it('keeps route permissions on lazy pages', async () => {
    localStorage.setItem('token', jwt({ exp: nowSeconds() + 3600 }));
    renderAt(cashier, '/owner/dashboard/transfers/records', dashboard);
    expect(await screen.findByText(/does not have access to this page/)).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('shows the not-found page for unknown dashboard paths', async () => {
    localStorage.setItem('token', jwt({ exp: nowSeconds() + 3600 }));
    renderAt(owner, '/owner/dashboard/no-such-page', dashboard);
    expect(await screen.findByText('Page not found')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go back' }).getAttribute('href')).toBe('/owner/dashboard/overview');
  });
});
