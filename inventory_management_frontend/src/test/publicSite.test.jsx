import { fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import DemoPage from '../components/LandingPage/pages/DemoPage';
import AppShell from '../components/main/components/AppShell';
import { AuthContext } from '../context/AuthContext';
import Homepage from '../components/LandingPage/pages/Homepage';
import ProductDetailPage from '../components/LandingPage/pages/ProductDetailPage';
import ProductsPage from '../components/LandingPage/pages/ProductsPage';
import { isDemoUser } from '../utils/demo';
import {
  APPLICATIONS, CATEGORIES, FEATURED, PRODUCTS, RANGES, filterProducts, viscosityOf,
} from '../utils/publicCatalogue';

const at = (path, element, pattern = path.split('?')[0]) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path={pattern} element={element} /></Routes>
  </MemoryRouter>,
);

describe('public catalogue data', () => {
  it('is an exact copy of the backend catalogue file', () => {
    const backend = readFileSync(resolve(process.cwd(), '../inventory_management_backend/data/totalenergies-catalogue.json'), 'utf8');
    const frontend = readFileSync(resolve(process.cwd(), 'src/data/totalenergies-catalogue.json'), 'utf8');
    expect(JSON.parse(frontend)).toEqual(JSON.parse(backend));
  });

  it('maps every range, application and featured product to real catalogue entries', () => {
    const categories = new Set(CATEGORIES.map((c) => c.name));
    for (const group of [...RANGES, ...APPLICATIONS]) {
      expect(group.categories.every((c) => categories.has(c))).toBe(true);
      expect(group.count).toBeGreaterThan(0);
    }
    for (const r of RANGES) expect(PRODUCTS.some((p) => p.name === r.example)).toBe(true);
    expect(FEATURED.length).toBeGreaterThanOrEqual(6);
  });

  it('reads only SAE viscosity grades from names', () => {
    expect(viscosityOf('QUARTZ 5000 SL 20W-50')).toBe('20W-50');
    expect(viscosityOf('AZOLLA ZS 46')).toBe('');
  });

  it('filters by family, application, category and text', () => {
    expect(filterProducts({ range: 'multis' }).every((p) => p.category === 'Greases')).toBe(true);
    expect(filterProducts({ use: 'motorcycle' }).map((p) => p.category)).toEqual(['Motorcycle Engine Oil', 'Motorcycle Engine Oil']);
    expect(filterProducts({ category: 'turbine-oil' })).toHaveLength(2);
    expect(filterProducts({ q: 'rubia tir' })).toHaveLength(2);
    expect(filterProducts({ range: 'unknown' })).toHaveLength(PRODUCTS.length);
  });
});

describe('public pages', () => {
  it('home page shows every section and links the ranges to the catalogue', () => {
    at('/', <Homepage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Powering Performance/);
    expect(screen.getByRole('link', { name: /Explore Our Products/ }).getAttribute('href')).toBe('/products');
    for (const r of RANGES) {
      expect(document.querySelector(`a[href="/products?range=${r.key}"]`)).not.toBeNull();
    }
    for (const a of APPLICATIONS) {
      expect(document.querySelector(`a[href="/products?use=${a.key}"]`)).not.toBeNull();
    }
    expect(screen.getByRole('link', { name: /Explore Live Demo/ }).getAttribute('href')).toBe('/demo');
    expect(screen.getByText(/Find the Right Product for Your Needs/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Your Company|lubricantspro|123 456/);
  });

  it('featured filter chips narrow the products', () => {
    at('/', <Homepage />);
    const featured = document.getElementById('featured');
    const all = within(featured).getAllByRole('article').length;
    fireEvent.click(within(featured).getByRole('button', { name: 'Greases' }));
    const greases = within(featured).getAllByRole('article');
    expect(greases.length).toBeLessThan(all);
    expect(greases.every((el) => el.textContent.includes('Greases'))).toBe(true);
  });

  it('catalogue applies the filter from the URL and can be cleared', () => {
    at('/products?range=multis', <ProductsPage />);
    const count = PRODUCTS.filter((p) => p.category === 'Greases').length;
    expect(screen.getByText(`${count} of ${PRODUCTS.length} products`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(screen.getByText(`${PRODUCTS.length} of ${PRODUCTS.length} products`)).toBeTruthy();
  });

  it('product page shows the verified facts and the official link', () => {
    const product = PRODUCTS.find((p) => p.grade);
    at(`/products/${product.key}`, <ProductDetailPage />, '/products/:key');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(product.name);
    expect(screen.getByText(product.grade, { selector: 'dd' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Official product page/ }).getAttribute('href')).toBe(product.sourceUrl);
  });

  it('demo page explains, and offers no entry, when no demo server is configured', () => {
    at('/demo', <DemoPage />);
    expect(screen.getByText(/not switched on for this copy of the site/)).toBeTruthy();
    const button = screen.getByRole('button', { name: /Live demo not available yet/ });
    expect(button.disabled).toBe(true);
    expect(screen.queryByText(/password/i)).toBeNull();
    expect(screen.getByText(/Manage users, shop assignments or system settings/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Back to the website/ }).getAttribute('href')).toBe('/');
  });
});

describe('isDemoUser', () => {
  it('trusts only the isDemo flag the demo server sets, not the username', () => {
    expect(isDemoUser({ username: 'demo_visitor', isDemo: true })).toBe(true);
    expect(isDemoUser({ username: 'demo_admin' })).toBe(false);
    expect(isDemoUser({ username: 'owner', isDemo: false })).toBe(false);
    expect(isDemoUser(null)).toBe(false);
  });
});

describe('demo banner in the application', () => {
  const shell = (user) => render(
    <AuthContext.Provider value={{ currentUser: user, loading: false, login() {}, logout() {}, refresh() {} }}>
      <MemoryRouter initialEntries={['/owner/dashboard/overview']}><AppShell><p>page</p></AppShell></MemoryRouter>
    </AuthContext.Provider>,
  );

  it('is shown to demo accounts', () => {
    shell({ username: 'demo_visitor', role: 'admin', permissions: {}, isDemo: true });
    expect(screen.getByRole('note').textContent).toMatch(/Live demo/);
    expect(screen.getByRole('button', { name: 'Exit demo' })).toBeTruthy();
  });

  it('is not shown to other users', () => {
    shell({ username: 'owner', role: 'owner' });
    expect(screen.queryByText(/Live demo/)).toBeNull();
  });
});
