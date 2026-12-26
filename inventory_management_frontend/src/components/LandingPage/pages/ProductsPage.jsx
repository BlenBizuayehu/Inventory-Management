import { useMemo } from 'react';
import { FaSearch, FaTimes } from 'react-icons/fa';
import { Link, useSearchParams } from 'react-router-dom';
import ProductTile from '../../site/ProductTile';
import SiteFooter from '../../site/SiteFooter';
import {
  APPLICATIONS, CATALOGUE_CHECKED_ON, CATALOGUE_SOURCE, CATEGORIES, PRODUCTS, RANGES,
  applicationByKey, categoryBySlug, filterProducts, rangeByKey,
} from '../../../utils/publicCatalogue';
import '../../site/site.css';

// Public catalogue. Filters live in the URL (?range=, ?use=, ?category=, ?q=) so the home
// page and footer can link straight to a filtered view.
function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const range = params.get('range') || '';
  const use = params.get('use') || '';
  const category = params.get('category') || '';
  const q = params.get('q') || '';

  const results = useMemo(() => filterProducts({ range, use, category, q }), [range, use, category, q]);

  const active = rangeByKey(range)
    ? { label: `${rangeByKey(range).name}: ${rangeByKey(range).label}` }
    : applicationByKey(use)
      ? { label: applicationByKey(use).title }
      : categoryBySlug(category)
        ? { label: categoryBySlug(category).name }
        : null;

  // Only one family, application or category filter applies at a time; search text is kept.
  const choose = (key, value) => {
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (value) next.set(key, value);
    setParams(next, { replace: true });
  };
  const setSearch = (value) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value); else next.delete('q');
    setParams(next, { replace: true });
  };
  const clearAll = () => setParams(new URLSearchParams(), { replace: true });

  const filterButton = (key, value, label, count, current) => (
    <li key={`${key}-${value}`}>
      <button type="button" className={current === value ? 'is-active' : ''} aria-pressed={current === value} onClick={() => choose(key, current === value ? '' : value)}>
        <span>{label}</span><small>{count}</small>
      </button>
    </li>
  );

  return (
    <div className="lp-site">
      <header className="lp-page-head">
        <div className="lp-container">
          <ol className="lp-crumbs">
            <li><Link to="/">Home</Link></li>
            <li aria-current="page">Products</li>
          </ol>
          <h1>Product catalogue</h1>
          <p>
            Browse the {PRODUCTS.length} TotalEnergies lubricants in our range by product family, by what you need
            them for, or by category.
          </p>
        </div>
      </header>

      <div className="lp-container lp-catalogue">
        <aside className="lp-filters" aria-label="Filter products">
          <div className="lp-filter-group">
            <h2>Product family</h2>
            <ul className="lp-filter-list">
              {RANGES.map((r) => filterButton('range', r.key, r.name, r.count, range))}
            </ul>
          </div>
          <div className="lp-filter-group">
            <h2>Application</h2>
            <ul className="lp-filter-list">
              {APPLICATIONS.map((a) => filterButton('use', a.key, a.title, a.count, use))}
            </ul>
          </div>
          <div className="lp-filter-group">
            <h2>Category</h2>
            <ul className="lp-filter-list">
              {CATEGORIES.map((c) => filterButton('category', c.slug, c.name, c.count, category))}
            </ul>
          </div>
        </aside>

        <section aria-label="Products">
          <div className="lp-mobile-filters" role="group" aria-label="Product family">
            <button type="button" className={`lp-chip ${!range && !use && !category ? 'is-active' : ''}`} onClick={() => choose('', '')}>All</button>
            {RANGES.map((r) => (
              <button key={r.key} type="button" className={`lp-chip ${range === r.key ? 'is-active' : ''}`} aria-pressed={range === r.key} onClick={() => choose('range', range === r.key ? '' : r.key)}>
                {r.name}
              </button>
            ))}
          </div>

          <div className="lp-catalogue-bar">
            <label className="lp-search">
              <span className="lp-sr-only">Search products</span>
              <FaSearch aria-hidden="true" />
              <input type="search" value={q} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, grade or category" />
            </label>
            <div className="lp-chips">
              {active && (
                <span className="lp-active-filter">
                  {active.label}
                  <button type="button" onClick={() => choose('', '')} aria-label="Clear filter"><FaTimes aria-hidden="true" /></button>
                </span>
              )}
              <span className="lp-result-count" aria-live="polite">{results.length} of {PRODUCTS.length} products</span>
            </div>
          </div>

          {results.length === 0 ? (
            <div className="lp-empty">
              <p>No products match your search.</p>
              <button type="button" className="lp-btn lp-btn-outline" onClick={clearAll}>Show all products</button>
            </div>
          ) : (
            <div className="lp-products">
              {results.map((p) => <ProductTile key={p.key} product={p} headingLevel={2} />)}
            </div>
          )}

          <p className="lp-source-note">
            Product names follow the{' '}
            <a href={CATALOGUE_SOURCE} target="_blank" rel="noopener noreferrer">official TotalEnergies Ethiopia lubricants catalogue</a>
            {' '}(checked {CATALOGUE_CHECKED_ON}). Pictures are illustrations of the package type, not product photographs.
            Ask us in store for pack sizes, availability and prices.
          </p>
        </section>
      </div>

      <SiteFooter />
    </div>
  );
}

export default ProductsPage;
