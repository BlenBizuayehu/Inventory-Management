import { Link } from 'react-router-dom';
import { CATALOGUE_SOURCE, RANGES } from '../../utils/publicCatalogue';

export default function SiteFooter() {
  return (
    <footer className="lp-footer">
      <div className="lp-container lp-footer-grid">
        <div className="lp-footer-brand">
          <Link to="/" className="lp-footer-logo">
            <img src="/total-logo.png" alt="" width="40" height="40" />
            <span>
              <strong>Birhane Teferi</strong>
              <small>TotalEnergies lubricants</small>
            </span>
          </Link>
          <p>
            TotalEnergies lubricants for passenger cars, commercial vehicles, motorcycles and industry,
            available to customers in Ethiopia.
          </p>
        </div>

        <nav aria-label="Product ranges">
          <h2>Product ranges</h2>
          <ul>
            {RANGES.map((r) => (
              <li key={r.key}><Link to={`/products?range=${r.key}`}>{r.name}</Link></li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Catalogue">
          <h2>Catalogue</h2>
          <ul>
            <li><Link to="/products">All products</Link></li>
            <li><Link to="/#applications">Shop by application</Link></li>
            <li><Link to="/#guide">Choosing a lubricant</Link></li>
            <li><a href={CATALOGUE_SOURCE} target="_blank" rel="noopener noreferrer">TotalEnergies Ethiopia catalogue</a></li>
          </ul>
        </nav>

        <nav aria-label="Company">
          <h2>Company</h2>
          <ul>
            <li><Link to="/about">About us</Link></li>
            <li><Link to="/#visit">Visit our shops</Link></li>
            <li><Link to="/demo">Try the demo</Link></li>
            <li><Link to="/login">Staff sign in</Link></li>
          </ul>
        </nav>
      </div>

      <div className="lp-container lp-footer-bottom">
        <p>&copy; {new Date().getFullYear()} Birhane Teferi. All rights reserved.</p>
        <p>TotalEnergies and product names are trademarks of their respective owners.</p>
      </div>
    </footer>
  );
}
