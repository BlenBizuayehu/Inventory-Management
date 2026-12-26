import { useEffect, useState } from 'react';
import { FaInfoCircle, FaSave, FaSpinner, FaUndo } from 'react-icons/fa';
import api, { errorMessage } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { can } from '../../hooks/usePermissions';
import './SettingsPage.css';

const SettingsPage = () => {
  const [settings, setSettings] = useState({
    vatRate: 15,
    currency: 'ETB',
    language: 'en',
    maxDiscountPercent: 10
  });
  const { currentUser } = useAuth();
  const canEdit = can(currentUser, 'settings.edit');
  const [confirmCurrency, setConfirmCurrency] = useState(false);
  const [originalSettings, setOriginalSettings] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [exchangeRate, setExchangeRate] = useState('');
  const [showHelp, setShowHelp] = useState(false);

  const currencies = [
    { code: 'USD', name: 'US Dollar' },
    { code: 'EUR', name: 'Euro' },
    { code: 'GBP', name: 'British Pound' },
    { code: 'ETB', name: 'Ethiopian Birr' },
    { code: 'KES', name: 'Kenyan Shilling' },
    { code: 'NGN', name: 'Nigerian Naira' }
  ];

  const languages = [
    { code: 'en', name: 'English' },
    { code: 'fr', name: 'French' },
    { code: 'am', name: 'Amharic' }
  ];

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await api.get('/settings');
      if (response.data?.success) {
        const data = response.data.data;
        const settingsData = {
          vatRate: (data.vatRate * 100).toFixed(2),
          currency: data.currency,
          language: data.language,
          maxDiscountPercent: String(data.maxDiscountPercent ?? 10)
        };
        setSettings(settingsData);
        setOriginalSettings(settingsData);
      }
    } catch (err) {
      setError(errorMessage(err, 'Failed to fetch settings'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setSettings(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleCurrencyChange = (e) => {
    const newCurrency = e.target.value;
    setSettings(prev => ({
      ...prev,
      currency: newCurrency
    }));
    // Reset exchange rate when currency changes
    if (originalSettings?.currency !== newCurrency) {
      setExchangeRate('');
      setConfirmCurrency(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!hasChanges()) return;

    setIsLoading(true);
    setError(null);
    setSuccess(null);

    try {
      const vat = parseFloat(settings.vatRate);
      const maxDiscount = parseFloat(settings.maxDiscountPercent);
      if (Number.isNaN(vat) || vat < 0 || vat > 100) throw new Error('VAT rate must be between 0 and 100');
      if (Number.isNaN(maxDiscount) || maxDiscount < 0 || maxDiscount > 100) throw new Error('Maximum discount must be between 0 and 100');
      const payload = {
        ...settings,
        vatRate: vat,
        maxDiscountPercent: maxDiscount
      };

      // A currency change converts nothing: it must be confirmed; the rate is for reference only.
      if (settings.currency !== originalSettings.currency) {
        if (!confirmCurrency) throw new Error('Please confirm the currency change');
        payload.confirmCurrencyChange = true;
        if (exchangeRate) {
          if (isNaN(parseFloat(exchangeRate)) || parseFloat(exchangeRate) <= 0) throw new Error('Please enter a valid exchange rate');
          payload.exchangeRate = parseFloat(exchangeRate);
        }
      }

      const response = await api.put('/settings', payload);

      if (response.data?.success) {
        setSuccess('Settings updated successfully');
        fetchSettings();
      }
    } catch (err) {
      setError(errorMessage(err, 'Failed to update settings'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    if (originalSettings) {
      setSettings(originalSettings);
      setExchangeRate('');
      setConfirmCurrency(false);
    }
  };

  const hasChanges = () => {
    if (!originalSettings) return false;
    return (
      settings.vatRate !== originalSettings.vatRate ||
      settings.currency !== originalSettings.currency ||
      settings.language !== originalSettings.language ||
      settings.maxDiscountPercent !== originalSettings.maxDiscountPercent
    );
  };

  const isCurrencyChanging = () => {
    return originalSettings && settings.currency !== originalSettings.currency;
  };

  return (
    <div className="settings-page">
      <div className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="page-subtitle">Tax, currency and discount rules used across the system.</p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      {isLoading && !originalSettings ? (
        <div className="loading">Loading settings...</div>
      ) : (
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>VAT Rate (%)</label>
            <input
              type="number"
              name="vatRate"
              value={settings.vatRate}
              onChange={handleChange}
              min="0"
              max="100"
              step="0.01"
              required
            />
          </div>

          <div className="form-group">
            <label>
              Currency
              <button 
                type="button" 
                className="help-btn"
                onClick={() => setShowHelp(!showHelp)}
              >
                <FaInfoCircle />
              </button>
            </label>
            <select
              name="currency"
              value={settings.currency}
              onChange={handleCurrencyChange}
              required
            >
              {currencies.map(currency => (
                <option key={currency.code} value={currency.code}>
                  {currency.name} ({currency.code})
                </option>
              ))}
            </select>
            {showHelp && (
              <div className="help-text">
                Changing the currency does not convert any amounts. Past sales and invoices keep the
                currency they were recorded in; current product prices will be read in the new
                currency, so review them after the change.
              </div>
            )}
          </div>

          {isCurrencyChanging() && (
            <div className="form-group">
              <label>
                Exchange Rate for reference (1 {settings.currency} = ? {originalSettings.currency}, optional)
              </label>
              <input
                type="number"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                min="0.0001"
                step="0.0001"
                placeholder="Stored for reference only"
              />
              <label className="confirm-currency">
                <input type="checkbox" checked={confirmCurrency} onChange={(e) => setConfirmCurrency(e.target.checked)} />
                {' '}I understand that no amounts are converted and that product prices must be reviewed in {settings.currency}.
              </label>
            </div>
          )}

          <div className="form-group">
            <label htmlFor="max-discount">Maximum discount for staff and admins (% of subtotal)</label>
            <input
              id="max-discount"
              type="number"
              name="maxDiscountPercent"
              value={settings.maxDiscountPercent}
              onChange={handleChange}
              min="0"
              max="100"
              step="0.5"
            />
          </div>

          <div className="form-group">
            <label>Language</label>
            <select
              name="language"
              value={settings.language}
              onChange={handleChange}
              required
            >
              {languages.map(lang => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </div>

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleReset}
              disabled={!hasChanges() || isLoading}
            >
              <FaUndo /> Reset
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={
                !canEdit ||
                (!hasChanges() && !isCurrencyChanging()) || 
                isLoading || 
                (isCurrencyChanging() && !confirmCurrency)
              }
            >
              {isLoading ? <FaSpinner className="spin" /> : <FaSave />}
              {isLoading ? ' Saving...' : ' Save Settings'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default SettingsPage;