import '../sales/BookingServices.css';
import { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import ReportShell, { TH, TD, fmt } from './ReportShell';
const safe = (v) => (/^[=+\-@\t\r]/.test(String(v || '')) ? "'" + v : (v ?? ''));
const titles = {
  vendor: 'Booking Services - Vendor Report',
  salesperson: 'Booking Services - Salesperson Report',
  incentives: 'Booking Services - Incentive Sheet',
};
function Controls({ params, updateParam }) {
  const [options, setOptions] = useState({ vendors: [], employees: [] }),
    [search, setSearch] = useState(params.search || '');
  useEffect(() => {
    axios
      .get('/api/booking-services/report-options')
      .then((r) => setOptions(r.data))
      .catch(() => {});
  }, []);
  return (
    <div className="booking-service-filters">
      <label className="service-field">
        Receipt from
        <input
          type="date"
          value={params.from}
          onChange={(e) => updateParam('from', e.target.value)}
        />
      </label>
      <label className="service-field">
        To
        <input type="date" value={params.to} onChange={(e) => updateParam('to', e.target.value)} />
      </label>
      <label className="service-field">
        Service
        <select
          value={params.serviceType || ''}
          onChange={(e) => updateParam('serviceType', e.target.value || undefined)}
        >
          <option value="">All services</option>
          {['Insurance', 'Tracker', 'Registration'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label className="service-field">
        Vendor
        <select
          value={params.vendorId || ''}
          onChange={(e) => updateParam('vendorId', e.target.value || undefined)}
        >
          <option value="">All vendors</option>
          {options.vendors.map((v) => (
            <option key={v.VendorID} value={v.VendorID}>
              {v.VendorName}
            </option>
          ))}
        </select>
      </label>
      <label className="service-field">
        Salesperson
        <select
          value={params.employeeId || ''}
          onChange={(e) => updateParam('employeeId', e.target.value || undefined)}
        >
          <option value="">All salespeople</option>
          {options.employees.map((v) => (
            <option key={v.EmployeeID} value={v.EmployeeID}>
              {v.EmployeeName}
            </option>
          ))}
        </select>
      </label>
      <form
        className="service-report-search"
        onSubmit={(e) => {
          e.preventDefault();
          updateParam('search', search.trim() || undefined);
        }}
      >
        <label className="service-field">
          Search
          <input
            maxLength={150}
            placeholder="Booking / DMS / customer / vendor / salesperson"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button className="erp-btn">Search</button>
      </form>
    </div>
  );
}
export default function BookingServiceReport({ kind = 'vendor' }) {
  const endpoint = { vendor: 'vendors', salesperson: 'salespeople', incentives: 'incentives' }[
    kind
  ];
  return (
    <ReportShell
      title={titles[kind]}
      subtitle="Date filter uses customer receipt date. Incentive is earned only after BRV, vendor BPV and settlement JV are all posted."
      endpoint={'/api/booking-services/reports/' + endpoint}
      defaultParams={{ from: '', to: '' }}
      controls={(p) => <Controls {...p} />}
      superWide
      excelExport={(data) => ({
        filename: 'booking-services-' + kind + '.csv',
        headers: [
          'Booking',
          'DMS number',
          'Customer',
          'Service',
          'Salesperson',
          'Vendor',
          'Receipt date',
          'Receipt amount',
          'BRV',
          'BRV status',
          'Bill',
          'Bill amount',
          'Vendor outstanding',
          'BPV',
          'BPV status',
          'Settlement JV',
          'JV status',
          'Employee share',
          'Earned incentive',
          'Dealership share',
          'Notes',
        ],
        rows: data.rows.map((r) =>
          [
            r.BookingNo,
            r.DMSBookingNumber,
            r.CustomerName,
            r.ServiceType,
            r.EmployeeName,
            r.VendorName,
            String(r.SaleDate).slice(0, 10),
            r.AmountReceived,
            r.ReceiptVoucherNo,
            r.ReceiptStatus,
            r.BillNo,
            r.BillAmount,
            r.VendorOutstanding,
            r.PaymentVoucherNo,
            r.PaymentStatus,
            r.AllocationVoucherNo,
            r.AllocationStatus,
            r.EmployeeShare,
            r.EarnedIncentive,
            r.EarnedCompanyShare,
            r.Notes,
          ].map(safe),
        ),
      })}
    >
      {(data) => (
        <>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 12 }}>
            <span>
              Recorded receipts: <b>{fmt(data.totals.AmountReceived)}</b>
            </span>
            <span>
              Posted receipts: <b>{fmt(data.totals.PostedReceipt)}</b>
            </span>
            <span>
              Vendor outstanding: <b>{fmt(data.totals.VendorOutstanding)}</b>
            </span>
            <span>
              Earned employee incentive: <b>{fmt(data.totals.EarnedIncentive)}</b>
            </span>
            <span>
              Earned dealership share: <b>{fmt(data.totals.EarnedCompanyShare)}</b>
            </span>
          </div>
          {kind !== 'incentives' && (
            <table className="erp-table" style={{ width: '100%', marginBottom: 18 }}>
              <thead>
                <tr>
                  {[
                    kind === 'vendor' ? 'Vendor' : 'Salesperson',
                    'Sales',
                    'Receipts recorded',
                    'Receipts posted',
                    'Vendor bills',
                    'Vendor outstanding',
                    'Employee incentive',
                    'Dealership share',
                  ].map((x) => (
                    <TH key={x}>{x}</TH>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(kind === 'vendor' ? data.vendorSummary : data.salespersonSummary).map((r) => (
                  <tr key={r.ID}>
                    <TD>{r.Name}</TD>
                    <TD>{r.Count}</TD>
                    {[
                      'AmountReceived',
                      'PostedReceipt',
                      'BillAmount',
                      'VendorOutstanding',
                      'EarnedIncentive',
                      'EarnedCompanyShare',
                    ].map((k) => (
                      <TD key={k}>{fmt(r[k])}</TD>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <table className="erp-table" style={{ width: '100%', tableLayout: 'fixed' }}>
            <thead>
              <tr>
                {[
                  'Booking / DMS / customer',
                  'Service / receipt date',
                  'Salesperson / vendor',
                  'Receipt / BRV',
                  'Vendor bill / amount',
                  'Vendor BPV',
                  'Settlement JV',
                  'Surplus split',
                  'Earned incentive',
                ].map((x) => (
                  <TH key={x}>{x}</TH>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.ServiceID}>
                  <TD>
                    <Link to={'/sales/bookings/' + r.BookingID}>{r.BookingNo}</Link>
                    <div>{r.DMSBookingNumber || '-'}</div>
                    {r.CustomerName}
                  </TD>
                  <TD>
                    {r.ServiceType}
                    <div>{String(r.SaleDate).slice(0, 10)}</div>
                  </TD>
                  <TD>
                    {r.EmployeeName}
                    <div>{r.VendorName || 'Unassigned'}</div>
                  </TD>
                  <TD>
                    {fmt(r.AmountReceived)}
                    <div>{r.ReceiptVoucherNo}</div>
                    {r.ReceiptStatus}
                  </TD>
                  <TD>
                    {r.BillNo || '-'}
                    <div>{fmt(r.BillAmount)}</div>
                  </TD>
                  <TD>
                    {r.PaymentVoucherNo || '-'}
                    <div>{r.PaymentStatus || 'Not created'}</div>
                  </TD>
                  <TD>
                    {r.AllocationVoucherNo || '-'}
                    <div>{r.AllocationStatus || 'Not created'}</div>
                  </TD>
                  <TD>
                    Employee: {fmt(r.EmployeeShare)}
                    <div>Dealership: {fmt(r.CompanyShare)}</div>
                  </TD>
                  <TD>{fmt(r.EarnedIncentive)}</TD>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.rows.length && <p>No service sales match these filters.</p>}
        </>
      )}
    </ReportShell>
  );
}
