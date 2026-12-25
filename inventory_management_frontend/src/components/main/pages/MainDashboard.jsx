import { Navigate, Route, Routes } from "react-router-dom";
import NotFound from "../../system/NotFound";
import ProtectedRoute from "../../system/ProtectedRoute";
import CustomerDetail from "./CustomerDetail";
import CustomersPage from "./CustomersPage";
import PricesListPage from "../../system/PricesListPage";
import ProductPrice from "../../system/ProductPrice";
import SettingsPage from "../../system/SettingsPage";
import ShopsPage from "../../system/ShopsPage";
import StoresPage from "../../system/StoresPage";
import SuppliersPage from "../../system/SuppliersPage";
import UserShopAssignment from "../../system/UserShopAssignment";
import Profile from "../components/Profile";
import AllProductsPage from "../pages/AllProductsPage";
import AllSalesPage from "../pages/AllSalesPage";
import BatchPlacement from "../pages/BatchPlacement";
import InventoryOverview from "../pages/InventoryOverview";
import InvoicesPage from '../pages/InvoicesPage';
import NewBatchEntry from "../pages/NewBatchEntry";
import ProductsPage from "../pages/ProductsPage";
import ReceivablesPage from "../pages/ReceivablesPage";
import ReportsPage from "../pages/ReportsPage";
import ShopHistory from "../pages/ShopHistory";
import StoreHistory from "../pages/StoreHistory";
import TransferHistoryPage from "../pages/TransferHistoryPage";
import TransferRecords from '../pages/TransferRecords';
import TransferToShops from "../pages/TransferToShops";
import UserManagement from "../pages/UserManagement";

import './MainDashboard.css';
import SalesRegister from "./SalesRegister";

const MainDashboard = () => {
  return(
    <div className="MainDashboard">
        <Routes>
            <Route path="overview" element={<InventoryOverview />} />
            <Route path="invoice" element={<ProtectedRoute any={['purchases.view', 'purchases.create']}><NewBatchEntry /></ProtectedRoute>} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="transfer" element={<ProtectedRoute any={['transfers.view']}><TransferToShops /></ProtectedRoute>} />
            <Route path="sales" element={<ProtectedRoute any={['sales.create', 'sales.view']}><SalesRegister /></ProtectedRoute>} />
            <Route path="users" element={<ProtectedRoute any={['userManagement.view']}><UserManagement /></ProtectedRoute>} />
            <Route path="reports" element={<ProtectedRoute any={['reports.view']}><ReportsPage /></ProtectedRoute>} />
            <Route path="/invoices" element={<ProtectedRoute any={['purchases.view', 'purchases.create']}><InvoicesPage /></ProtectedRoute>} />
          <Route path="/suppliers" element={<ProtectedRoute any={['suppliers.view']}><SuppliersPage /></ProtectedRoute>} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/product-prices" element={<ProtectedRoute any={['priceManagement.view', 'priceManagement.edit']}><ProductPrice/></ProtectedRoute>} />
          <Route path="/credits" element={<ProtectedRoute any={['sales.view']}><ReceivablesPage/></ProtectedRoute>} />
          <Route path="/invoices/new" element={<ProtectedRoute any={['purchases.create']}><NewBatchEntry /></ProtectedRoute>} />
          <Route path="/invoices/edit/:invoiceId" element={<ProtectedRoute any={['purchases.edit']}><NewBatchEntry /></ProtectedRoute>} />
          <Route path="/shops" element={<ShopsPage />} />
          <Route path="/stores" element={<ProtectedRoute any={['inventoryManagement.view', 'transfers.view', 'purchases.create']}><StoresPage /></ProtectedRoute>} />
          <Route path="/user-shop" element={<ProtectedRoute any={['role:admin']}><UserShopAssignment /></ProtectedRoute>} />
          <Route path="/transfers/records" element={<ProtectedRoute any={['transfers.view']}><TransferRecords /></ProtectedRoute>} />
          <Route path="/allproducts" element={<AllProductsPage />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/prices/list" element={<ProtectedRoute any={['priceManagement.view', 'priceManagement.edit']}><PricesListPage /></ProtectedRoute>} />
          <Route 
            path="/transfers/history/:id" element={<ProtectedRoute any={['transfers.view']}><TransferHistoryPage /></ProtectedRoute>} 
          />
          <Route 
            path="/inventory/store-history/:id" element={<ProtectedRoute any={['inventoryManagement.view']}><StoreHistory /></ProtectedRoute>} 
          />
          <Route 
            path="/inventory/shop-history/:id" 
            element={<ShopHistory />} 
          />
          <Route 
            path="/batch-placement/:invoiceId" element={<ProtectedRoute any={['inventoryManagement.edit']}><BatchPlacement /></ProtectedRoute>} 
          />
          <Route path="/customers" element={<ProtectedRoute any={['sales.view', 'sales.create']}><CustomersPage /></ProtectedRoute>} />
          <Route path="/customers/:id" element={<ProtectedRoute any={['sales.view', 'sales.create']}><CustomerDetail /></ProtectedRoute>} />
          <Route path="/sales/all" element={<ProtectedRoute any={['sales.view', 'sales.create']}><AllSalesPage /></ProtectedRoute>} /> 
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="*" element={<NotFound home="/owner/dashboard/overview" />} />
        </Routes>
    </div>
  )
};

export default MainDashboard;
