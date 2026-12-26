import { useEffect, useMemo, useRef, useState } from "react";
import { FaBoxOpen, FaChevronDown, FaChevronUp, FaEdit, FaListUl, FaPlus, FaTrash } from "react-icons/fa";
import { Link, useLocation, useNavigate } from "react-router-dom"; // Add this import
import api, { ASSET_BASE_URL, errorMessage } from '../../../api';
import ProductImage from '../../system/ProductImage';
import "./ProductsPage.css";


// Optional catalogue fields; empty means "not set".
const CATALOGUE_FIELDS = ["sku", "brand", "packagingSize", "reorderLevel", "referencePurchasePrice"];
const EMPTY_CATALOGUE_FIELDS = Object.fromEntries(CATALOGUE_FIELDS.map((f) => [f, ""]));

const ProductsPage = () => {
  const [products, setProducts] = useState([]);
  const location = useLocation();
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category: "",
    unit: "piece",
    piecesPerPack: 1,
    image: null,
    imageUrl: "",
    newCategory: "",
    ...EMPTY_CATALOGUE_FIELDS
  });

  const [, setIsSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState([]);
  const [categoryEditId, setCategoryEditId] = useState(null);
  const [categoryEditName, setCategoryEditName] = useState("");
  const [showCategories, setShowCategories] = useState(false);
   const navigate = useNavigate();

  // Keep track of object URLs to revoke later
  const imageUrlRef = useRef(null);

  // Fetch products only
   const fetchAllData = async () => {
    setIsLoading(true);
    setError("");
    try {
      // Use your 'api' instance for clean, authorized requests
      const [productsRes, categoriesRes] = await Promise.all([
        api.get("/products"),
        api.get("/categories")
      ]);

      const fetchedProducts = productsRes.data?.data || [];
      setProducts(fetchedProducts);
      setCategories(categoriesRes.data?.data || []);
    } catch (err) {
      setError("Failed to fetch page data. The server may be offline.");
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  // Fetch all data on component mount
  useEffect(() => {
    fetchAllData();
  }, []);


   useEffect(() => {
    const productToEdit = location.state?.productToEdit;
    if (productToEdit) {
      setEditingId(productToEdit._id);
      setFormData({
        name: productToEdit.name,
        description: productToEdit.description || "",
        category: productToEdit.category,
        unit: productToEdit.unit || "piece",
        piecesPerPack: productToEdit.piecesPerPack || 1,
        image: null,
        imageUrl: productToEdit.imageUrl ? `${ASSET_BASE_URL}/uploads/${productToEdit.imageUrl}` : "",
        newCategory: "",
        ...Object.fromEntries(CATALOGUE_FIELDS.map((f) => [f, productToEdit[f] ?? ""]))
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [location.state]); 


  const handleProductClick = (productId) => {
  // Change this line - use the correct route path
  navigate(`/owner/dashboard/allproducts?productId=${productId}`);
};


  const handleChange = (e) => {
    const { name, value } = e.target;
    // If unit changes to/from pack/box, reset piecesPerPack

    if (name === 'unit') {
    setFormData(prev => ({
      ...prev,
      [name]: value,
      piecesPerPack: (value === 'pack' || value === 'box') ? prev.piecesPerPack : 1
    }));
  } else {
    setFormData(prev => ({ ...prev, [name]: value }));
  }
  };

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      // Revoke previous object URL to avoid memory leaks
      if (imageUrlRef.current) {
        URL.revokeObjectURL(imageUrlRef.current);
      }
      const newUrl = URL.createObjectURL(file);
      imageUrlRef.current = newUrl;
      setFormData((prev) => ({
        ...prev,
        image: file,
        imageUrl: newUrl
      }));
    }
  };

 const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError("");
    try {
      const formDataToSend = new FormData();
      formDataToSend.append("name", formData.name);
      formDataToSend.append("description", formData.description);
      formDataToSend.append("category", formData.category);
      formDataToSend.append("unit", formData.unit);
      formDataToSend.append("piecesPerPack", formData.piecesPerPack);
      // Empty optional fields are sent as "" so an edit can clear them (the server unsets them).
      for (const f of CATALOGUE_FIELDS) {
        if (editingId || String(formData[f]).trim() !== "") formDataToSend.append(f, String(formData[f]).trim());
      }
      if (formData.image) formDataToSend.append("image", formData.image);
      
      if (editingId) {
        await api.put(`/products/${editingId}`, formDataToSend, { headers: { "Content-Type": "multipart/form-data" } });
      } else {
        await api.post("/products", formDataToSend, { headers: { "Content-Type": "multipart/form-data" } });
      }
      resetForm();
      fetchAllData();
    } catch (err) {
      setError(errorMessage(err, "Failed to save product."));
    } finally {
      setIsSubmitting(false);
    }
  };
  


  const resetForm = () => {
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
    imageUrlRef.current = null;
    setFormData({
      name: "", description: "", category: "", unit: "piece",
      piecesPerPack: 1, image: null, imageUrl: "", newCategory: "", ...EMPTY_CATALOGUE_FIELDS
    });
    setEditingId(null);
  };


  // --- Category add ---
  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!formData.newCategory.trim()) return;

    try {
      const res = await api.post("/categories", {
        name: formData.newCategory.trim()
      });
      setCategories((prev) => [...prev, res.data.data]);
      setFormData((prev) => ({ ...prev, newCategory: "" }));
    } catch {
      alert("Failed to add category");
    }
  };

  // --- Category delete ---
  const handleCategoryDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this category?")) return;

    try {
      await api.delete(`/categories/${id}`);

      setCategories((prev) => prev.filter((c) => c._id !== id));
    } catch (err) {
      alert("Failed to delete category");
      console.error(err);
    }
  };

  // --- Category edit ---
  const startEditingCategory = (category) => {
    setCategoryEditId(category._id);
    setCategoryEditName(category.name);
  };

  const cancelEditingCategory = () => {
    setCategoryEditId(null);
    setCategoryEditName("");
  };

  const saveCategoryEdit = async () => {
    if (!categoryEditName.trim()) return alert("Category name cannot be empty");
    try {
      await api.put(`/categories/${categoryEditId}`, {
        name: categoryEditName.trim()
      });

      setCategories((prev) =>
        prev.map((cat) =>
          cat._id === categoryEditId ? { ...cat, name: categoryEditName.trim() } : cat
        )
      );
      cancelEditingCategory();
    } catch (err) {
      alert("Failed to update category");
      console.error(err);
    }
  };

  // A preview of the range: the first product of each category, up to eight.
  const featuredProducts = useMemo(() => {
    const picked = [];
    for (const category of categories) {
      const product = products.find((p) => String(p.category) === String(category._id));
      if (product) picked.push(product);
      if (picked.length === 8) break;
    }
    for (const product of products) {
      if (picked.length >= 8) break;
      if (!picked.includes(product)) picked.push(product);
    }
    return picked;
  }, [products, categories]);

  return (
    <div className="dashboard-page products-page">
      <div className="page-header">
        <div>
          <h1 className="page-title"><FaBoxOpen /> Products</h1>
          <p className="page-subtitle">{products.length} products in {categories.length} categories. Add or edit products and manage categories.</p>
        </div>
        <div className="page-actions">
          <Link to="/owner/dashboard/allproducts" className="btn">Browse full catalogue</Link>
        </div>
      </div>

      {error && (
        <div className="error-message">
          {error}
          <button onClick={() => setError("")} className="close-error">
            ×
          </button>
        </div>
      )}


      

      <div className="products-layout">
        <section className="products-catalogue">
      <div className="products-grid-section">
        <div className="section-head">
          <h2>Across the range</h2>
          <span className="muted">One product from each category</span>
        </div>
        {isLoading && featuredProducts.length === 0 ? (
          <div className="loading">Loading products...</div>
        ) : (
          <div className="products-grid">
            {featuredProducts.length === 0 ? (
              <div className="no-products">No featured products available</div>
            ) : (
              featuredProducts.map((product) => {
                const productCategory = categories.find((c) => c._id === product.category);
                return (
                  <div 
                    key={product._id} 
                    className="product-card"
                    onClick={() => handleProductClick(product._id)}
                  >
                    <div className="product-image">
                    <ProductImage product={product} category={productCategory?.name} />
                  </div>
                    <div className="product-info">
                      <h3>{product.name}</h3>
                      <p className="category">{productCategory?.name || "Uncategorized"}</p>
                      <p className="product-meta">
                        {product.packagingSize && <span>{product.packagingSize}</span>}
                        <span className="money">{product.currentSellPrice ? `${Number(product.currentSellPrice).toFixed(2)} per piece` : "No price set"}</span>
                      </p>
                    </div>
                    
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      <div className="page-footer">
        <Link to="/owner/dashboard/allproducts" className="view-all-button">
          View All Products
        </Link>
      </div>

    <div className="categories-section">
        <button 
          className="toggle-categories-btn"
          onClick={() => setShowCategories(!showCategories)}
        >
          <FaListUl /> {showCategories ? 'Hide' : 'Show'} Categories Management
          {showCategories ? <FaChevronUp /> : <FaChevronDown />}
        </button>

        {showCategories && (
          <>
            <form
              onSubmit={handleAddCategory}
              className="category-form"
            >
              <div className="form-group">
                <label>Add New Category</label>
                <div className="category-input-group">
                  <input
                    type="text"
                    name="newCategory"
                    value={formData.newCategory || ""}
                    onChange={(e) => setFormData((prev) => ({ ...prev, newCategory: e.target.value }))}
                    placeholder="Enter category name"
                  />
                  <button 
                    type="submit" 
                    className="submit-button" 
                    disabled={!formData.newCategory?.trim()}
                  >
                    Add
                  </button>
                </div>
              </div>
            </form>

            <div className="table-container">
              <h2>Category List</h2>
              {categories.length === 0 ? (
                <p>No categories available</p>
              ) : (
                <table className="categories-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((category) => (
                      <tr key={category._id}>
                        <td>
                          {categoryEditId === category._id ? (
                            <input
                              type="text"
                              value={categoryEditName}
                              onChange={(e) => setCategoryEditName(e.target.value)}
                              className="category-edit-input"
                            />
                          ) : (
                            category.name
                          )}
                        </td>
                        <td>
                          {categoryEditId === category._id ? (
                            <>
                              <button
                                onClick={saveCategoryEdit}
                                className="save-button"
                                title="Save"
                              >
                                Save
                              </button>
                              <button
                                onClick={cancelEditingCategory}
                                className="cancel-button"
                                title="Cancel"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => startEditingCategory(category)}
                                className="edit-btn"
                                title="Edit"
                              >
                                <FaEdit />
                              </button>
                              <button
                                onClick={() => handleCategoryDelete(category._id)}
                                className="delete-btn"
                                title="Delete"
                              >
                                <FaTrash />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
      </div>
        </section>
        <aside className="panel product-form-panel" aria-labelledby="product-form-title">
          <h2 id="product-form-title">{editingId ? "Edit product" : "Add a product"}</h2>
          <form onSubmit={handleSubmit} className="product-form">
            <div className="form-group span-2">
              <label>Product Name*</label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-group span-2">
              <label>Description</label>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                rows="3"
              />
            </div>

            <div className="form-group span-2">
              <label>Category*</label>
              <select
                name="category"
                value={formData.category}
                onChange={handleChange}
                required
              >
                <option value="">Select Category</option>
                {categories.map((category) => (
                  <option key={category._id} value={category._id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Unit of Measurement*</label>
              <select
                name="unit"
                value={formData.unit}
                onChange={handleChange}
                required
              >
                <option value="piece">Piece</option>
                <option value="kg">Kilogram</option>
                <option value="liter">Liter</option>
                <option value="gallon">Gallon</option>
                <option value="box">Box</option>
                <option value="pack">Pack</option>
                <option value="set">Set</option>
                <option value="pair">Pair</option>
                <option value="meter">Meter</option>
                <option value="gram">Gram</option>
              </select>
            </div>
            <div className="form-group">
              <label>Pieces per Pack*</label>
              <input
                type="number"
                name="piecesPerPack"
                min="1"
                value={formData.piecesPerPack}
                onChange={handleChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="product-brand">Brand</label>
              <input id="product-brand" type="text" name="brand" maxLength={60} value={formData.brand} onChange={handleChange} placeholder="e.g. TotalEnergies" />
            </div>
            <div className="form-group">
              <label htmlFor="product-sku">SKU (unique, optional)</label>
              <input id="product-sku" type="text" name="sku" maxLength={60} value={formData.sku} onChange={handleChange} />
            </div>
            <div className="form-group">
              <label htmlFor="product-packaging">Packaging size</label>
              <input id="product-packaging" type="text" name="packagingSize" maxLength={40} value={formData.packagingSize} onChange={handleChange} placeholder="e.g. 4 L" />
            </div>
            <div className="form-group">
              <label htmlFor="product-reorder">Reorder level (pieces)</label>
              <input id="product-reorder" type="number" min="0" step="1" name="reorderLevel" value={formData.reorderLevel} onChange={handleChange} />
            </div>
            <div className="form-group">
              <label htmlFor="product-refprice">Reference buy price</label>
              <input id="product-refprice" type="number" min="0" step="0.01" name="referencePurchasePrice" value={formData.referencePurchasePrice} onChange={handleChange} />
            </div>

            <div className="form-group span-2">
              <label>Product Image</label>
              <input type="file" accept="image/*" onChange={handleImageChange} />
              {formData.imageUrl && (
                <img src={formData.imageUrl} alt="Preview" className="image-preview" />
              )}
            </div>

            <div className="form-actions">
              <button type="submit" className="submit-button" disabled={isLoading}>
                {isLoading ? (
                  "Processing..."
                ) : (
                  <>
                    {editingId ? <FaEdit /> : <FaPlus />}
                    {editingId ? "Update" : "Add"} Product
                  </>
                )}
              </button>
              {editingId && (
                <button
                  type="button"
                  className="cancel-button"
                  onClick={resetForm}
                  disabled={isLoading}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </aside>
      </div>
    </div>
  );
};

export default ProductsPage;