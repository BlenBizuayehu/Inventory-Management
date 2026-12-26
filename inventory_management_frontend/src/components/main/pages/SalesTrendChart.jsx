// Daily sales for the last N days: one series, plain SVG, hover/focus tooltip, table view.
import { useState } from 'react';

const W = 640;
const H = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 56 };

const niceMax = (v) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((n) => n >= v);
};

const SalesTrendChart = ({ days, currency, formatMoney }) => {
  const [active, setActive] = useState(null);
  const [asTable, setAsTable] = useState(false);
  const max = niceMax(Math.max(...days.map((d) => d.total), 0));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / days.length;
  const barW = Math.max(4, Math.min(22, slot * 0.58));
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const total = days.reduce((s, d) => s + d.total, 0);
  const hovered = active !== null ? days[active] : null;
  const average = days.length ? total / days.length : 0;

  return (
    <div className="trend-chart">
      <div className="trend-chart-tools">
        <button type="button" className="link-button" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
          {asTable ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {asTable ? (
        <table className="data-table compact">
          <thead><tr><th>Date</th><th>Sales</th><th>Total ({currency})</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}><td>{d.label}</td><td>{d.transactions}</td><td>{formatMoney(d.total)}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="trend-chart-plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Daily sales for the last ${days.length} days, ${formatMoney(total)} ${currency} in total`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="trend-grid" />
                <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="trend-axis">{formatMoney(t, true)}</text>
              </g>
            ))}
            {days.map((d, i) => {
              const x = PAD.left + i * slot + (slot - barW) / 2;
              const h = Math.max(0, PAD.top + plotH - y(d.total));
              const r = Math.min(4, barW / 2, h);
              const top = PAD.top + plotH - h;
              return (
                <g key={d.date}>
                  {h > 0 && (
                    <path
                      className={`trend-bar ${active === i ? 'is-active' : ''}`}
                      d={`M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`}
                    />
                  )}
                  <rect
                    x={PAD.left + i * slot}
                    y={PAD.top}
                    width={slot}
                    height={plotH}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${d.label}: ${formatMoney(d.total)} ${currency}, ${d.transactions} sales`}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                  />
                  {(i % Math.ceil(days.length / 7) === 0 || i === days.length - 1) && (
                    <text x={PAD.left + i * slot + slot / 2} y={H - 8} textAnchor="middle" className="trend-axis">{d.short}</text>
                  )}
                </g>
              );
            })}
            <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + plotH} y2={PAD.top + plotH} className="trend-baseline" />
            {average > 0 && (
              <g className="trend-average">
                <line x1={PAD.left} x2={W - PAD.right} y1={y(average)} y2={y(average)} />
                <text x={W - PAD.right} y={y(average) - 6} textAnchor="end">Average {formatMoney(average, true)}</text>
              </g>
            )}
          </svg>
          {hovered && (
            <div
              className="trend-tooltip"
              style={{ left: `${((PAD.left + active * slot + slot / 2) / W) * 100}%` }}
              role="status"
            >
              <strong>{hovered.label}</strong>
              <span>{formatMoney(hovered.total)} {currency}</span>
              <span>{hovered.transactions} {hovered.transactions === 1 ? 'sale' : 'sales'}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SalesTrendChart;
