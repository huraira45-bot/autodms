import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import './BookingServices.css';
import { useTrackerPermissions } from '../../context/useTrackerInstallationAccess';
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
export function TrackerInstallationDialog({ booking, onClose, onSaved }) {
  const permissions = useTrackerPermissions(),
    installed = !!booking.TrackerInstalled,
    canSave = permissions[installed ? 'edit' : 'insert'];
  const [form, setForm] = useState({
    TrackerCompany: booking.TrackerCompany || '',
    InstallerName: booking.TrackerInstallerName || '',
    InstalledOn: booking.TrackerInstalledOn?.slice(0, 10) || today(),
    MobileNumber: booking.TrackerMobileNumber || '',
    ExpectedVersion: booking.TrackerInstallationVersion || 0,
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const change = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await axios[installed ? 'put' : 'post'](
        '/api/tracker-installations/' + booking.BookingID,
        form,
      );
      await onSaved();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    const Reason = window.prompt('Reason for removing this installation record:');
    if (!Reason?.trim()) return;
    setBusy(true);
    setError('');
    try {
      await axios.delete('/api/tracker-installations/' + booking.BookingID, {
        data: { ExpectedVersion: form.ExpectedVersion, Reason },
      });
      await onSaved();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="service-modal-backdrop">
      <section
        className="card booking-service-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tracker-install-title"
      >
        <h3 id="tracker-install-title">Tracker installation - {booking.BookingNo}</h3>
        <p>
          {booking.CustomerName}
          {booking.ChasisNo ? ' / ' + booking.ChasisNo : ''}
        </p>
        {error && (
          <p role="alert" className="erp-alert danger">
            {error}
          </p>
        )}
        <form onSubmit={submit}>
          <fieldset className="service-grid service-bill-grid" disabled={busy || !canSave}>
            <label className="service-field">
              Tracker company
              <input
                autoFocus
                required
                maxLength={200}
                value={form.TrackerCompany}
                onChange={(e) => change('TrackerCompany', e.target.value)}
              />
            </label>
            <label className="service-field">
              Installer name
              <input
                required
                maxLength={200}
                value={form.InstallerName}
                onChange={(e) => change('InstallerName', e.target.value)}
              />
            </label>
            <label className="service-field">
              Installation date
              <input
                required
                type="date"
                max={today()}
                value={form.InstalledOn}
                onChange={(e) => change('InstalledOn', e.target.value)}
              />
            </label>
            <label className="service-field">
              Mobile number
              <input
                required
                type="tel"
                maxLength={40}
                value={form.MobileNumber}
                onChange={(e) => change('MobileNumber', e.target.value)}
              />
            </label>
          </fieldset>
          <div className="service-actions">
            {installed && permissions.delete && (
              <button type="button" className="erp-btn" disabled={busy} onClick={remove}>
                Remove record
              </button>
            )}
            <button type="button" className="erp-btn" disabled={busy} onClick={onClose}>
              Close
            </button>
            {canSave && (
              <button className="erp-btn erp-btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Save installation'}
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
export default function TrackerInstallation() {
  const permissions = useTrackerPermissions(),
    [rows, setRows] = useState([]),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [selected, setSelected] = useState(null),
    [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setRows(
        (await axios.get('/api/tracker-installations/bookings', { params: { search: query } }))
          .data,
      );
      setError('');
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }, [query]);
  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);
  return (
    <div className="booking-service-page">
      <header className="service-page-header">
        <h2>Tracker Installations</h2>
        <p>
          Find a booking and record its tracker company, installer, installation date and mobile
          number.
        </p>
      </header>
      {error && (
        <p role="alert" className="erp-alert danger">
          {error}
        </p>
      )}
      <form
        className="card service-card service-search-bar"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search);
        }}
      >
        <label className="service-field">
          Find booking
          <input
            maxLength={150}
            placeholder="Booking / DMS / customer / chassis"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button className="erp-btn">Search</button>
        <button type="button" className="erp-btn" onClick={load}>
          Refresh
        </button>
      </form>
      <div className="card service-card service-table-scroll">
        <table className="erp-table">
          <thead>
            <tr>
              {[
                'Booking / DMS',
                'Customer / chassis',
                'Installation',
                'Company / installer',
                'Date / mobile',
                'Action',
              ].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.BookingID}>
                <td>
                  {r.BookingNo}
                  <div>{r.DMSBookingNumber}</div>
                </td>
                <td>
                  {r.CustomerName}
                  <div>{r.ChasisNo || 'Not allocated'}</div>
                </td>
                <td>{r.TrackerInstalled ? 'Installed' : 'Not installed'}</td>
                <td>
                  {r.TrackerCompany || '-'}
                  <div>{r.TrackerInstallerName}</div>
                </td>
                <td>
                  {r.TrackerInstalledOn?.slice(0, 10)}
                  <div>{r.TrackerMobileNumber}</div>
                </td>
                <td>
                  {(r.TrackerInstalled || permissions.insert) && (
                    <button className="erp-btn" onClick={() => setSelected(r)}>
                      {r.TrackerInstalled ? 'View / edit' : 'Add installation'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p>No matching bookings. Search by booking number, DMS number, customer or chassis.</p>
        )}
        <p>Showing up to 100 matches.</p>
      </div>
      {selected && (
        <TrackerInstallationDialog
          booking={selected}
          onClose={() => setSelected(null)}
          onSaved={async () => {
            setSelected(null);
            await load();
          }}
        />
      )}
    </div>
  );
}
