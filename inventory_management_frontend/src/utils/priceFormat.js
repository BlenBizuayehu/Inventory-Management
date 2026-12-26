// Money in the configured currency, and margin only when a buy price is known.
// 1234.5 -> "1,234.50"
export const amount = (value) => (Number(value) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatMoney = (value, currency) => (typeof value === 'number' && Number.isFinite(value) ? `${currency} ${amount(value)}` : 'n/a');

export const marginText = (sell, buy) => (typeof sell === 'number' && typeof buy === 'number' && buy > 0
  ? `${(((sell - buy) / buy) * 100).toFixed(2)}%`
  : 'n/a');
