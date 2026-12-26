import { useCallback, useEffect, useState } from "react";
import { FaArrowLeft, FaBoxOpen, FaEdit, FaSearch, FaTrash } from "react-icons/fa";
import { Link, useLocation, useNavigate } from "react-router-dom";
import api, { errorMessage } from "../../../api";
import ProductImage from "../../system/ProductImage";
import PermissionWrapper from "../../system/PermissionWrapper";
import { StatusMessage } from "../../system/StatusMessage";
import "./AllProductsPage.css";

const PAGE_SIZE = 20;

const ProductsListPage = () => {
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();

  const fetchData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError("");
      const params = { page, limit: PAGE_SIZE };
      if (query) params.search = query;
      if (category) params.category = category;
      const productsRes = await api.get("/products", { params });
      setProducts(productsRes.data?.data || []);
      setPagination(productsRes.data?.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(`Failed to fetch products. ${errorMessage(err, "")}`);
    } finally {
      setIsLoading(false);
    }
  }, [page, query, category]);

  useEffect(() => {
    api.get("/categories").then((res) => setCategories(res.data?.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Open a product named in the URL (?productId=...), e.g. from the management page.
  useEffect(() => {
    const productId = new URLSearchParams(location.search).get('productId');
    if (!productId) return;
    api.get(`/products/${productId}`)
      .then((res) => {
        setSelectedProduct(res.data?.data || null);
        window.scrollTo({ top: 0, behavior: "smooth" });
      })
      .catch(() => setError("That product could not be found."));
  }, [location.search]);

  const handleEdit = (product) => {
    navigate('/owner/dashboard/products', { state: { productToEdit: product } });
  };

  const handleDelete = async (productId) => {
    if (!window.confirm("Are you sure? This will permanently delete the product.")) return;
    try {
      await api.delete(`/products/${productId}`);
      if (selectedProduct?._id === productId) setSelectedProduct(null);
      fetchData();
    } catch (err) {
      setError(errorMessage(err, "Failed to delete product."));
    }
  };

  const getCategoryName = (cat) => {
    if (cat && typeof cat === 'object') return cat.name || "Uncategorized";
    return categories.find((c) => c._id === cat)?.name || "Uncategorized";
  };

  const submitSearch = (e) => {
    e.preventDefault();
    setPage(1);
    setQuery(search.trim());
  };

  const detail = (label, value) => (value === undefined || value === null || value === '' ? null : (
    <div className="detail-row">
      <span className="detail-label">{label}:</span>
      <span>{value}</span>
    </div>
  ));

  return (
    <div className="products-list-page">
      <div className="page-header">
        <h1>
          <FaBoxOpen /> All Products
        </h1>
        <Link to="/owner/dashboard/products" className="back-button">
          <FaArrowLeft /> Back to Management
        </Link>
      </div>

      {error && (
        <div className="error-message" role="alert">
          {error}
          <button onClick={() => setError("")} className="close-error" aria-label="Dismiss">×</button>
        </div>
      )}

      {selectedProduct && (
        <div className="product-details-section">
          <h2>Product Details</h2>
          <div className="product-details-card">
            <div className="product-image-container">
              <ProductImage product={selectedProduct} category={getCategoryName(selectedProduct.category)} size="lg" />
            </div>
            <div className="product-info">
              <h3>{selectedProduct.name}</h3>
              {detail("Category", getCategoryName(selectedProduct.category))}
              {detail("Brand", selectedProduct.brand)}
              {detail("SKU", selectedProduct.sku)}
              {detail("Packaging", selectedProduct.packagingSize)}
              {detail("Pieces per pack", selectedProduct.piecesPerPack)}
              {detail("Selling price (per piece, before VAT)", selectedProduct.currentSellPrice ? Number(selectedProduct.currentSellPrice).toFixed(2) : "Not set")}
              {detail("Reference purchase price", selectedProduct.referencePurchasePrice !== undefined ? Number(selectedProduct.referencePurchasePrice).toFixed(2) : undefined)}
              {detail("Reorder level (pieces)", selectedProduct.reorderLevel)}
              {detail("Description", selectedProduct.description || "No description available")}
              <div className="actions-cell">
                <PermissionWrapper requiredPermission="products.edit">
                  <button onClick={() => handleEdit(selectedProduct)} className="edit-btn" aria-label="Edit product"><FaEdit /></button>
                </PermissionWrapper>
                <PermissionWrapper requiredPermission="products.delete">
                  <button onClick={() => handleDelete(selectedProduct._id)} className="delete-btn" aria-label="Delete product"><FaTrash /></button>
                </PermissionWrapper>
              </div>
            </div>
          </div>
        </div>
      )}

      <form className="product-search" onSubmit={submitSearch} role="search">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, SKU or brand"
          aria-label="Search products"
        />
        <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
        </select>
        <button type="submit"><FaSearch /> Search</button>
      </form>

      <div className="products-table-container">
        <h2>Products ({pagination.total})</h2>

        {isLoading ? (
          <StatusMessage type="loading">Loading products…</StatusMessage>
        ) : products.length === 0 ? (
          <StatusMessage type="empty">{query || category ? "No products match this search." : "No products yet."}</StatusMessage>
        ) : (
          <div className="table-responsive">
            <table className="products-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Brand</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr
                    key={product._id}
                    className={selectedProduct?._id === product._id ? "selected-row" : ""}
                    onClick={() => { setSelectedProduct(product); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  >
                    <td>
                      <span className="product-name-cell">
                        <ProductImage product={product} category={getCategoryName(product.category)} size="xs" />
                        <span>{product.name}{product.sku ? <small className="sku"> · {product.sku}</small> : null}</span>
                      </span>
                    </td>
                    <td>{product.brand || "-"}</td>
                    <td>{getCategoryName(product.category)}</td>
                    <td>{product.currentSellPrice ? Number(product.currentSellPrice).toFixed(2) : "Not set"}</td>
                    <td className="actions-cell">
                      <PermissionWrapper requiredPermission="products.edit">
                        <button onClick={(e) => { e.stopPropagation(); handleEdit(product); }} className="edit-btn" aria-label={`Edit ${product.name}`}><FaEdit /></button>
                      </PermissionWrapper>
                      <PermissionWrapper requiredPermission="products.delete">
                        <button onClick={(e) => { e.stopPropagation(); handleDelete(product._id); }} className="delete-btn" aria-label={`Delete ${product.name}`}><FaTrash /></button>
                      </PermissionWrapper>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination.pages > 1 && (
          <nav className="pagination" aria-label="Product pages">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <span>Page {pagination.page} of {pagination.pages}</span>
            <button disabled={page >= pagination.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </nav>
        )}
      </div>
    </div>
  );
};

export default ProductsListPage;
