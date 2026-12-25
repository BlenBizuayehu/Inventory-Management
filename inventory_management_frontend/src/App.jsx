import { Navigate, Route, BrowserRouter as Router, Routes } from "react-router-dom";
import './App.css';
import './styles/shared.css';
import Header from "./components/LandingPage/components/Header";
import AboutPage from "./components/LandingPage/pages/AboutPage";
import Homepage from './components/LandingPage/pages/Homepage';
import Login from "./components/LandingPage/pages/Login";
import ProductsPage from "./components/LandingPage/pages/ProductsPage";
import Navbar from "./components/main/components/Navbar";
import MainDashboard from "./components/main/pages/MainDashboard";
import NotFound from "./components/system/NotFound";
import ProtectedRoute from "./components/system/ProtectedRoute";
import { AuthProvider } from "./context/AuthContext";

// 1. Import the ShopProvider from your context file
import { ShopProvider } from "./context/shopContext";


function App() {
    return(
      <AuthProvider>
      <Router>
        {/* These components are likely present on all pages and don't need the context */}
        <Header/>
        <Navbar/>

        <Routes className="routes">
          {/* Public routes that do NOT need access to shop context */}
          <Route path="/" element={<Homepage/>} />
          <Route path="/login" element={<Login/>} />
          <Route path="/about" element={<AboutPage/>} />
          <Route path="/products" element={<ProductsPage/>} />
          <Route path="/owner/dashboard" element={<Navigate to="/owner/dashboard/overview" replace />} />

          {/* The dashboard needs a signed-in user and the shop context. */}
          <Route 
            path="/owner/dashboard/*" 
            element={
              <ProtectedRoute>
                <ShopProvider>
                  <MainDashboard/>
                </ShopProvider>
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Router>
      </AuthProvider>
    )
}

export default App;
