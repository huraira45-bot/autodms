import './BookingServices.css';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import SearchableSelect from '../../components/SearchableSelect';
import ScanDocumentsButton from './ScanDocumentsButton';
import { useSalesAccess } from '../../context/useSalesAccess';
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const fmt = (n) =>
  Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const uuid = () =>
  '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(
      16,
    ),
  );
export function ProofInput({
  file,
  setFile,
  busy,
  onBusyChange,
  label = 'Payment proof (required)',
}) {
  return (
    <div className="service-proof">
      <label className="service-field">
        {label}
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(e) => setFile(e.target.files[0] || null)}
        />
      </label>
      <ScanDocumentsButton
        disabled={busy}
        format="pdf"
        onScanned={(files) => setFile(files[0] || null)}
        onBusyChange={onBusyChange}
      />
      {file && <p className="service-file-name">Selected: {file.name}</p>}
    </div>
  );
}
export function VoucherLink({ id, no, status }) {
  return id ? (
    <span className="service-voucher">
      <Link
        to={
          '/vouchers/' +
          (no?.startsWith('BRV') ? 'brv' : no?.startsWith('BPV') ? 'bpv' : 'jv') +
          '?id=' +
          id
        }
      >
        {no || '#' + id}
      </Link>{' '}
      <small className={`service-badge ${status === 'Posted' ? 'service-badge-success' : ''}`}>
        {status || 'Draft'}
      </small>
    </span>
  ) : (
    <span>-</span>
  );
}
export default function BookingServices({ billing = false }) {
  const access = useSalesAccess(billing ? 'service_bills' : 'booking_services'),
    [params] = useSearchParams();
  const [options, setOptions] = useState({ vendors: [], employees: [], banks: [] }),
    [rows, setRows] = useState([]),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [scanBusy, setScanBusy] = useState(false);
  const [vendor, setVendor] = useState(''),
    [search, setSearch] = useState(''),
    [bookingOptions, setBookingOptions] = useState([]),
    [proof, setProof] = useState(null),
    [selected, setSelected] = useState(null);
  const [form, setForm] = useState(() => ({
    RequestID: uuid(),
    BookingID: params.get('bookingId') || '',
    ServiceType: params.get('service') || 'Insurance',
    VendorID: '',
    SalespersonID: '',
    SaleDate: today(),
    AmountReceived: '',
    BankID: '',
    Reference: '',
    Notes: '',
  }));
  const load = useCallback(async () => {
    try {
      const [o, r] = await Promise.all([
        axios.get('/api/booking-services/options'),
        axios.get('/api/booking-services/sales', {
          params: {
            bookingId: !billing ? params.get('bookingId') || undefined : undefined,
            vendorId: billing ? vendor || undefined : undefined,
          },
        }),
      ]);
      setOptions(o.data);
      setRows(r.data.rows);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }, [billing, params, vendor]);
  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);
  const canInsert = access.allows('insert');
  useEffect(() => {
    if (!billing && params.get('bookingId') && canInsert)
      axios
        .get('/api/booking-services/booking-options', { params: { id: params.get('bookingId') } })
        .then((r) => setBookingOptions(r.data))
        .catch((e) => setError(e.response?.data?.error || e.message));
  }, [billing, params, canInsert]); // permissions are enforced by the endpoint
  const change = (key, value) =>
    setForm((f) => ({ ...f, [key]: value, ...(key === 'ServiceType' ? { VendorID: '' } : {}) }));
  async function downloadProof(serviceId, kind) {
    try {
      const response = await axios.get(
        `/api/booking-services/sales/${serviceId}/documents/${kind}`,
        { responseType: 'blob' },
      );
      const url = URL.createObjectURL(response.data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }
  async function find(e) {
    e.preventDefault();
    try {
      setBookingOptions(
        (await axios.get('/api/booking-services/booking-options', { params: { search } })).data,
      );
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }
  async function save(e) {
    e.preventDefault();
    if (!proof) {
      setError('Upload payment proof.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const body = new FormData();
      for (const [k, v] of Object.entries(form)) body.append(k, v);
      body.append('proof', proof);
      await axios.post('/api/booking-services/sales', body);
      setMessage('Service recorded. Accounts must finalize the Draft BRV.');
      setProof(null);
      setForm((f) => ({ ...f, RequestID: uuid(), AmountReceived: '', Reference: '', Notes: '' }));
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
        <h2>{billing ? 'Service Vendor Bills & Settlement' : 'Booking Services'}</h2>
        <p>
          {billing
            ? 'Record the vendor bill, then create Draft BPV and settlement JV. Accounts finalizes BRV, BPV, then JV. Only positive surplus is split 50/50.'
            : 'Sell Insurance, Tracker or Registration at any booking stage. Select a vendor, employee and receiving bank, and attach payment proof.'}
        </p>
      </header>
      {error && (
        <p role="alert" className="erp-alert danger">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {!billing && access.allows('insert') && (
        <>
          <form className="card service-card service-search-bar" onSubmit={find}>
            <label className="service-field">
              Find booking
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Booking / DMS number / customer name"
              />
            </label>
            <button className="erp-btn">Find booking</button>
          </form>
          <form className="card service-card" onSubmit={save}>
            <h3 className="service-section-title">Service & receipt details</h3>
            <fieldset disabled={busy || scanBusy} className="service-fieldset">
              <div className="service-grid">
                <label className="service-field service-span-2">
                  Booking
                  <SearchableSelect
                    value={form.BookingID}
                    onChange={(v) => change('BookingID', v)}
                    options={bookingOptions.map((r) => ({
                      id: r.BookingID,
                      label: r.BookingNo + ' / ' + r.CustomerName,
                      sub: r.DMSBookingNumber || '',
                    }))}
                  />
                </label>
                <label className="service-field">
                  Service
                  <select
                    value={form.ServiceType}
                    onChange={(e) => change('ServiceType', e.target.value)}
                  >
                    {['Insurance', 'Tracker', 'Registration'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label className="service-field">
                  Vendor
                  <select
                    required
                    value={form.VendorID}
                    onChange={(e) => change('VendorID', e.target.value)}
                  >
                    <option value="">Select vendor</option>
                    {options.vendors
                      .filter(
                        (v) =>
                          v.IsActive &&
                          (v.ServiceType === 'All' || v.ServiceType === form.ServiceType),
                      )
                      .map((v) => (
                        <option key={v.VendorID} value={v.VendorID}>
                          {v.VendorName}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="service-field">
                  Employee / salesperson
                  <SearchableSelect
                    placeholder="Select an employee"
                    title="Choose employee"
                    value={form.SalespersonID}
                    onChange={(v) => change('SalespersonID', v)}
                    options={options.employees.map((r) => ({
                      id: r.EmployeeID,
                      label: r.EmployeeName,
                    }))}
                  />
                </label>
                <label className="service-field">
                  Receipt date
                  <input
                    required
                    type="date"
                    value={form.SaleDate}
                    onChange={(e) => change('SaleDate', e.target.value)}
                  />
                </label>
                <label className="service-field">
                  Customer payment received (PKR)
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={form.AmountReceived}
                    onChange={(e) => change('AmountReceived', e.target.value)}
                  />
                </label>
                <label className="service-field">
                  Receiving bank
                  <select
                    required
                    value={form.BankID}
                    onChange={(e) => change('BankID', e.target.value)}
                  >
                    <option value="">Select bank</option>
                    {options.banks.map((r) => (
                      <option key={r.GLCAID} value={r.GLCAID}>
                        {r.GLCode} - {r.GLTitle}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="service-field">
                  Payment reference
                  <input
                    required
                    maxLength={150}
                    value={form.Reference}
                    onChange={(e) => change('Reference', e.target.value)}
                  />
                </label>
                <label className="service-field service-span-all">
                  Notes
                  <input
                    maxLength={1000}
                    value={form.Notes}
                    onChange={(e) => change('Notes', e.target.value)}
                  />
                </label>
              </div>
            </fieldset>
            <ProofInput file={proof} setFile={setProof} busy={busy} onBusyChange={setScanBusy} />
            <div className="service-actions">
              <button
                className="erp-btn erp-btn-primary"
                disabled={
                  busy ||
                  scanBusy ||
                  !proof ||
                  !form.BookingID ||
                  !form.SalespersonID ||
                  !form.VendorID
                }
              >
                Save service & create Draft BRV
              </button>
            </div>
          </form>
        </>
      )}
      {billing && (
        <div className="card service-card service-search-bar">
          <label className="service-field">
            Vendor
            <select value={vendor} onChange={(e) => setVendor(e.target.value)}>
              <option value="">All vendors / unassigned</option>
              {options.vendors.map((v) => (
                <option key={v.VendorID} value={v.VendorID}>
                  {v.VendorName}
                </option>
              ))}
            </select>
          </label>
          <button className="erp-btn" onClick={load}>
            Refresh
          </button>
        </div>
      )}
      <div className="card service-card">
        <h3 className="service-section-title">
          {billing ? 'Vendor bills' : 'Service sales'}{' '}
          <span className="service-count">{rows.length}</span>
        </h3>
        <div className="service-table-scroll">
          <table className="erp-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                {[
                  'Booking / customer',
                  'Service / salesperson',
                  'Receipt / BRV',
                  'Vendor / bill',
                  'Vendor payment',
                  'Settlement JV',
                  'Employee share',
                  'Action',
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.ServiceID}>
                  <td>
                    <Link to={'/sales/bookings/' + r.BookingID}>{r.BookingNo}</Link>
                    <div>{r.CustomerName}</div>
                    <small>DMS: {r.DMSBookingNumber || '-'}</small>
                  </td>
                  <td>
                    {r.ServiceType}
                    <div>{r.EmployeeName}</div>
                    <small>{String(r.SaleDate).slice(0, 10)}</small>
                  </td>
                  <td>
                    {fmt(r.AmountReceived)}
                    <div>
                      <VoucherLink
                        id={r.ReceiptVoucherID}
                        no={r.ReceiptVoucherNo}
                        status={r.ReceiptStatus}
                      />
                    </div>
                    <button
                      className="erp-btn"
                      onClick={async () => {
                        try {
                          const d = await axios.get(
                            '/api/booking-services/sales/' + r.ServiceID + '/documents/payment',
                            { responseType: 'blob' },
                          );
                          const u = URL.createObjectURL(d.data);
                          window.open(u, '_blank', 'noopener');
                          setTimeout(() => URL.revokeObjectURL(u), 60000);
                        } catch (e) {
                          setError(e.response?.data?.error || e.message);
                        }
                      }}
                    >
                      Payment proof
                    </button>
                  </td>
                  <td>
                    {r.VendorName || 'Unassigned'}
                    <div>{r.BillNo || '-'}</div>
                    {r.BillAmount != null ? fmt(r.BillAmount) : 'Bill not entered'}
                    {r.BillProofName && (
                      <button
                        className="erp-btn"
                        onClick={() => downloadProof(r.ServiceID, 'bill')}
                      >
                        Vendor bill document
                      </button>
                    )}
                  </td>
                  <td>
                    <VoucherLink
                      id={r.PaymentVoucherID}
                      no={r.PaymentVoucherNo}
                      status={r.PaymentStatus}
                    />
                  </td>
                  <td>
                    <VoucherLink
                      id={r.AllocationVoucherID}
                      no={r.AllocationVoucherNo}
                      status={r.AllocationStatus}
                    />
                  </td>
                  <td>
                    {fmt(r.EmployeeShare)}
                    <small style={{ display: 'block' }}>
                      {Number(r.EarnedIncentive) > 0 ? 'Earned' : 'Pending / no surplus'}
                    </small>
                  </td>
                  <td>
                    {billing && access.allows('edit') && !r.PaymentVoucherID && (
                      <button className="erp-btn" onClick={() => setSelected(r)}>
                        Bill / settle
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p>No service sales found.</p>}
        </div>
      </div>
      {selected && (
        <ServiceBill
          key={selected.ServiceID}
          row={selected}
          options={options}
          close={() => setSelected(null)}
          saved={async () => {
            setSelected(null);
            await load();
            setMessage('Saved. Review the Draft vouchers in Accounts.');
          }}
        />
      )}
    </div>
  );
}
function ServiceBill({ row, options, close, saved }) {
  const [form, setForm] = useState({
      VendorID: row.VendorID || '',
      BillNo: row.BillNo || '',
      BillDate: row.BillDate ? String(row.BillDate).slice(0, 10) : today(),
      BillAmount: row.BillAmount || '',
      BankID: '',
      SettlementDate: today(),
    }),
    [proof, setProof] = useState(null),
    [busy, setBusy] = useState(false),
    [scan, setScan] = useState(false),
    [error, setError] = useState('');
  const change = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e, settle = false) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      for (const [k, v] of Object.entries(form)) body.append(k, v);
      if (proof) body.append('proof', proof);
      await axios.put('/api/booking-services/sales/' + row.ServiceID + '/bill', body);
      if (settle)
        await axios.post('/api/booking-services/sales/' + row.ServiceID + '/settle', {
          BankID: form.BankID,
          SettlementDate: form.SettlementDate,
        });
      await saved();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  const surplus = Math.max(0, Number(row.AmountReceived) - Number(form.BillAmount));
  return (
    <div className="service-modal-backdrop">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Vendor bill and settlement"
        className="card booking-service-dialog"
      >
        <h3>
          {row.BookingNo} - {row.ServiceType}
        </h3>
        {error && (
          <p role="alert" className="erp-alert danger">
            {error}
          </p>
        )}
        <form onSubmit={(e) => submit(e, e.nativeEvent.submitter?.value === 'settle')}>
          <fieldset disabled={busy || scan} className="service-grid service-bill-grid">
            <label className="service-field">
              Vendor
              <select
                required
                value={form.VendorID}
                onChange={(e) => change('VendorID', e.target.value)}
              >
                <option value="">Select vendor</option>
                {options.vendors
                  .filter(
                    (v) =>
                      v.IsActive && (v.ServiceType === 'All' || v.ServiceType === row.ServiceType),
                  )
                  .map((v) => (
                    <option key={v.VendorID} value={v.VendorID}>
                      {v.VendorName}
                    </option>
                  ))}
              </select>
            </label>
            <label className="service-field">
              Vendor bill number
              <input
                required
                maxLength={100}
                value={form.BillNo}
                onChange={(e) => change('BillNo', e.target.value)}
              />
            </label>
            <label className="service-field">
              Bill date
              <input
                required
                type="date"
                value={form.BillDate}
                onChange={(e) => change('BillDate', e.target.value)}
              />
            </label>
            <label className="service-field">
              Bill amount (PKR)
              <input
                required
                type="number"
                min="0.01"
                max={row.AmountReceived}
                step="0.01"
                value={form.BillAmount}
                onChange={(e) => change('BillAmount', e.target.value)}
              />
            </label>
            <p className="service-summary">
              Customer receipt: {fmt(row.AmountReceived)}. Surplus: {fmt(surplus)}. Employee 50%:{' '}
              {fmt(Math.floor((surplus * 100) / 2) / 100)}. Remaining 50% goes to the configured
              dealership account.
            </p>
            <label className="service-field">
              Payment bank
              <select value={form.BankID} onChange={(e) => change('BankID', e.target.value)}>
                <option value="">Select for settlement</option>
                {options.banks.map((b) => (
                  <option key={b.GLCAID} value={b.GLCAID}>
                    {b.GLCode} - {b.GLTitle}
                  </option>
                ))}
              </select>
            </label>
            <label className="service-field">
              Settlement date
              <input
                type="date"
                value={form.SettlementDate}
                onChange={(e) => change('SettlementDate', e.target.value)}
              />
            </label>
          </fieldset>
          <ProofInput
            label="Vendor bill document (optional)"
            file={proof}
            setFile={setProof}
            busy={busy}
            onBusyChange={setScan}
          />
          <div className="service-actions">
            <button className="erp-btn" type="button" disabled={busy || scan} onClick={close}>
              Close
            </button>
            <button className="erp-btn" disabled={busy || scan}>
              Save bill only
            </button>
            <button
              className="erp-btn erp-btn-primary"
              type="submit"
              disabled={busy || scan || !form.BankID || row.ReceiptStatus !== 'Posted'}
              value="settle"
            >
              Save bill & create Draft BPV + JV
            </button>
          </div>
          {row.ReceiptStatus !== 'Posted' && (
            <p>Finalize the customer BRV before creating settlement vouchers.</p>
          )}
        </form>
      </div>
    </div>
  );
}
