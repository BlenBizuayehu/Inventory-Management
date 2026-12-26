const SystemSettings = require('../models/SystemSettings');

// @desc    Get system settings
// @route   GET /api/settings
// @access  Private/Admin
exports.getSettings = async (req, res, next) => {
  try {
    const settings = await SystemSettings.getSettings();
    res.status(200).json({
      success: true,
      data: settings
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update system settings
// @route   PUT /api/settings
// @access  Owner, or settings.edit
//
// Changing the currency never converts stored amounts: every sale and invoice keeps the
// currency it was recorded in. Product prices have no currency of their own, so after a
// change they are read in the new currency; the caller must confirm that with
// confirmCurrencyChange: true and review prices. An exchange rate, if given, is stored for
// reference only and is not applied to anything.
exports.updateSettings = async (req, res, next) => {
  try {
    const body = req.body || {};
    const current = await SystemSettings.getSettings();
    const update = {};

    if (body.vatRate !== undefined && body.vatRate !== '') {
      const percent = Number(body.vatRate);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        return res.status(400).json({ success: false, error: 'VAT rate must be a percentage between 0 and 100.' });
      }
      update.vatRate = percent / 100;
    }
    if (body.maxDiscountPercent !== undefined && body.maxDiscountPercent !== '') {
      const percent = Number(body.maxDiscountPercent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        return res.status(400).json({ success: false, error: 'Maximum discount must be a percentage between 0 and 100.' });
      }
      update.maxDiscountPercent = percent;
    }
    if (body.language) update.language = String(body.language).slice(0, 10);

    const newCurrency = body.currency ? String(body.currency).trim().toUpperCase() : current.currency;
    if (!/^[A-Z]{3}$/.test(newCurrency)) {
      return res.status(400).json({ success: false, error: 'Currency must be a 3-letter code such as ETB.' });
    }
    if (newCurrency !== current.currency) {
      if (body.confirmCurrencyChange !== true) {
        return res.status(400).json({
          success: false,
          error: 'Changing the currency does not convert existing amounts. Past sales and invoices keep their own currency; current product prices will be read in the new currency. Send confirmCurrencyChange: true to proceed, then review prices.',
        });
      }
      update.currency = newCurrency;
    }
    if (body.exchangeRate !== undefined && body.exchangeRate !== '' && body.exchangeRate !== null) {
      const rate = Number(body.exchangeRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        return res.status(400).json({ success: false, error: 'Exchange rate must be a positive number.' });
      }
      update[`exchangeRates.${newCurrency}`] = rate;
      update.lastCurrencyUpdate = new Date();
    }

    const updatedSettings = await SystemSettings.findByIdAndUpdate(current._id, { $set: update }, { new: true, runValidators: true });
    res.status(200).json({ success: true, data: updatedSettings });
  } catch (err) {
    next(err);
  }
};
