import './BookingServices.css';
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useSalesAccess } from '../../context/useSalesAccess';
const empty = { VendorName: '', ServiceType: 'All', Contact: '', IsActive: true };
export default function ServiceVendors() {
  const access = useSalesAccess('service_vendors');
  const [rows, setRows] = useState([]),
    [form, setForm] = useState(empty),
    [id, setId] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const load = useCallback(async () => {
    try {
      setRows((await axios.get('/api/booking-services/vendors')).data);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }, []);
  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await axios[id ? 'put' : 'post'](
        '/api/booking-services/vendors' + (id ? '/' + id : ''),
        form,
      );
      setId(null);
      setForm(empty);
      setMessage('Vendor saved.');
      await load();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(row) {
    if (
      !window.confirm(
        'Delete vendor ' + row.VendorName + '? Vendors with history can only be deactivated.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      await axios.delete('/api/booking-services/vendors/' + row.VendorID);
      await load();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="booking-service-page">
      <header className="service-page-header">
        <h2>Insurance, Tracker & Registration Vendors</h2>
        <p>
          Set up service vendors here. No accounting account is needed. History is retained when a
          vendor is deactivated.
        </p>
      </header>
      {error && (
        <p role="alert" className="erp-alert danger">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {(access.allows('insert') || id) && (
        <form className="card service-card" onSubmit={save}>
          <h3 className="service-section-title">{id ? 'Edit vendor' : 'New vendor'}</h3>
          <fieldset disabled={busy} className="service-grid service-vendor-grid">
            <label className="service-field">
              Vendor name
              <input
                required
                maxLength={200}
                value={form.VendorName}
                onChange={(e) => setForm({ ...form, VendorName: e.target.value })}
              />
            </label>
            <label className="service-field">
              Service
              <select
                value={form.ServiceType}
                onChange={(e) => setForm({ ...form, ServiceType: e.target.value })}
              >
                {['All', 'Insurance', 'Tracker', 'Registration'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label className="service-field">
              Contact / phone
              <input
                maxLength={200}
                value={form.Contact}
                onChange={(e) => setForm({ ...form, Contact: e.target.value })}
              />
            </label>
            <div className="service-vendor-footer">
              <label className="service-checkbox">
                <input
                  type="checkbox"
                  checked={form.IsActive}
                  onChange={(e) => setForm({ ...form, IsActive: e.target.checked })}
                />{' '}
                Active
              </label>
              <div className="service-actions">
                <button
                  className="erp-btn erp-btn-primary"
                  disabled={!access.allows(id ? 'edit' : 'insert')}
                >
                  Save vendor
                </button>
                <button
                  type="button"
                  className="erp-btn"
                  onClick={() => {
                    setId(null);
                    setForm(empty);
                  }}
                >
                  Clear
                </button>
              </div>
            </div>
          </fieldset>
        </form>
      )}
      <div className="card service-card">
        <h3 className="service-section-title">
          Service vendors <span className="service-count">{rows.length}</span>
        </h3>
        <div className="service-table-scroll">
          <table className="erp-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Service</th>
                <th>Contact</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.VendorID}>
                  <td>{r.VendorName}</td>
                  <td>{r.ServiceType}</td>
                  <td>{r.Contact || '-'}</td>
                  <td>
                    <span className={`service-badge ${r.IsActive ? 'service-badge-success' : ''}`}>
                      {r.IsActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <div className="service-row-actions">
                      {access.allows('edit') && (
                        <button
                          className="erp-btn"
                          disabled={busy}
                          onClick={() => {
                            setId(r.VendorID);
                            setForm({ ...r, IsActive: !!r.IsActive, Contact: r.Contact || '' });
                          }}
                        >
                          Edit
                        </button>
                      )}
                      {access.allows('delete') && (
                        <button className="erp-btn" disabled={busy} onClick={() => remove(r)}>
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p>No vendors yet.</p>}
      </div>
    </div>
  );
}
