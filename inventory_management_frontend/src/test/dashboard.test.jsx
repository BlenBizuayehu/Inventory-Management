import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  default: { get: vi.fn() },
  errorMessage: (err, fallback) => fallback,
  ASSET_BASE_URL: 'https://api.example.test',
  API_BASE_URL: '/api',
}));

import api from '../api';
import DashboardHome from '../components/main/pages/DashboardHome';
import ProductImage from '../components/system/ProductImage';
import { AuthContext } from '../context/AuthContext';
import { describeActivity } from '../utils/activity';
import { imageSource, labelFor, packageFor } from '../utils/productVisual';

afterEach(() => vi.clearAllMocks());

const today = new Date().toISOString().slice(0, 10);

const respond = (routes) => api.get.mockImplementation((url) => {
  const key = Object.keys(routes).find((k) => url.startsWith(k));
  return key ? Promise.resolve({ data: routes[key] }) : Promise.reject(new Error(`unexpected ${url}`));
});

const renderAs = (user) => render(
  <AuthContext.Provider value={{ currentUser: user, loading: false, login() {}, logout() {}, refresh() {} }}>
    <MemoryRouter><DashboardHome /></MemoryRouter>
  </AuthContext.Provider>,
);

describe('product visuals', () => {
  it('matches the package to the product category', () => {
    expect(packageFor('Greases').shape).toBe('tub');
    expect(packageFor('Hydraulic Oil').shape).toBe('drum');
    expect(packageFor('Heavy Duty Engine Oil').shape).toBe('jerrycan');
    expect(packageFor('Passenger Car Engine Oil').shape).toBe('bottle');
    expect(packageFor('Brake, Coolant & Specialty Fluids').shape).toBe('slim');
    expect(packageFor('Transmission & Gear Oil').family).toBe('Transmission');
    expect(packageFor('', 'Unnamed thing').family).toBe('Lubricant');
  });

  it('labels the package with the product line and grade', () => {
    expect(labelFor('QUARTZ 5000 SL 20W-50')).toEqual({ line: 'QUARTZ 5000 SL', grade: '20W-50' });
    expect(labelFor('Hydransafe HFDU 46')).toEqual({ line: 'Hydransafe HFDU', grade: '46' });
    expect(labelFor('Carter EP 220').grade).toBe('EP 220');
  });

  it('only uses safe image names', () => {
    expect(imageSource('photo_1-2.webp', 'https://a.test')).toBe('https://a.test/uploads/photo_1-2.webp');
    expect(imageSource('profile-1.jpg', 'https://a.test')).toBeNull();
    expect(imageSource('../secret.png', 'https://a.test')).toBeNull();
    expect(imageSource('page.html', 'https://a.test')).toBeNull();
    expect(imageSource('', 'https://a.test')).toBeNull();
  });

  it('shows the photo, and the illustration when the photo fails or is missing', () => {
    const { rerender } = render(<ProductImage product={{ name: 'Quartz 7000 10W-40', imageUrl: 'photo_a-1.jpg' }} category="Passenger Car Engine Oil" />);
    const img = screen.getByRole('img', { name: 'Quartz 7000 10W-40' });
    expect(img.getAttribute('src')).toBe('https://api.example.test/uploads/photo_a-1.jpg');
    expect(img.getAttribute('loading')).toBe('lazy');
    fireEvent.error(img);
    expect(screen.getByRole('img', { name: /engine oil package illustration/i })).toBeTruthy();

    rerender(<ProductImage product={{ name: 'Multis EP 2' }} category="Greases" />);
    expect(screen.getByRole('img', { name: /grease package illustration/i })).toBeTruthy();
  });
});

describe('activity descriptions', () => {
  it('describes each activity type', () => {
    expect(describeActivity({ type: 'sale', quantity: 3, product: { name: 'Quartz' }, shop: { name: 'Bole' } })).toBe('Sold 3 × Quartz at Bole');
    expect(describeActivity({ type: 'transfer', quantity: 5, product: { name: 'Rubia' }, store: { name: 'Main' }, shop: { name: 'Bole' } }))
      .toBe('Transferred 5 × Rubia from Main to Bole');
    expect(describeActivity({ type: 'transfer', quantity: 2, product: { name: 'Rubia' }, store: { name: 'Main' }, transferCorrection: 'x' }))
      .toBe('Returned 2 × Rubia to Main (correction)');
  });
});

