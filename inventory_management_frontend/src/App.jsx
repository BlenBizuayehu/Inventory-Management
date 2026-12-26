import { lazy, Suspense } from "react";
import { Navigate, Route, BrowserRouter as Router, Routes } from "react-router-dom";
import './styles/tokens.css';
import './App.css';
import './styles/shared.css';
import Header from "./components/LandingPage/components/Header";
import NotFound from "./components/system/NotFound";
import ProtectedRoute from "./components/system/ProtectedRoute";
import StatusMessage from "./components/system/StatusMessage";
import { AuthProvider } from "./context/AuthContext";

// 1. Import the ShopProvider from your context file
import { ShopProvider } from "./context/shopContext";

// Pages load on demand, so the landing page does not download the dashboard and vice versa.
const AboutPage = lazy(() => import("./components/LandingPage/pages/AboutPage"));
const Homepage = lazy(() => import("./components/LandingPage/pages/Homepage"));
const Login = lazy(() => import("./components/LandingPage/pages/Login"));
const ProductsPage = lazy(() => import("./components/LandingPage/pages/ProductsPage"));
const ProductDetailPage = lazy(() => import("./components/LandingPage/pages/ProductDetailPage"));
const DemoPage = lazy(() => import("./components/LandingPage/pages/DemoPage"));
const MainDashboard = lazy(() => import("./components/main/pages/MainDashboard"));


function App() {
    return(
      <AuthProvider>
      <Router>
        {/* These components are likely present on all pages and don't need the context */}
        <Header/>

        <Suspense fallback={<StatusMessage type="loading">Loading…</StatusMessage>}>
        <Routes className="routes">
          {/* Public routes that do NOT need access to shop context */}
          <Route path="/" element={<Homepage/>} />
          <Route path="/login" element={<Login/>} />
          <Route path="/about" element={<AboutPage/>} />
          <Route path="/products" element={<ProductsPage/>} />
          <Route path="/products/:key" element={<ProductDetailPage/>} />
          <Route path="/demo" element={<DemoPage/>} />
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
        </Suspense>
      </Router>
      </AuthProvider>
    )
}

export default App;
