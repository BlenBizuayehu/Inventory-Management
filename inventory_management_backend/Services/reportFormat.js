// Formatting shared by the PDF and Excel report renderers (and mirrored by the web page),
// so every format shows the same text for the same value.
const formatValue = (value, type, currency) => {
  if (value === null || value === undefined || value === '') return type === 'money' ? 'n/a' : '';
  if (type === 'money') return `${currency} ${Number(value).toFixed(2)}`;
  if (type === 'number') return Number.isInteger(value) ? String(value) : Number(value).toFixed(2);
  if (type === 'date') return String(value).length > 10 ? String(value).replace('T', ' ').slice(0, 16) : String(value);
  return String(value);
};

const periodText = (report) => (report.period
  ? `Period: ${report.period.startDate} to ${report.period.endDate}`
  : 'Current stock (no period)');

module.exports = { formatValue, periodText };
