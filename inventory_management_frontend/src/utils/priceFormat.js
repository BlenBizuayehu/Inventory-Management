// Money in the configured currency, and margin only when a buy price is known.
export const formatMoney = (value, currency) => (typeof value === 'number' && Number.isFinite(value) ? `${currency} ${value.toFixed(2)}` : 'n/a');

export const marginText = (sell, buy) => (typeof sell === 'number' && typeof buy === 'number' && buy > 0
  ? `${(((sell - buy) / buy) * 100).toFixed(2)}%`
  : 'n/a');
