import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { currentToken } from "../../../utils/session";
import "./Header.css";

// Inline icons: importing react-icons here would pull every icon the app uses into the main bundle.
const MenuIcon = ({ open }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
  </svg>
);

const LINKS = [
  { to: "/#ranges", label: "Product ranges" },
  { to: "/#applications", label: "Applications" },
  { to: "/products", label: "Catalogue", nav: true },
  { to: "/about", label: "About", nav: true },
];

// Public site header. The dashboard has its own frame, so this is hidden there.
function Header() {
  const location = useLocation();
  const [isLoggedIn, setIsLoggedIn] = useState(() => Boolean(currentToken()));
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    setIsLoggedIn(Boolean(currentToken()));
    setOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (location.pathname.startsWith("/owner/dashboard")) return null;
  const isLoginPage = location.pathname === "/login";

  return (
    <header className={`header ${scrolled ? "is-scrolled" : ""} ${open ? "menu-open" : ""}`}>
      <Link to="/" className="logo-container" aria-label="Birhane Teferi, home">
        <img src="/total-logo.png" alt="" width="44" height="44" />
        <span className="logo-text">
          <strong>Birhane Teferi</strong>
          <small>TotalEnergies lubricants</small>
        </span>
      </Link>

      <button
        type="button"
        className="menu-toggle"
        aria-expanded={open}
        aria-controls="site-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
      >
        <MenuIcon open={open} />
      </button>

      <nav id="site-menu" className="links-container" aria-label="Site">
        {LINKS.map((l) => (l.nav
          ? <NavLink key={l.to} to={l.to}>{l.label}</NavLink>
          : <Link key={l.to} to={l.to}>{l.label}</Link>))}
        <span className="links-actions">
          <Link to="/demo" className="btn-demo">Try the demo</Link>
          {isLoggedIn ? (
            <Link to="/owner/dashboard/overview" className="btn-login">Open dashboard</Link>
          ) : (
            !isLoginPage && <Link to="/login" className="btn-login">Sign in</Link>
          )}
        </span>
      </nav>
    </header>
  );
}

export default Header;
