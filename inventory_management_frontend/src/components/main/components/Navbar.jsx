import { useState } from 'react';
import {
  FaBars,
  FaBoxes,
  FaChartLine,
  FaClipboardList,
  FaFileAlt,
  FaOilCan,
  FaTruckMoving,
  FaUserFriends,
  FaUsersCog
} from 'react-icons/fa';
import { Link, useLocation } from "react-router-dom";
import { usePermissions } from '../../../hooks/usePermissions';
import { NAV_MAIN, dashboardPath } from '../../../navigation';
import './Navbar.css';
import Sidebar from "./Sidebar";

const ICONS = {
  overview: <FaOilCan />, products: <FaBoxes />, invoice: <FaClipboardList />, transfer: <FaTruckMoving />,
  sales: <FaChartLine />, customers: <FaUserFriends />, users: <FaUsersCog />, reports: <FaFileAlt />,
};

function Navbar() {
  const location = useLocation();
  const { hasAnyPermission } = usePermissions();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);


     const isLoggedIn = Boolean(localStorage.getItem('token'));
  const isLoginPage = location.pathname === "/login";
   const toggleSidebar = () => setIsSidebarOpen(!isSidebarOpen);
   if (!isLoggedIn || isLoginPage) return null;

  return (
    <nav className="navbar">
      <div className="navbar-container">
        <div className="nav-left">
          <button 
            className="hamburger-menu" 
            onClick={toggleSidebar}            
            aria-label="Toggle menu"
          >
            <FaBars size={20} />
          </button>
        </div>

        <div className="nav-links">
          {NAV_MAIN.filter((item) => hasAnyPermission(item.any)).map((item) => (
            <NavLink key={item.path} to={dashboardPath(item.path)} icon={ICONS[item.path]} label={item.label} currentPath={location.pathname} />
          ))}
        </div>

        
      </div>
      <Sidebar isOpen={isSidebarOpen} onClose={toggleSidebar} />

    </nav>
  );
}

const NavLink = ({ to, icon, label, currentPath }) => {
  const isActive = currentPath.includes(to);
  return (
    <Link 
      to={to} 
      className={`nav-link ${isActive ? 'active' : ''}`}
    >
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      <span className="nav-indicator"></span>
    </Link>
  );
};

export default Navbar;