const Shop = require('../models/Shop');
const { accessibleShopIds, canAccessShop } = require('../utils/access');
const { shopReferences, refusal } = require('../utils/references');

// Create a new shop
exports.createShop = async (req, res) => {
  try {
    const shop = new Shop(req.body);
    await shop.save();
    res.status(201).json(shop);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Get all shops
exports.getAllShops = async (req, res) => {
  try {
    // Users without full access only see the shops they are assigned to.
    const ids = accessibleShopIds(req.user);
    const shops = await Shop.find(ids === null ? {} : { _id: { $in: ids } });
    res.json(shops);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get single shop
exports.getShop = async (req, res) => {
  try {
    if (!canAccessShop(req.user, req.params.id)) {
      return res.status(403).json({ message: 'Not authorized to access this shop' });
    }
    const shop = await Shop.findById(req.params.id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    res.json(shop);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update shop
exports.updateShop = async (req, res) => {
  try {
    const shop = await Shop.findByIdAndUpdate(req.params.id, req.body, { 
      new: true,
      runValidators: true
    });
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    res.json(shop);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Delete shop
exports.deleteShop = async (req, res) => {
  try {
    const usedBy = await shopReferences(req.params.id);
    if (usedBy) return refusal(res, 'shop', usedBy);
    const shop = await Shop.findByIdAndDelete(req.params.id);
    if (!shop) return res.status(404).json({ message: 'Shop not found' });
    res.json({ message: 'Shop deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};