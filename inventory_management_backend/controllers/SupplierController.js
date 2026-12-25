const Supplier = require('../models/Supplier');
const { supplierReferences, refusal } = require('../utils/references');
require('../models/Invoice');

exports.createSupplier = async (req, res) => {
  try {
    const supplier = new Supplier(req.body);
    await supplier.save();
    res.status(201).json({ success: true, data: supplier });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

exports.getAllSuppliers = async (req, res) => {
  try {
    const suppliers = await Supplier.find().sort({ name: 1 });
    res.status(200).json({ success: true, data: suppliers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// UPDATE Supplier
exports.updateSupplier = async (req, res) => {
  try {
    const supplier = await Supplier.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    });

    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }

    res.status(200).json({ success: true, data: supplier });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// DELETE Supplier
exports.deleteSupplier = async (req, res) => {
  try {
    const existing = await Supplier.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const usedBy = await supplierReferences(existing);
    if (usedBy) return refusal(res, 'supplier', usedBy);
    await existing.deleteOne();

    res.status(200).json({ success: true, message: 'Supplier deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
