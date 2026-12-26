import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import StatusMessage from "../../system/StatusMessage";
import AppShell from "../components/AppShell";
import "./MainDashboard.css";
import NotFound from "../../system/NotFound";
import ProtectedRoute from "../../system/ProtectedRoute";

// Each page is its own chunk, loaded when its route is first opened.
const CustomerDetail = lazy(() => import("./CustomerDetail"));
const CustomersPage = lazy(() => import("./CustomersPage"));
const PricesListPage = lazy(() => import("../../system/PricesListPage"));
const ProductPrice = lazy(() => import("../../system/ProductPrice"));
const SettingsPage = lazy(() => import("../../system/SettingsPage"));
const ShopsPage = lazy(() => import("../../system/ShopsPage"));
const StoresPage = lazy(() => import("../../system/StoresPage"));
const SuppliersPage = lazy(() => import("../../system/SuppliersPage"));
const UserShopAssignment = lazy(() => import("../../system/UserShopAssignment"));
const Profile = lazy(() => import("../components/Profile"));
const AllProductsPage = lazy(() => import("../pages/AllProductsPage"));
const AllSalesPage = lazy(() => import("../pages/AllSalesPage"));
const BatchPlacement = lazy(() => import("../pages/BatchPlacement"));
const InventoryOverview = lazy(() => import("../pages/InventoryOverview"));
const InvoicesPage = lazy(() => import("../pages/InvoicesPage"));
const NewBatchEntry = lazy(() => import("../pages/NewBatchEntry"));
const ProductsPage = lazy(() => import("../pages/ProductsPage"));
const ReceivablesPage = lazy(() => import("../pages/ReceivablesPage"));
const ReportsPage = lazy(() => import("../pages/ReportsPage"));
const ShopHistory = lazy(() => import("../pages/ShopHistory"));
const StoreHistory = lazy(() => import("../pages/StoreHistory"));
const TransferHistoryPage = lazy(() => import("../pages/TransferHistoryPage"));
const TransferRecords = lazy(() => import("../pages/TransferRecords"));
const TransferToShops = lazy(() => import("../pages/TransferToShops"));
const UserManagement = lazy(() => import("../pages/UserManagement"));
const SalesRegister = lazy(() => import("./SalesRegister"));

const MainDashboard = () => {
  return(
    <AppShell>
      <Suspense fallback={<StatusMessage type="loading">Loading…</StatusMessage>}>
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
      </Suspense>
    </AppShell>
  )
};

export default MainDashboard;
