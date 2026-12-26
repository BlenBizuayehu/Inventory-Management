const Product = require('../models/Product');
const ErrorResponse = require('../utils/errorResponse');
const asyncHandler = require('../middleware/async');
const { detectImageType, saveImage, removeUpload } = require('../utils/imageFile');
const mongoose = require('mongoose');
const { productReferences, refusal } = require('../utils/references');

// @desc    Get all products
// @route   GET /api/products
// @access  Public
// Optional filters: search (name, SKU, brand), category, brand. With `page` the result is
// paginated (limit up to 100) and includes `pagination`; without it every match is returned,
// as before.
// Optional catalogue fields: "" from a form means "not set". catalogueKey is only set by the
// catalogue import.
const OPTIONAL_FIELDS = ['sku', 'brand', 'packagingSize', 'reorderLevel', 'referencePurchasePrice'];
const cleanBody = (body) => {
  const data = { ...body };
  delete data.catalogueKey; // set only by the catalogue import
  delete data.imageUrl; // set only from a verified upload
  const unset = {};
  for (const f of OPTIONAL_FIELDS) {
    if (data[f] === '' || data[f] === null) {
      delete data[f];
      unset[f] = '';
    }
  }
  return { data, unset };
};

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
exports.getAllProducts = asyncHandler(async (req, res, next) => {
  const { search, category, brand, page } = req.query;
  const filter = {};
  if (search) {
    const term = escapeRegex(String(search).trim().slice(0, 100));
    filter.$or = [{ name: { $regex: term, $options: 'i' } }, { sku: { $regex: term, $options: 'i' } }, { brand: { $regex: term, $options: 'i' } }];
  }
  if (category) {
    if (!mongoose.Types.ObjectId.isValid(category)) return next(new ErrorResponse('Invalid category', 400));
    filter.category = category;
  }
  if (brand) filter.brand = String(brand);

  if (page === undefined) {
    const products = await Product.find(filter).sort({ name: 1 });
    return res.status(200).json({ success: true, count: products.length, data: products });
  }
  const p = Math.max(1, parseInt(page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const [products, total] = await Promise.all([
    Product.find(filter).populate('category', 'name').sort({ name: 1 }).skip((p - 1) * limit).limit(limit),
    Product.countDocuments(filter),
  ]);
  res.status(200).json({ success: true, count: products.length, data: products, pagination: { page: p, limit, total, pages: Math.ceil(total / limit) } });
});


// @desc    Get single product
// @route   GET /api/products/:id
// @access  Public
exports.getProduct = asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new ErrorResponse(`Invalid product ID: ${req.params.id}`, 400));
  }
  const product = await Product.findById(req.params.id).populate('category');
  if (!product) {
    return next(new ErrorResponse(`Product not found with id of ${req.params.id}`, 404));
  }
  res.status(200).json({ success: true, data: product });
});


/**
 * @desc    Create product
 * @route   POST /api/products
 * @access  Private/owner
 */

// Checks an uploaded image (if any) from its bytes. Returns the detected type, null when no file
// was sent, or sends a 400 and returns false.
const imageOf = (req, res) => {
  if (!req.file) return null;
  const type = detectImageType(req.file.buffer);
  if (!type) {
    res.status(400).json({ success: false, error: 'Image must be a JPEG, PNG, GIF or WebP file.' });
    return false;
  }
  return type;
};
const imageName = (productId) => `photo_${productId}-${Date.now()}`;

exports.createProduct = asyncHandler(async (req, res, next) => {
  const type = imageOf(req, res);
  if (type === false) return undefined;
  const productData = { ...cleanBody(req.body).data, user: req.user.id, _id: new mongoose.Types.ObjectId() };

  // The image is written first under a new name; if saving the product fails it is removed.
  let saved;
  if (type) {
    saved = saveImage(req.file.buffer, imageName(productData._id), type);
    productData.imageUrl = saved;
  }
  let product;
  try {
    product = await Product.create(productData);
  } catch (err) {
    if (saved) removeUpload(saved);
    throw err;
  }

  res.status(201).json({
    success: true,
    data: product
  });
});

/**
 * @desc    Update product
 * @route   PUT /api/products/:id
 * @access  Private/Admin
 */
exports.updateProduct = asyncHandler(async (req, res, next) => {
  const type = imageOf(req, res);
  if (type === false) return undefined;
  const { data: updateData, unset } = cleanBody(req.body);
  if (Object.keys(unset).length) updateData.$unset = unset;

  const existing = mongoose.Types.ObjectId.isValid(req.params.id) ? await Product.findById(req.params.id).select('imageUrl').lean() : null;
  if (!existing) {
    return next(new ErrorResponse(`Product not found with id of ${req.params.id}`, 404));
  }

  // A new image gets a new name, so the old one stays valid until the update has succeeded.
  let saved;
  if (type) {
    saved = saveImage(req.file.buffer, imageName(req.params.id), type);
    updateData.imageUrl = saved;
  }
  let updatedProduct;
  try {
    updatedProduct = await Product.findByIdAndUpdate(req.params.id, updateData, {
      new: true,
      runValidators: true
    });
  } catch (err) {
    if (saved) removeUpload(saved);
    throw err;
  }
  if (!updatedProduct) {
    if (saved) removeUpload(saved);
    return next(new ErrorResponse(`Product not found with id of ${req.params.id}`, 404));
  }
  if (saved && existing.imageUrl && existing.imageUrl !== saved) removeUpload(existing.imageUrl);

  res.status(200).json({
    success: true,
    data: updatedProduct
  });
});


/**
 * @desc    Delete product
 * @route   DELETE /api/products/:id
 * @access  Private/Admin
 */
exports.deleteProduct = asyncHandler(async (req, res, next) => {
  const product = await Product.findById(req.params.id);
  if (!product) {
    return next(new ErrorResponse(`Product not found with id of ${req.params.id}`, 404));
  }
  const usedBy = await productReferences(product._id);
  if (usedBy) return refusal(res, 'product', usedBy);

  await product.deleteOne();
  // Only a plain file name inside the upload folder is ever removed.
  if (product.imageUrl) removeUpload(product.imageUrl);
  res.status(200).json({ success: true, data: {} });
});
// NOTE: The separate `uploadProductPhoto` route is now redundant because the
// `updateProduct` route handles image uploads. You can remove it unless
// you have a specific reason to keep it. For simplicity, I've left it out here.