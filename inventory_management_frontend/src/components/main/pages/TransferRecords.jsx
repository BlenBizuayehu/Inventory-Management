// Transfer records: every transfer the user may see, with links to its details. Transfers saved
// before batch tracking are marked; they cannot be edited, only corrected once from their page.
import { useEffect, useState } from 'react';
import { FaExchangeAlt } from 'react-icons/fa';
import { Link, useNavigate } from 'react-router-dom';
import api, { errorMessage } from '../../../api';
import PermissionWrapper from '../../system/PermissionWrapper';
import StatusMessage from '../../system/StatusMessage';
import './TransferRecords.css';

const linePieces = (p) => (p.packs || 0) * (p.piecesPerPack || 1) + (p.pieces || 0);

const TransferRecords = () => {
  const navigate = useNavigate();
  const [transfers, setTransfers] = useState([]);
  const [historical, setHistorical] = useState(new Map());
  const [names, setNames] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const [list, legacy, locations] = await Promise.all([
          api.get('/transfers'),
          api.get('/transfers/historical'),
          api.get('/transfers/locations'),
        ]);
        setTransfers(list.data.data || []);
        setHistorical(new Map((legacy.data.data || []).map((t) => [t._id, t])));
        const { shops = [], stores = [] } = locations.data.data || {};
        setNames(new Map([...shops, ...stores].map((l) => [String(l.id), l.name])));
      } catch (err) {
        setError(errorMessage(err, 'Could not load transfers.'));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) return <StatusMessage type="loading">Loading transfers...</StatusMessage>;
  if (error) return <StatusMessage type="error">{error}</StatusMessage>;

  const nameOf = (id) => names.get(String(id?._id || id)) || 'Unknown';
  const uncorrected = [...historical.values()].filter((t) => !t.correctedAt).length;

  return (
    <div className="dashboard-page">
      <div className="page-header">
        <h1 className="page-title"><FaExchangeAlt /> Transfer records</h1>
      </div>
      {uncorrected > 0 && (
        <div className="historical-note" role="note">
          {uncorrected} transfer(s) were recorded before batch tracking. They cannot be edited or deleted;
          open one to record a correction that returns its stock to the store.
        </div>
      )}
      {transfers.length === 0 ? (
        <StatusMessage type="empty">No transfers yet.</StatusMessage>
      ) : (
        <table className="data-table">
          <thead>
            <tr><th>Date</th><th>From store</th><th>To shop</th><th>Pieces</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {transfers.map((t) => {
              const legacy = historical.get(t._id);
              return (
                <tr key={t._id}>
                  <td>{new Date(t.transferDate).toLocaleDateString()}</td>
                  <td>{nameOf(t.fromLocation)}</td>
                  <td>{nameOf(t.toLocation)}</td>
                  <td>{(t.products || []).reduce((s, p) => s + linePieces(p), 0)}</td>
                  <td>{legacy ? (legacy.correctedAt ? 'Historical (corrected)' : 'Historical') : ''}</td>
                  <td>
                    <Link to={`/owner/dashboard/transfers/history/${t._id}`}>Details</Link>
                    {!legacy && (
                      <PermissionWrapper requiredPermission="role:owner|admin">
                        {' '}
                        <button type="button" className="link-button" onClick={() => navigate('/owner/dashboard/transfer', { state: { editData: { id: t._id } } })}>
                          Edit
                        </button>
                      </PermissionWrapper>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default TransferRecords;
