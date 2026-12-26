// app.js - the Express application, without a database connection or a listening port,
// so tests can load it directly. server.js connects to MongoDB and starts listening.
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');

const errorHandler = require('./middleware/error');
const { corsOptions } = require('./config/cors');
const { serveUploads } = require('./config/uploads');

const userRoutes = require('./routes/UserRoutes');
const productRoutes = require('./routes/ProductRoutes');
const CategoryRoutes = require('./routes/CategoryRoutes');
const InvoiceRoutes = require('./routes/InvoiceRoutes');
const SupplierRoutes = require('./routes/SupplierRoutes');
const SettingsRoutes = require('./routes/SettingsRoutes');
const ShopRoutes = require('./routes/ShopRoutes');
const StoreRoutes = require('./routes/StoreRoutes');
const TransferRoutes = require('./routes/TransferRoutes');
const SalesRoutes = require('./routes/SalesRoutes');
const PriceRoutes = require('./routes/PriceRoutes');
const UserShopRoutes = require('./routes/UserShopRoutes');
const BatchRoutes = require('./routes/BatchRoutes');
const InventoryRoutes = require('./routes/InventoryRoutes');
const CreditRoutes = require('./routes/CreditRoutes');
const CustomerRoutes = require('./routes/CustomerRoutes');
const ReportRoutes = require('./routes/ReportRoutes');
const DemoRoutes = require('./routes/DemoRoutes');

const app = express();

// Render and similar hosts sit behind one proxy; needed for a correct client IP in the
// login limiter. Set TRUST_PROXY_HOPS=0 to disable.
const hops = process.env.TRUST_PROXY_HOPS === undefined ? 1 : Number(process.env.TRUST_PROXY_HOPS);
if (hops > 0) app.set('trust proxy', hops);

app.disable('x-powered-by');
// Security headers for every API response (JSON, PDF and Excel; never rendered as pages).
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.use(cors(corsOptions()));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Product images only (see config/uploads.js); profile photos are not served.
app.use('/uploads', serveUploads(express));

// Public health check: no data, no authentication.
app.get('/api/health', (req, res) => {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.status(200).json({ status: 'ok', database: states[mongoose.connection.readyState] || 'unknown' });
});

app.use('/api/reports', ReportRoutes);
app.use('/api/users', userRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', CategoryRoutes);
app.use('/api/invoices', InvoiceRoutes);
app.use('/api/settings', SettingsRoutes);
app.use('/api/suppliers', SupplierRoutes);
app.use('/api/shops', ShopRoutes);
app.use('/api/stores', StoreRoutes);
app.use('/api/transfers', TransferRoutes);
app.use('/api/sales', SalesRoutes);
app.use('/api/prices', PriceRoutes);
app.use('/api/user-shops', UserShopRoutes);
app.use('/api/batches', BatchRoutes);
app.use('/api/inventory', InventoryRoutes);
app.use('/api/credits', CreditRoutes);
app.use('/api/customers', CustomerRoutes);
// Live demo entry; answers 404 unless DEMO_MODE=true (config/demo.js).
app.use('/api/demo', DemoRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'Not found' });
});

app.use(errorHandler);

module.exports = app;
