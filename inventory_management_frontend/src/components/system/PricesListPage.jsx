import { useEffect, useState } from 'react';
import { FaFileInvoice, FaSearch } from 'react-icons/fa';
import api from '../../api';
import { formatMoney, marginText } from '../../utils/priceFormat';
import './PricesListPage.css';

const PricesListPage = () => {
  const [groupedPrices, setGroupedPrices] = useState({});
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [currency, setCurrency] = useState('');

  useEffect(() => {
    const fetchPrices = async () => {
      try {
        const [response, settings] = await Promise.all([
          api.get('/prices/grouped-by-invoice'),
          api.get('/settings').catch(() => null),
        ]);
        setGroupedPrices(response.data.data);
        setCurrency(settings?.data?.data?.currency || 'ETB');
      } catch (err) {
        console.error('Failed to fetch prices:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchPrices();
  }, []);

  const filteredInvoices = Object.entries(groupedPrices).filter(([, items]) => {
    const invoiceNumber = items[0]?.invoice?.invoiceNumber || '';
    const supplierName = items[0]?.invoice?.supplierName || '';
    const search = searchTerm.toLowerCase();
    return invoiceNumber.toLowerCase().includes(search) || 
           supplierName.toLowerCase().includes(search);
  });

  if (loading) return <div className="loading">Loading prices...</div>;

  return (
    <div className="prices-list-container">
      <div className="page-header">
        <div>
          <h1><FaFileInvoice /> Prices by batch</h1>
          <p className="page-subtitle">Buy and sell prices for each batch, grouped by the purchase invoice it came from.</p>
        </div>
        <div className="search-box">
          <FaSearch className="search-icon" />
          <input
            type="text"
            placeholder="Search invoice or supplier..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {filteredInvoices.length === 0 && (
        <div className="empty-state">
          {searchTerm ? 'No invoices match your search.' : "No batch prices yet. They are added when sell prices are set for an invoice's items."}
        </div>
      )}

      <div className="invoice-groups">
        {filteredInvoices.map(([invoiceId, items]) => (
          <div key={invoiceId} className="invoice-group">
            <div className="invoice-header">
              <h3>Invoice #{items[0].invoice.invoiceNumber}</h3>
              <span className="supplier">{items[0].invoice.supplierName}</span>
              <span className="date">
                {new Date(items[0].invoice.invoiceDate).toLocaleDateString()}
              </span>
            </div>
            
            <div className="batch-prices">
              {items.map(item => (
                <div key={item._id} className="price-item">
                  <div className="product-info">
                    <span className="product-name">{item.product?.name || 'Unknown Product'}</span>
                    <span className="batch-number">{item.batchNumber}</span>
                  </div>
                  <div className="price-info">
                    <span className="buy-price">Buy: {formatMoney(item.buyPrice, currency)}</span>
                    <span className="sell-price">Sell: {formatMoney(item.sellPrice, currency)}</span>
                    <span className="margin">Margin: {marginText(item.sellPrice, item.buyPrice)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default PricesListPage;