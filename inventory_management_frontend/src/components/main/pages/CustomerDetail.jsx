// One customer's account: details, balance, statement (credit sales and payments) and sales.
import { useCallback, useEffect, useState } from "react";
import { FaArrowLeft } from "react-icons/fa";
import { Link, useParams } from "react-router-dom";
import api, { errorMessage } from "../../../api";
import PermissionWrapper from "../../system/PermissionWrapper";
import { StatusMessage } from "../../system/StatusMessage";

const money = (v, currency = "") => `${currency ? `${currency} ` : ""}${Number(v || 0).toFixed(2)}`;
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");

const CustomerDetail = () => {
  const { id } = useParams();
  const [customer, setCustomer] = useState(null);
  const [statement, setStatement] = useState(null);
  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", notes: "" });
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [c, s, h] = await Promise.all([
        api.get(`/customers/${id}`),
        api.get(`/customers/${id}/statement`),
        api.get(`/customers/${id}/sales`),
      ]);
      setCustomer(c.data.data);
      setForm({ name: c.data.data.name, phone: c.data.data.phone || "", notes: c.data.data.notes || "" });
      setStatement(s.data.data);
      setSales(h.data.data || []);
    } catch (err) {
      setError(errorMessage(err, "Failed to load this customer."));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setFormError("Name is required."); return; }
    try {
      await api.put(`/customers/${id}`, { name: form.name.trim(), phone: form.phone.trim(), notes: form.notes });
      setEditing(false);
      setFormError("");
      load();
    } catch (err) {
      setFormError(errorMessage(err, "Failed to save."));
    }
  };

  if (loading) return <StatusMessage type="loading">Loading customer…</StatusMessage>;
  if (error) return <StatusMessage type="error" action={<p><Link to="/owner/dashboard/customers">Back to customers</Link></p>}>{error}</StatusMessage>;

  const currency = statement?.currencies?.[0] || "";
  return (
    <div className="page">
      <p><Link to="/owner/dashboard/customers"><FaArrowLeft /> Customers</Link></p>
      <h1>{customer.name}</h1>

      <div className="card">
        {editing ? (
          <form onSubmit={save} noValidate>
            <div className="form-grid">
              <label>Name*<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} /></label>
              <label>Phone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={30} /></label>
              <label>Notes<input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={500} /></label>
            </div>
            {formError && <div className="inline-error" role="alert">{formError}</div>}
            <p><button className="btn-primary" type="submit">Save</button> <button className="btn-secondary" type="button" onClick={() => setEditing(false)}>Cancel</button></p>
          </form>
        ) : (
          <>
            <p><strong>Phone:</strong> {customer.phone || "-"} &nbsp; <strong>Shop:</strong> {customer.shop?.name || "-"}</p>
            {customer.notes && <p><strong>Notes:</strong> {customer.notes}</p>}
            <PermissionWrapper requiredPermission="sales.create">
              <button className="btn-secondary" onClick={() => setEditing(true)}>Edit details</button>
            </PermissionWrapper>
          </>
        )}
      </div>

      <div className="summary-grid">
        <div className="summary-item"><span>Outstanding balance</span><strong>{money(customer.balance.outstanding, currency)}</strong></div>
        <div className="summary-item"><span>Total on credit</span><strong>{money(customer.balance.totalCredit, currency)}</strong></div>
        <div className="summary-item"><span>Total paid</span><strong>{money(customer.balance.totalPaid, currency)}</strong></div>
      </div>
      {statement.currencies.length > 1 && <div className="inline-error">This account has amounts in more than one currency; each line shows its own currency and totals are not converted.</div>}

      <div className="card data-table-wrap">
        <h2>Statement</h2>
        {statement.entries.length === 0 ? <StatusMessage type="empty">No credit sales or payments.</StatusMessage> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Type</th><th>Sale #</th><th className="num">Charged</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {statement.entries.map((e, i) => (
                <tr key={i}>
                  <td>{day(e.date)}</td>
                  <td>{e.type === "payment" ? `Payment${e.method ? ` (${e.method})` : ""}` : "Credit sale"}</td>
                  <td>{e.reference ?? "-"}</td>
                  <td className="num">{e.debit ? money(e.debit, e.currency) : ""}</td>
                  <td className="num">{e.credit ? money(e.credit, e.currency) : ""}</td>
                  <td className="num">{money(e.balance, e.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card data-table-wrap">
        <h2>Sales</h2>
        {sales.length === 0 ? <StatusMessage type="empty">No sales linked to this customer.</StatusMessage> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Sale #</th><th>Payment</th><th className="num">Total</th></tr></thead>
            <tbody>
              {sales.map((s) => (
                <tr key={s._id}><td>{day(s.createdAt)}</td><td>{s.saleNumber}</td><td>{s.paymentMethod}</td><td className="num">{money(s.total, s.currency)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default CustomerDetail;
