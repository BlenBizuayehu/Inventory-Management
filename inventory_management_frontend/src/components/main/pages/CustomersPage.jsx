// Customers of the user's shops: search, add, open a customer's account.
import { useCallback, useEffect, useState } from "react";
import { FaPlus, FaSearch, FaUserFriends } from "react-icons/fa";
import { useNavigate } from "react-router-dom";
import api, { errorMessage } from "../../../api";
import PermissionWrapper from "../../system/PermissionWrapper";
import { StatusMessage } from "../../system/StatusMessage";

const PAGE_SIZE = 20;
const emptyForm = { name: "", phone: "", shop: "", notes: "" };

const CustomersPage = () => {
  const navigate = useNavigate();
  const [shops, setShops] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [shopFilter, setShopFilter] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");

  useEffect(() => {
    api.get("/shops").then((res) => {
      const list = res.data?.data || res.data || [];
      setShops(list);
      if (list.length === 1) setForm((f) => ({ ...f, shop: list[0]._id }));
    }).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = { page, limit: PAGE_SIZE };
      if (query) params.search = query;
      if (shopFilter) params.shop = shopFilter;
      const res = await api.get("/customers", { params });
      setCustomers(res.data.data || []);
      setPagination(res.data.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(errorMessage(err, "Failed to load customers."));
    } finally {
      setLoading(false);
    }
  }, [page, query, shopFilter]);

  useEffect(() => { load(); }, [load]);

  const validate = () => {
    const errors = {};
    if (!form.name.trim()) errors.name = "Name is required.";
    if (!form.shop) errors.shop = "Choose a shop.";
    if (form.phone && !/^[+0-9 ()-]{6,30}$/.test(form.phone.trim())) errors.phone = "Enter a valid phone number.";
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const create = async (e) => {
    e.preventDefault();
    setSaved("");
    if (!validate()) return;
    setSaving(true);
    try {
      await api.post("/customers", { ...form, name: form.name.trim(), phone: form.phone.trim() });
      setSaved(`Customer "${form.name.trim()}" added.`);
      setForm((f) => ({ ...emptyForm, shop: f.shop }));
      load();
    } catch (err) {
      setFormErrors({ submit: errorMessage(err, "Failed to add customer.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page">
      <h1><FaUserFriends /> Customers</h1>

      <PermissionWrapper requiredPermission="sales.create">
        <form className="card" onSubmit={create} noValidate>
          <h2>Add customer</h2>
          <div className="form-grid">
            <label>Name*
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} />
              {formErrors.name && <span className="field-error">{formErrors.name}</span>}
            </label>
            <label>Phone
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={30} />
              {formErrors.phone && <span className="field-error">{formErrors.phone}</span>}
            </label>
            <label>Shop*
              <select value={form.shop} onChange={(e) => setForm({ ...form, shop: e.target.value })}>
                <option value="">Choose a shop</option>
                {shops.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
              </select>
              {formErrors.shop && <span className="field-error">{formErrors.shop}</span>}
            </label>
            <label>Notes
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={500} />
            </label>
          </div>
          {formErrors.submit && <div className="inline-error" role="alert">{formErrors.submit}</div>}
          {saved && <div className="inline-success">{saved}</div>}
          <p><button className="btn-primary" type="submit" disabled={saving}><FaPlus /> {saving ? "Saving…" : "Add customer"}</button></p>
        </form>
      </PermissionWrapper>

      <form className="list-toolbar" role="search" onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(search.trim()); }}>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or phone" aria-label="Search customers" />
        {shops.length > 1 && (
          <select value={shopFilter} onChange={(e) => { setShopFilter(e.target.value); setPage(1); }} aria-label="Filter by shop">
            <option value="">All my shops</option>
            {shops.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        )}
        <button type="submit"><FaSearch /> Search</button>
      </form>

      {error ? <StatusMessage type="error">{error}</StatusMessage>
        : loading ? <StatusMessage type="loading">Loading customers…</StatusMessage>
        : customers.length === 0 ? <StatusMessage type="empty">{query ? "No customers match this search." : "No customers yet."}</StatusMessage>
        : (
          <div className="card data-table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Phone</th><th>Shop</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c._id} className="clickable" tabIndex={0}
                    onClick={() => navigate(`/owner/dashboard/customers/${c._id}`)}
                    onKeyDown={(e) => { if (e.key === "Enter") navigate(`/owner/dashboard/customers/${c._id}`); }}>
                    <td>{c.name}</td><td>{c.phone || "-"}</td><td>{c.shop?.name || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pagination.pages > 1 && (
              <nav className="pagination" aria-label="Customer pages">
                <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <span>Page {pagination.page} of {pagination.pages}</span>
                <button disabled={page >= pagination.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </nav>
            )}
          </div>
        )}
    </div>
  );
};

export default CustomersPage;