describe('dashboard home', () => {
  const owner = { role: 'owner', username: 'abebe' };

  it('shows indicators, trend, alerts, top products, activity and quick actions for an owner', async () => {
    respond({
      '/products': { data: [{ _id: 'p1', name: 'Quartz 7000 10W-40', category: 'c1' }] },
      '/categories': { data: [{ _id: 'c1', name: 'Passenger Car Engine Oil' }] },
      '/inventory/activities': { data: [{ _id: 'a1', type: 'sale', quantity: 2, product: { name: 'Quartz 7000 10W-40' }, shop: { name: 'Bole' }, createdAt: new Date().toISOString() }] },
      '/reports/sales': {
        data: {
          currency: 'ETB',
          summary: [],
          tables: [
            { key: 'daily', rows: [{ date: today, currency: 'ETB', transactions: 2, total: 1500 }] },
            { key: 'topProducts', rows: [{ product: 'Quartz 7000 10W-40', currency: 'ETB', quantity: 4, revenue: 1500 }] },
          ],
        },
      },
      '/reports/inventory': {
        data: {
          currency: 'ETB',
          summary: [{ label: 'Low stock lines', value: 1 }, { label: 'Out of stock lines', value: 0 }],
          tables: [{ key: 'lowStock', rows: [{ product: 'Quartz 7000 10W-40', location: 'Bole', quantity: 3, reorderLevel: 10, status: 'Low stock' }] }],
        },
      },
      '/credits': { data: [{ totalAmount: 1000, amountPaid: 250 }] },
      '/transfers/historical': { data: [{ _id: 't1', correctedAt: null }] },
    });
    renderAs(owner);

    expect(await screen.findByText('Sales, last 7 days')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/abebe/);
    expect(screen.getByText('1,500.00 ETB')).toBeTruthy();
    expect(screen.getByText('750.00 ETB')).toBeTruthy();
    expect(screen.getByText('3 left')).toBeTruthy();
    expect(screen.getByText('Sold 2 × Quartz 7000 10W-40 at Bole')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toMatch(/1 transfer\(s\)/);
    expect(screen.getByRole('img', { name: /daily sales for the last 14 days/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }));
    expect(screen.getAllByRole('row')).toHaveLength(15);

    const actions = within(screen.getByRole('navigation', { name: 'Quick actions' }));
    expect(actions.getByRole('link', { name: /record a sale/i }).getAttribute('href')).toBe('/owner/dashboard/sales');
    expect(screen.getByRole('link', { name: /outstanding credit/i }).getAttribute('href')).toBe('/owner/dashboard/credits');
  });

  it('only requests and shows what a cashier may see', async () => {
    respond({
      '/products': { data: [] },
      '/categories': { data: [] },
      '/inventory/activities': { data: [] },
    });
    renderAs({ role: 'staff', username: 'kassa', permissions: { sales: { create: true } } });

    expect(await screen.findByText('Products in catalogue')).toBeTruthy();
    const urls = api.get.mock.calls.map(([u]) => u);
    expect(urls.some((u) => u.startsWith('/reports') || u.startsWith('/credits') || u.startsWith('/transfers'))).toBe(false);
    expect(screen.queryByText('Sales, last 7 days')).toBeNull();
    expect(screen.queryByText('Stock alerts')).toBeNull();
    const actions = within(screen.getByRole('navigation', { name: 'Quick actions' }));
    expect(actions.getByRole('link', { name: /record a sale/i })).toBeTruthy();
    expect(actions.queryByRole('link', { name: /purchase invoice/i })).toBeNull();
    expect(screen.getByText(/will show up here as they happen/)).toBeTruthy();
  });
});
