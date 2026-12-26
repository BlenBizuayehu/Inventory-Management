// First screen after sign-in: business indicators, sales trend, stock alerts, top products,
// quick actions and recent activity. Each block loads only what the user may see; a block
// whose data is not permitted or fails to load is left out rather than shown empty.
import { useEffect, useMemo, useState } from 'react';
import {
  FaArrowRight, FaBoxOpen, FaCashRegister, FaChartLine, FaExchangeAlt, FaExclamationTriangle,
  FaFileInvoice, FaHandHoldingUsd, FaPlus, FaReceipt, FaShoppingCart, FaStore, FaTruckLoading,
} from 'react-icons/fa';
import { Link } from 'react-router-dom';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { can } from '../../../hooks/usePermissions';
import { describeActivity } from '../../../utils/activity';
import ProductImage from '../../system/ProductImage';
import './DashboardHome.css';
import SalesTrendChart from './SalesTrendChart';

const BASE = '/owner/dashboard';
const TREND_DAYS = 14;

const dayKey = (d) => d.toISOString().slice(0, 10);
const lastDays = (n, now = new Date()) => {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return Array.from({ length: n }, (_, i) => new Date(end.getTime() - (n - 1 - i) * 86400000));
};

const money = (v, short = false) => {
  const n = Number(v) || 0;
  if (short && Math.abs(n) >= 1000) {
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  }
  return n.toLocaleString('en-US', { minimumFractionDigits: short ? 0 : 2, maximumFractionDigits: short ? 0 : 2 });
};

