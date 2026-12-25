// components/Sidebar.jsx
import { useEffect, useRef, useState } from 'react';
import { FaSignOutAlt, FaTimes, FaUser, FaUserCircle } from 'react-icons/fa';
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";
import { usePermissions } from "../../../hooks/usePermissions";
import { NAV_MORE, dashboardPath } from "../../../navigation";
import "./Sidebar.css";

export default function Sidebar({ isOpen, onClose, position = "right" }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { hasAnyPermission } = usePermissions();

   const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef(null);

  

  const handleLogout = () => {
    logout();
    navigate("/");
  };
 
    useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setIsProfileOpen(false);
      }
      

    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);


  const handleNavigation = (path) => {
    navigate(path);
    onClose();
  };

  return (
     <>
      <div className={`sidebar ${isOpen ? 'open' : ''} ${position}`}>
        <div className="sidebar-header">
          <button className="close-btn" onClick={onClose}>
            <FaTimes size={24} />
          </button>
        </div>
        <div className="nav-right" ref={profileRef}>
          <div className="profile-section">
  <button 
    className="profile-btn" 
    onClick={() => setIsProfileOpen(!isProfileOpen)}
    aria-label="User profile"
  >
    <FaUserCircle size={24} />
  </button>

  {isProfileOpen && (
    <div className="profile-options">
      <button
  className="dropdown-item"
  onClick={() => {
    navigate("/owner/dashboard/profile");
    setIsProfileOpen(false);
    onClose(); // Optional: closes the sidebar
  }}
>
  <FaUser className="dropdown-icon" />
  <span>Profile</span>
</button>
      <button 
        className="dropdown-item" 
        onClick={handleLogout}
      >
        <FaSignOutAlt className="dropdown-icon" />
        <span>Logout</span>
      </button>
    </div>
  )}
</div>

        </div>
        <div className="sidebar-content">
          <h3>Dashboard</h3>
          <div className="sidebar-links">
            <button onClick={() => handleNavigation("/owner/dashboard/overview")}>Home</button>
          </div>
          
          <h3>More Options</h3>
          <div className="sidebar-links">
            {NAV_MORE.filter((item) => hasAnyPermission(item.any)).map((item) => (
              <button key={item.path} onClick={() => handleNavigation(dashboardPath(item.path))}>{item.label}</button>
            ))}

          </div>
        </div>
      </div>
      {isOpen && <div className="sidebar-overlay" onClick={onClose} />}
    </>
  );
}