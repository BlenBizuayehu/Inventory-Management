// Dashboard frame: grouped sidebar (a drawer on small screens), a slim top bar with the page
// title, the current shop and the user menu, and the page content.
import { useEffect, useRef, useState } from 'react';
import {
  FaBars, FaBoxes, FaFlask, FaCashRegister, FaChartBar, FaChevronDown, FaCog, FaFileInvoice, FaHandHoldingUsd,
  FaIndustry, FaSignOutAlt, FaStore, FaTags, FaThLarge, FaTimes, FaTruckMoving, FaUser, FaUserFriends,
  FaUsersCog, FaUserTag, FaWarehouse,
} from 'react-icons/fa';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { useOptionalShop } from '../../../context/shopContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { NAV_GROUPS, dashboardPath, navItemFor } from '../../../navigation';
import { isDemoUser } from '../../../utils/demo';
import '../../../styles/dashboard.css';
import './AppShell.css';

const ICONS = {
  overview: <FaThLarge />, products: <FaBoxes />, 'product-prices': <FaTags />, invoices: <FaFileInvoice />,
  transfer: <FaTruckMoving />, stores: <FaWarehouse />, shops: <FaStore />, sales: <FaCashRegister />,
  customers: <FaUserFriends />, credits: <FaHandHoldingUsd />, reports: <FaChartBar />, suppliers: <FaIndustry />,
  users: <FaUsersCog />, 'user-shop': <FaUserTag />, settings: <FaCog />,
};

const ROLE_LABEL = { owner: 'Owner', admin: 'Administrator', staff: 'Staff' };

export const SidebarNav = ({ onNavigate }) => {
  const location = useLocation();
  const { hasAnyPermission } = usePermissions();
  const demo = isDemoUser(useAuth().currentUser);
  const active = navItemFor(location.pathname);
  return (
    <nav className="app-nav" aria-label="Main">
      {NAV_GROUPS.map((group) => {
        const items = group.items.filter((item) => hasAnyPermission(item.any) && !(demo && item.demoHidden));
        if (items.length === 0) return null;
        return (
          <div key={group.title || 'main'} className="app-nav-group">
            {group.title && <p className="app-nav-title">{group.title}</p>}
            {items.map((item) => (
              <NavLink
                key={item.path}
                to={dashboardPath(item.path)}
                className={() => `app-nav-link ${active?.path === item.path ? 'active' : ''}`}
                aria-current={active?.path === item.path ? 'page' : undefined}
                onClick={onNavigate}
              >
                <span className="app-nav-icon" aria-hidden="true">{ICONS[item.path]}</span>
                {item.label}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );
};

const UserMenu = () => {
  const { currentUser, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const name = currentUser?.username || 'Account';
  return (
    <div className="app-user" ref={ref}>
      <button type="button" className="app-user-button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="app-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
        <span className="app-user-text">
          <strong>{name}</strong>
          <small>{ROLE_LABEL[currentUser?.role] || ''}</small>
        </span>
        <FaChevronDown className="app-user-caret" aria-hidden="true" />
      </button>
      {open && (
        <div className="app-user-menu" role="menu">
          <Link role="menuitem" to={dashboardPath('profile')} onClick={() => setOpen(false)}><FaUser aria-hidden="true" /> Profile</Link>
          <button role="menuitem" type="button" onClick={() => { logout(); navigate('/'); }}><FaSignOutAlt aria-hidden="true" /> Sign out</button>
        </div>
      )}
    </div>
  );
};

const AppShell = ({ children }) => {
  const location = useLocation();
  const currentShop = useOptionalShop()?.currentShop;
  const { currentUser, logout } = useAuth();
  const demo = isDemoUser(currentUser);
  // A full page load leaves no demo state behind (and skips the sign-in redirect).
  const exitDemo = () => {
    logout();
    window.location.assign('/demo');
  };
  const [drawer, setDrawer] = useState(false);
  const title = navItemFor(location.pathname)?.label || (location.pathname.endsWith('/profile') ? 'Profile' : '');

  useEffect(() => { setDrawer(false); }, [location.pathname]);
  useEffect(() => {
    if (!drawer) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setDrawer(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [drawer]);

  return (
    <div className={`app-shell ${drawer ? 'drawer-open' : ''}`}>
      <aside className="app-sidebar" aria-label="Sidebar">
        <div className="app-brand">
          <img src="/total-logo.png" alt="" width="36" height="36" />
          <div>
            <strong>Birhane Teferi</strong>
            <small>TotalEnergies lubricants</small>
          </div>
          <button type="button" className="app-icon-button app-drawer-close" aria-label="Close menu" onClick={() => setDrawer(false)}><FaTimes /></button>
        </div>
        <SidebarNav onNavigate={() => setDrawer(false)} />
      </aside>
      <div className="app-backdrop" onClick={() => setDrawer(false)} aria-hidden="true" />
      <div className="app-body">
        <header className="app-topbar">
          <button type="button" className="app-icon-button app-menu-button" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)}><FaBars /></button>
          <p className="app-topbar-title">{title}</p>
          {currentShop?.shopName && (
            <span className="app-shop-chip" title="Current shop"><FaStore aria-hidden="true" /> {currentShop.shopName}</span>
          )}
          <UserMenu />
        </header>
        {demo && (
          <div className="app-demo-banner" role="note">
            <FaFlask aria-hidden="true" />
            <strong>Live demo</strong>
            <span>Shared sample business, reset regularly. Record sales, purchases and transfers freely; deleting, users and settings are turned off.</span>
            <button type="button" className="app-demo-exit" onClick={exitDemo}>Exit demo</button>
          </div>
        )}
        <main className="app-main" id="main">{children}</main>
      </div>
    </div>
  );
};

export default AppShell;
