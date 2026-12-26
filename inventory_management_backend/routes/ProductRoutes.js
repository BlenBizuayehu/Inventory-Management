const express = require("express");
const router = express.Router();

const {
    getAllProducts,
    getProduct,
    createProduct,
    updateProduct,
    deleteProduct,
} = require("../controllers/ProductController"); // Adjust path if needed

const { protect, authorize } = require("../middleware/auth"); // Adjust path if needed

// Images are verified from their bytes in the controller (config/uploads.js, utils/imageFile.js).
const { imageUpload, uploadErrors } = require('../config/uploads');


// --- Route Definitions ---

// Product data includes selling prices: signed-in users only.
router.get("/", protect, getAllProducts);
router.get("/:id", protect, getProduct);

// REMOVED: The complex `protectedUpload` function is no longer needed.

// --- THIS IS THE FIX ---
// We apply the middleware as a simple, sequential list.
// Express will run them in order: protect -> authorize -> upload -> createProduct
router.post(
    "/",
    protect,
    authorize("owner", "admin"), // Allow both roles
    imageUpload.single("image"), // kept in memory; verified before anything is written
    uploadErrors,
    createProduct // Finally, the controller runs with req.body and req.file available
);

router.put(
    "/:id",
    protect,
    authorize("owner", "admin"),
    imageUpload.single("image"),
    uploadErrors,
    updateProduct
);
// --- END OF FIX ---


router.delete(
  "/:id",
  protect,
  authorize("owner", "admin"), // Also good to allow admin here
  deleteProduct
);

module.exports = router;