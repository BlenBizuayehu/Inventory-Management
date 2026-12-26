import { useState } from 'react';
import { FaArrowLeft, FaArrowRight, FaBan, FaCheck, FaInfoCircle, FaSpinner } from 'react-icons/fa';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import DemoFeatures from '../../site/DemoFeatures';
import SiteFooter from '../../site/SiteFooter';
import { useAuth } from '../../../context/AuthContext';
import { DEMO_AVAILABLE, requestDemoSession } from '../../../utils/demo';
import '../../site/site.css';

const CAN = [
  'Browse the dashboard, product catalogue, stock levels and reports',
  'Record sales (cash or on credit) and credit payments',
  'Record purchases, place stock in the warehouse and set prices',
  'Transfer stock from the warehouse to a shop',
  'Add and edit customers and suppliers',
];
const CANNOT = [
  'Delete records or edit past purchases and transfers',
  'Manage users, shop assignments or system settings',
  'Change products, categories, shops or stores, or upload images',
];

// Entry point for visitors. "Enter the live demo" asks the separate demo backend for a
// short-lived demo session: no username or password is involved (see utils/demo.js).
function DemoPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { login } = useAuth();
  const [state, setState] = useState({ busy: false, error: '' });

  const enter = async () => {
    setState({ busy: true, error: '' });
    try {
      const { token, user } = await requestDemoSession();
      login(token, user, { demo: true });
      navigate('/owner/dashboard/overview');
    } catch (err) {
      const status = err?.response?.status;
      const error = status === 429
        ? 'Too many demo sessions were started from your network. Please try again in a few minutes.'
        : err?.response?.data?.error || 'The demo server could not be reached. Please try again shortly.';
      setState({ busy: false, error });
    }
  };

  return (
    <div className="lp-site">
      <header className="lp-page-head">
        <div className="lp-container">
          <ol className="lp-crumbs">
            <li><Link to="/">Home</Link></li>
            <li aria-current="page">Live demo</li>
          </ol>
          <h1>Explore the live demo</h1>
          <p>
            Try the stock and sales system behind this business. The demo runs on its own sample database, so you can
            look around and record transactions freely: no figure, customer or sale in it is real.
          </p>
        </div>
      </header>

      <div className="lp-container lp-demo-page">
        <section className="lp-demo-card" aria-labelledby="demo-access">
          <span className="lp-demo-badge">Demonstration environment</span>
          <h2 id="demo-access">One click, no sign-up</h2>
          {params.get('ended') === '1' && (
            <p className="lp-demo-status" role="status">Your demo session ended. You can start a new one at any time.</p>
          )}
          {DEMO_AVAILABLE ? (
            <p>You enter as a demo manager on a shared sample business. No account or password is needed.</p>
          ) : (
            <p>
              The live demo is not switched on for this copy of the site yet: its separate demo server has not been
              configured. Everything else on the website works as normal.
            </p>
          )}

          <div className="lp-demo-lists">
            <div>
              <h3>You can</h3>
              <ul className="lp-demo-list is-yes">
                {CAN.map((t) => <li key={t}><FaCheck aria-hidden="true" /> {t}</li>)}
              </ul>
            </div>
            <div>
              <h3>Turned off in the demo</h3>
              <ul className="lp-demo-list is-no">
                {CANNOT.map((t) => <li key={t}><FaBan aria-hidden="true" /> {t}</li>)}
              </ul>
            </div>
          </div>

          {state.error && <p className="lp-demo-error" role="alert">{state.error}</p>}

          <div className="lp-detail-actions lp-demo-actions">
            {DEMO_AVAILABLE ? (
              <button type="button" className="lp-btn lp-btn-primary" onClick={enter} disabled={state.busy} aria-busy={state.busy}>
                {state.busy
                  ? <><FaSpinner className="lp-spin" aria-hidden="true" /> Opening the demo…</>
                  : <>Enter the live demo <FaArrowRight aria-hidden="true" /></>}
              </button>
            ) : (
              <button type="button" className="lp-btn lp-btn-primary" disabled aria-disabled="true" aria-describedby="demo-access">
                Live demo not available yet
              </button>
            )}
            <Link to="/" className="lp-btn lp-btn-outline"><FaArrowLeft aria-hidden="true" /> Back to the website</Link>
          </div>

          <p className="lp-notice">
            <FaInfoCircle aria-hidden="true" />
            <span>
              Product names are real TotalEnergies products; every stock level, price, customer and transaction is
              sample data. The demo is shared by all visitors and is reset regularly, so changes you make will not last.
            </span>
          </p>
        </section>

        <section className="lp-demo-explore" aria-labelledby="demo-explore">
          <h2 id="demo-explore">What you can explore</h2>
          <DemoFeatures />
        </section>
      </div>

      <SiteFooter />
    </div>
  );
}

export default DemoPage;