const relativeTime = (value, now = Date.now()) => {
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.round((now - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const ACTIVITY_ICON = { sale: <FaShoppingCart />, transfer: <FaExchangeAlt />, receipt: <FaTruckLoading />, placement: <FaStore /> };

const table = (report, key) => report?.tables?.find((t) => t.key === key)?.rows || [];
const summary = (report, prefix) => report?.summary?.find((s) => s.label.startsWith(prefix))?.value;

const Skeleton = ({ lines = 3, tall = false }) => (
  <div className={`dash-skeleton ${tall ? 'tall' : ''}`} aria-hidden="true">
    {Array.from({ length: lines }, (_, i) => <span key={i} />)}
  </div>
);

const DashboardHome = () => {
  const { currentUser } = useAuth();
  const allowed = (p) => can(currentUser, p);
  const canReports = allowed('reports.view');
  const canCredits = currentUser?.role === 'owner' || currentUser?.role === 'admin' || allowed('sales.view');
  const canTransfers = allowed('transfers.view');

  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let live = true;
    const days = lastDays(TREND_DAYS);
    const range = `startDate=${dayKey(days[0])}&endDate=${dayKey(days[days.length - 1])}`;
    // Requests start only when permitted; a failed one leaves its block out.
    const optional = (ok, request) => (ok ? request().then((r) => r.data).catch(() => null) : Promise.resolve(null));
    Promise.all([
      optional(true, () => api.get('/products')),
      optional(true, () => api.get('/categories')),
      optional(true, () => api.get('/inventory/activities?limit=8')),
      optional(canReports, () => api.get(`/reports/sales?${range}`)),
      optional(canReports, () => api.get('/reports/inventory')),
      optional(canCredits, () => api.get('/credits?status=Outstanding')),
      optional(canTransfers, () => api.get('/transfers/historical')),
    ]).then(([products, categories, activities, sales, inventory, credits, historical]) => {
      if (!live) return;
      setState({
        loading: false,
        days,
        products: products?.data || null,
        categories: categories?.data || [],
        activities: activities?.data || null,
        sales: sales?.data || null,
        inventory: inventory?.data || null,
        credits: credits?.data || null,
        historical: historical?.data || null,
      });
    });
    return () => { live = false; };
  }, [canReports, canCredits, canTransfers]);

  const view = useMemo(() => {
    if (state.loading) return null;
    const categoryName = new Map((state.categories || []).map((c) => [String(c._id), c.name]));
    const productByName = new Map((state.products || []).map((p) => [p.name, p]));
    const currency = state.sales?.currency || state.inventory?.currency || '';

    let trend = null;
    if (state.sales) {
      const rows = table(state.sales, 'daily').filter((r) => !currency || r.currency === currency);
      const byDay = new Map(rows.map((r) => [String(r.date).slice(0, 10), r]));
      trend = state.days.map((d) => {
        const row = byDay.get(dayKey(d));
        return {
          date: dayKey(d),
          label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }),
          short: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
          total: row?.total || 0,
          transactions: row?.transactions || 0,
        };
      });
    }
    const week = trend ? trend.slice(-7).reduce((s, d) => s + d.total, 0) : null;
    const prevWeek = trend ? trend.slice(0, 7).reduce((s, d) => s + d.total, 0) : null;
    const change = week !== null && prevWeek > 0 ? ((week - prevWeek) / prevWeek) * 100 : null;

    const outstanding = state.credits
      ? state.credits.reduce((s, c) => s + Math.max(0, (c.totalAmount || 0) - (c.amountPaid || 0)), 0)
      : null;

    const alerts = table(state.inventory, 'lowStock')
      .slice()
      .sort((a, b) => (a.quantity - b.quantity))
      .slice(0, 6);
    const lowCount = state.inventory ? (summary(state.inventory, 'Low stock') || 0) + (summary(state.inventory, 'Out of stock') || 0) : null;
    const top = table(state.sales, 'topProducts').filter((r) => !currency || r.currency === currency).slice(0, 5);
    const uncorrected = state.historical ? state.historical.filter((t) => !t.correctedAt).length : 0;

    return { categoryName, productByName, currency, trend, week, change, outstanding, alerts, lowCount, top, uncorrected };
  }, [state]);

  const firstName = currentUser?.username ? currentUser.username.split(/[\s._-]/)[0] : '';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  const imageFor = (name) => {
    const product = view?.productByName.get(name);
    return <ProductImage product={product || { name }} category={view?.categoryName.get(String(product?.category)) || ''} size="xs" />;
  };

  const actions = [
    allowed('sales.create') && { to: `${BASE}/sales`, icon: <FaCashRegister />, label: 'Record a sale' },
    allowed('purchases.create') && { to: `${BASE}/invoices/new`, icon: <FaFileInvoice />, label: 'New purchase invoice' },
    allowed('transfers.view') && { to: `${BASE}/transfer`, icon: <FaExchangeAlt />, label: 'Transfer stock' },
    canCredits && { to: `${BASE}/credits`, icon: <FaHandHoldingUsd />, label: 'Collect a payment' },
    { to: `${BASE}/products`, icon: <FaPlus />, label: 'Products' },
    canReports && { to: `${BASE}/reports`, icon: <FaChartLine />, label: 'Reports' },
  ].filter(Boolean);

  const kpis = view ? [
    view.week !== null && {
      to: `${BASE}/sales/all`, tone: 'blue', icon: <FaReceipt />, label: 'Sales, last 7 days',
      value: `${money(view.week)} ${view.currency}`,
      note: view.change === null ? 'No sales in the week before' : `${view.change >= 0 ? '▲' : '▼'} ${Math.abs(view.change).toFixed(0)}% vs previous 7 days`,
      noteTone: view.change === null ? '' : view.change >= 0 ? 'up' : 'down',
    },
    view.outstanding !== null && {
      to: `${BASE}/credits`, tone: 'orange', icon: <FaHandHoldingUsd />, label: 'Outstanding credit',
      value: `${money(view.outstanding)} ${view.currency}`,
      note: `${state.credits.length} open ${state.credits.length === 1 ? 'balance' : 'balances'}`,
    },
    view.lowCount !== null && {
      to: `${BASE}/reports`, tone: view.lowCount ? 'red' : 'green', icon: <FaExclamationTriangle />, label: 'Low or out of stock',
      value: view.lowCount, note: view.lowCount ? 'Shop stock lines needing attention' : 'All shop stock above reorder level',
    },
    state.products && {
      to: `${BASE}/allproducts`, tone: 'navy', icon: <FaBoxOpen />, label: 'Products in catalogue',
      value: state.products.length, note: `${state.categories.length} categories`,
    },
  ].filter(Boolean) : [];

  return (
    <div className="dash-home">
      <header className="dash-welcome">
        <div>
          <p className="dash-date">{today}</p>
          <h1>{greeting}{firstName ? `, ${firstName}` : ''}</h1>
          <p className="dash-subtitle">Here is how stock, sales and payments stand across your locations.</p>
        </div>
        {actions.length > 0 && (
          <nav className="dash-actions" aria-label="Quick actions">
            {actions.map((a, i) => (
              <Link key={a.to} to={a.to} className={`dash-action ${i === 0 ? 'primary' : ''}`}>
                <span className="dash-action-icon">{a.icon}</span>{a.label}
              </Link>
            ))}
          </nav>
        )}
      </header>

      {state.loading ? (
        <div className="dash-kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="dash-kpi"><Skeleton lines={3} /></div>)}</div>
      ) : kpis.length > 0 && (
        <div className="dash-kpis">
          {kpis.map((k) => (
            <Link key={k.label} to={k.to} className={`dash-kpi tone-${k.tone}`}>
              <span className="dash-kpi-icon">{k.icon}</span>
              <span className="dash-kpi-label">{k.label}</span>
              <strong className="dash-kpi-value">{k.value}</strong>
              <span className={`dash-kpi-note ${k.noteTone || ''}`}>{k.note}</span>
              <FaArrowRight className="dash-kpi-go" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}

      {!state.loading && view?.uncorrected > 0 && (
        <div className="historical-note" role="note">
          {view.uncorrected} transfer(s) recorded before batch tracking still need a correction.{' '}
          <Link to={`${BASE}/transfers/records`}>Review transfers</Link>
        </div>
      )}

      <div className="dash-grid">
        {(state.loading || view?.trend) && (
          <section className="dash-card area-chart">
            <div className="dash-card-head">
              <h2>Sales, last {TREND_DAYS} days</h2>
              {view?.currency && <span className="dash-muted">{view.currency}, incl. VAT</span>}
            </div>
            {state.loading ? <Skeleton tall /> : (
              view.trend.some((d) => d.total > 0)
                ? <SalesTrendChart days={view.trend} currency={view.currency} formatMoney={money} />
                : <p className="dash-empty"><FaReceipt /> No sales in the last {TREND_DAYS} days yet. Recorded sales appear here.</p>
            )}
          </section>
        )}

        {(state.loading || state.inventory) && (
          <section className="dash-card area-alerts">
            <div className="dash-card-head">
              <h2>Stock alerts</h2>
              {canReports && <Link to={`${BASE}/reports`} className="dash-link">Inventory report</Link>}
            </div>
            {state.loading ? <Skeleton lines={4} /> : view.alerts.length === 0 ? (
              <p className="dash-empty ok">All shop stock is above its reorder level.</p>
            ) : (
              <ul className="dash-list">
                {view.alerts.map((r) => (
                  <li key={`${r.location}-${r.product}`}>
                    {imageFor(r.product)}
                    <div className="dash-list-main">
                      <strong>{r.product}</strong>
                      <span className="dash-muted">{r.location}</span>
                      <span className="stock-meter" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, r.reorderLevel ? (r.quantity / r.reorderLevel) * 100 : 0)}%` }} />
                      </span>
                    </div>
                    <span className={`stock-chip ${r.status === 'Out of stock' ? 'out' : 'low'}`}>
                      <FaExclamationTriangle aria-hidden="true" /> {r.status === 'Out of stock' ? 'Out' : `${r.quantity} left`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {(state.loading || state.sales) && (
          <section className="dash-card area-top">
            <div className="dash-card-head"><h2>Top products</h2><span className="dash-muted">last {TREND_DAYS} days</span></div>
            {state.loading ? <Skeleton lines={4} /> : view.top.length === 0 ? (
              <p className="dash-empty">Best sellers appear here once sales are recorded.</p>
            ) : (
              <ol className="dash-list ranked">
                {view.top.map((r) => (
                  <li key={r.product}>
                    {imageFor(r.product)}
                    <div className="dash-list-main">
                      <strong>{r.product}</strong>
                      <span className="rank-bar" aria-hidden="true"><span style={{ width: `${(r.revenue / view.top[0].revenue) * 100}%` }} /></span>
                    </div>
                    <span className="dash-figure">{money(r.revenue, true)}<small>{r.quantity} pcs</small></span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {(state.loading || state.activities) && (
          <section className="dash-card area-activity">
            <div className="dash-card-head"><h2>Recent activity</h2></div>
            {state.loading ? <Skeleton lines={5} /> : state.activities.length === 0 ? (
              <p className="dash-empty">Purchases, transfers and sales will show up here as they happen.</p>
            ) : (
              <ul className="dash-timeline">
                {state.activities.map((a) => (
                  <li key={a._id || a.id} className={`type-${a.type}`}>
                    <span className="dash-timeline-icon">{ACTIVITY_ICON[a.type] || <FaBoxOpen />}</span>
                    <div>
                      <span>{describeActivity(a)}</span>
                      <small className="dash-muted">{relativeTime(a.createdAt || a.date)}{a.user?.username ? ` · ${a.user.username}` : ''}</small>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default DashboardHome;
