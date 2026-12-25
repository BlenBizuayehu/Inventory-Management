import { render, screen, within } from '@testing-library/react';
import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';
import { errorMessage } from '../api';
import ReportView from '../components/main/pages/ReportView';
import { formatValue } from '../utils/reportFormat';

const require = createRequire(import.meta.url);
const backend = require('../../../inventory_management_backend/Services/reportFormat.js');

const report = {
  title: 'Sales Report', currency: 'ETB', period: { startDate: '2026-01-01', endDate: '2026-01-31' },
  summary: [{ label: 'Transactions', value: 3, type: 'number' }, { label: 'Total sales (ETB)', value: 78.5, type: 'money' }],
  tables: [
    { key: 'byShop', title: 'Sales by shop', columns: [{ key: 'shop', label: 'Shop', type: 'text' }, { key: 'total', label: 'Total', type: 'money' }], rows: [{ shop: 'Shop A', total: 67 }] },
    { key: 'empty', title: 'Nothing here', columns: [{ key: 'x', label: 'X', type: 'text' }], rows: [] },
  ],
  notes: ['Days are calendar days in UTC.'],
};

describe('report formatting', () => {
  it('matches the backend (and therefore the PDF) for every type', () => {
    const cases = [[78.5, 'money'], [null, 'money'], [3, 'number'], [2.345, 'number'], ['2026-01-05', 'date'], ['2026-01-05T10:20:30.000Z', 'date'], ['Shop A', 'text'], [undefined, 'text']];
    for (const [v, t] of cases) expect(formatValue(v, t, 'ETB')).toBe(backend.formatValue(v, t, 'ETB'));
  });

  it('renders summary, rows, empty tables and notes', () => {
    render(<ReportView report={report} />);
    expect(screen.getByText('ETB 78.50')).toBeTruthy();
    const table = screen.getByText('Sales by shop').parentElement;
    expect(within(table).getByText('Shop A')).toBeTruthy();
    expect(within(table).getByText('ETB 67.00')).toBeTruthy();
    expect(screen.getByText('No records for this selection.')).toBeTruthy();
    expect(screen.getByText('Days are calendar days in UTC.')).toBeTruthy();
  });
});

describe('errorMessage', () => {
  it('prefers the API error, then message, then fallback', () => {
    expect(errorMessage({ response: { data: { error: 'Insufficient stock' } } })).toBe('Insufficient stock');
    expect(errorMessage({ response: { data: { message: 'Supplier not found' } } })).toBe('Supplier not found');
    expect(errorMessage({}, 'fallback')).toBe('fallback');
  });
});
