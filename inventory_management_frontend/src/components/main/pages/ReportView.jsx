// Renders a report returned by /api/reports/* (summary, tables, notes) — the same data the
// PDF and Excel downloads are made from.
import { formatValue } from '../../../utils/reportFormat';
import { StatusMessage } from '../../system/StatusMessage';

const ReportView = ({ report }) => (
  <section className="card report-view" aria-label={report.title}>
    <h2>{report.title}</h2>
    <p className="report-period">
      {report.period ? `Period: ${report.period.startDate} to ${report.period.endDate}` : 'Current stock (no period)'}
      {' · '}Currency: {report.currency}
    </p>
    <div className="summary-grid">
      {report.summary.map((s) => (
        <div className="summary-item" key={s.label}>
          <span>{s.label}</span>
          <strong>{formatValue(s.value, s.type, report.currency)}</strong>
        </div>
      ))}
    </div>
    {report.tables.map((table) => (
      <div className="data-table-wrap" key={table.key}>
        <h3>{table.title}</h3>
        {table.rows.length === 0 ? (
          <StatusMessage type="empty">No records for this selection.</StatusMessage>
        ) : (
          <table className="data-table">
            <thead>
              <tr>{table.columns.map((c) => <th key={c.key} className={c.type === 'money' || c.type === 'number' ? 'num' : ''}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i}>
                  {table.columns.map((c) => (
                    <td key={c.key} className={c.type === 'money' || c.type === 'number' ? 'num' : ''}>{formatValue(row[c.key], c.type, report.currency)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    ))}
    {report.notes.length > 0 && (
      <ul className="report-notes">
        {report.notes.map((n) => <li key={n}>{n}</li>)}
      </ul>
    )}
  </section>
);

export default ReportView;
