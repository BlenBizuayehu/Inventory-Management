// controllers/reportController.js
// Each report is built once by ReportService and sent as JSON (for the screen), PDF or Excel;
// the three formats render the same data.
const ReportService = require('../Services/reportService');
const PDFGenerator = require('../Services/pdfGenerator');
const ExcelGenerator = require('../Services/excelGenerator');

const FORMATS = ['json', 'pdf', 'excel'];

const handler = (build, fileName) => async (req, res) => {
  const format = req.query.format || 'json';
  if (!FORMATS.includes(format)) {
    return res.status(400).json({ success: false, error: 'Format must be json, pdf or excel' });
  }
  try {
    const report = await build(req.query, req.user);
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'pdf') {
      const pdf = await PDFGenerator.generate(report);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=${fileName}_${stamp}.pdf`);
      return res.send(pdf);
    }
    if (format === 'excel') {
      const xlsx = await ExcelGenerator.toBuffer(report);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=${fileName}_${stamp}.xlsx`);
      return res.send(xlsx);
    }
    return res.status(200).json({ success: true, data: report });
  } catch (error) {
    if (error instanceof ReportService.ReportError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error(`${fileName} report error:`, error);
    return res.status(500).json({ success: false, error: 'Failed to generate report' });
  }
};

// @route GET /api/reports/inventory   (dates optional)
exports.generateInventoryReport = handler((q, u) => ReportService.getInventoryReportData(q, u), 'inventory_report');
// @route GET /api/reports/sales
exports.generateSalesReport = handler((q, u) => ReportService.getSalesReportData(q, u), 'sales_report');
// @route GET /api/reports/profit
exports.generateProfitReport = handler((q, u) => ReportService.getProfitReportData(q, u), 'profit_report');
// @route GET /api/reports/transfers
exports.generateTransferReport = handler((q, u) => ReportService.getTransferReportData(q, u), 'transfer_report');
// @route GET /api/reports/product-movement
exports.generateProductMovementReport = handler((q, u) => ReportService.getProductMovementData(q, u), 'product_movement_report');

// @route GET /api/reports/types
exports.getReportTypes = (req, res) => {
  res.status(200).json({
    success: true,
    data: [
      { id: 'inventory', name: 'Inventory Report', description: 'Current stock and its value at cost, low stock alerts', requiredParams: [] },
      { id: 'sales', name: 'Sales Report', description: 'Daily, per-shop and per-payment totals, top products', requiredParams: ['startDate', 'endDate'] },
      { id: 'profit', name: 'Profit Report', description: 'Revenue, cost of goods and profit by product', requiredParams: ['startDate', 'endDate'] },
      { id: 'transfers', name: 'Transfer Report', description: 'Stock moved from stores to shops', requiredParams: ['startDate', 'endDate'] },
      { id: 'product-movement', name: 'Product Movement Report', description: 'Stock in and out by product and location', requiredParams: ['startDate', 'endDate'] },
    ],
  });
};
