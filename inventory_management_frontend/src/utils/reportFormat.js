// Same formatting as the backend's Services/reportFormat.js, so the screen shows exactly
// what the PDF prints for each value.
export const formatValue = (value, type, currency) => {
  if (value === null || value === undefined || value === '') return type === 'money' ? 'n/a' : '';
  if (type === 'money') return `${currency} ${Number(value).toFixed(2)}`;
  if (type === 'number') return Number.isInteger(value) ? String(value) : Number(value).toFixed(2);
  if (type === 'date') return String(value).length > 10 ? String(value).replace('T', ' ').slice(0, 16) : String(value);
  return String(value);
};
