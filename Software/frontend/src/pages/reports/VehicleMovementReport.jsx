import { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Truck } from 'lucide-react';
import ReportShell, { TH, TD, fmtInt } from './ReportShell';
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const safe = (value) => (/^[=+\-@\t\r]/.test(String(value || '')) ? "'" + value : (value ?? ''));
function Controls({ params, updateParam }) {
  const [search, setSearch] = useState(params.search || '');
  return (
    <>
      <Link className="erp-btn" to="/module/sales-reports">
        All sale reports
      </Link>
      <label>
        From{' '}
        <input
          type="date"
          value={params.from}
          onChange={(e) => updateParam('from', e.target.value)}
        />
      </label>
      <label>
        To{' '}
        <input type="date" value={params.to} onChange={(e) => updateParam('to', e.target.value)} />
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateParam('search', search.trim() || undefined);
        }}
        style={{ display: 'flex', gap: 6 }}
      >
        <input
          aria-label="Search GR GI report"
          placeholder="Booking / DMS / customer / chassis"
          value={search}
          maxLength={150}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button className="erp-btn" type="submit">
          Search
        </button>
        {(search || params.search) && (
          <button
            className="erp-btn"
            type="button"
            onClick={() => {
              setSearch('');
              updateParam('search', undefined);
            }}
          >
            Clear
          </button>
        )}
      </form>
    </>
  );
}
export default function VehicleMovementReport({ kind }) {
  const date = today(),
    isDelivery = kind === 'gi',
    [error, setError] = useState('');
  async function freight(row) {
    try {
      setError('');
      const { data } = await axios.get(
        `/api/sales/vehicles/${row.VehicleID}/freight-slips/${row.FreightSlipID}/download`,
        { responseType: 'blob' },
      );
      const url = URL.createObjectURL(data),
        a = document.createElement('a');
      a.href = url;
      a.download = row.FreightSlipFileName || 'freight-slip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  }
  return (
    <>
      {error && (
        <div role="alert" className="erp-alert danger no-print">
          {error}
        </div>
      )}
      <ReportShell
        title={isDelivery ? 'GI Report' : 'GR Report'}
        icon={Truck}
        endpoint={`sales/${kind}-report`}
        defaultParams={{ from: date.slice(0, 8) + '01', to: date }}
        subtitle={
          isDelivery
            ? 'Vehicles with an issued gate pass, by gate-pass issue date. All booking types included.'
            : 'Vehicles currently At Dealership, by actual arrival date. Booked and open-allocation stock included.'
        }
        controls={(props) => <Controls {...props} />}
        printFilterSummary={(p) =>
          `${p.from} to ${p.to}${p.search ? ' | Search: ' + p.search : ''}`
        }
        excelExport={(data) => ({
          filename: `${kind}-report-${data.from}-${data.to}.csv`,
          headers: [
            isDelivery ? 'Gate-pass date/time' : 'At Dealership date/time',
            'Chassis',
            'Engine',
            'Model',
            'Variant',
            'Colour',
            'Booking',
            'DMS number',
            'Customer',
            'Salesperson',
            isDelivery ? 'Gate pass' : 'Stock type',
            isDelivery ? 'Acceptance certificate' : 'Freight slip',
          ],
          rows: data.rows.map((r) =>
            [
              r.EventAt,
              r.ChasisNo,
              r.EngineNo,
              r.ModelName,
              r.VariantName,
              r.Color,
              r.BookingNo,
              r.DMSBookingNumber,
              r.CustomerName,
              r.SalespersonName,
              isDelivery ? r.GatePassNo : r.AllocationType,
              isDelivery ? r.AcceptanceFileName || 'Missing' : r.FreightSlipFileName || 'Missing',
            ].map(safe),
          ),
        })}
      >
        {(data) => (
          <>
            <div className="card" style={{ padding: 14 }}>
              <strong>{fmtInt(data.total)}</strong>{' '}
              {isDelivery ? 'vehicles with gate passes issued' : 'vehicles At Dealership'} |{' '}
              {fmtInt(data.missingDocuments)}{' '}
              {isDelivery ? 'acceptance certificates' : 'freight slips'} missing on existing records
            </div>
            <div className="card gr-gi-report" style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  fontSize: 12,
                }}
              >
                <colgroup>
                  {[12, 20, 18, 17, 18, 15].map((w, i) => (
                    <col key={i} style={{ width: w + '%' }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {[
                      isDelivery ? 'Gate-pass issued' : 'At Dealership arrival',
                      'Chassis / engine',
                      'Model / variant',
                      'Booking / DMS',
                      'Customer / salesperson',
                      isDelivery ? 'Gate pass / certificate' : 'Stock / freight slip',
                    ].map((h) => (
                      <TH key={h}>{h}</TH>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr
                      key={isDelivery ? r.BookingID : r.VehicleID}
                      style={{ borderBottom: '1px solid #e2e8f0', breakInside: 'avoid' }}
                    >
                      <TD>
                        {String(r.EventAt || '').replace('T', ' ')}
                        {!isDelivery && r.ReceivedByName && (
                          <div>
                            <small>{r.ReceivedByName}</small>
                          </div>
                        )}
                      </TD>
                      <TD>
                        {r.ChasisNo}
                        <br />
                        <small>{r.EngineNo}</small>
                      </TD>
                      <TD>
                        {r.ModelName}
                        <br />
                        {r.VariantName}
                        <br />
                        <small>{r.Color}</small>
                      </TD>
                      <TD>
                        {r.BookingID ? (
                          <Link to={`/sales/bookings/${r.BookingID}`}>{r.BookingNo}</Link>
                        ) : (
                          'Open allocation'
                        )}
                        <br />
                        {r.DMSBookingNumber}
                      </TD>
                      <TD>
                        {r.CustomerName}
                        <br />
                        <small>{r.SalespersonName}</small>
                      </TD>
                      <TD>
                        {isDelivery ? (
                          <>
                            <strong>{r.GatePassNo}</strong>
                            <br />
                            {r.AcceptanceFilePath ? (
                              <a href={`/${r.AcceptanceFilePath}`} target="_blank" rel="noreferrer">
                                Acceptance certificate
                              </a>
                            ) : (
                              <span style={{ color: '#b91c1c' }}>Certificate not uploaded</span>
                            )}
                          </>
                        ) : (
                          <>
                            {r.AllocationType === 'OpenAllocation' ? 'Open allocation' : 'Booked'}
                            <br />
                            {r.FreightSlipID ? (
                              <>
                                <button
                                  className="erp-btn"
                                  type="button"
                                  onClick={() => freight(r)}
                                >
                                  Freight slip
                                </button>
                                <div>
                                  <small>{r.FreightSlipFileName}</small>
                                </div>
                              </>
                            ) : (
                              <span style={{ color: '#b91c1c' }}>Freight slip not uploaded</span>
                            )}
                          </>
                        )}
                      </TD>
                    </tr>
                  ))}
                  {!data.rows.length && (
                    <tr>
                      <td colSpan={6} style={{ padding: 24 }}>
                        No vehicles match this date range and search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <style>{`.gr-gi-report th,.gr-gi-report td{overflow-wrap:anywhere}@media print{.gr-gi-report{overflow:visible!important;break-inside:auto!important}.gr-gi-report th,.gr-gi-report td{padding:4px!important}.gr-gi-report tr{break-inside:avoid}.gr-gi-report thead{display:table-header-group}}`}</style>
          </>
        )}
      </ReportShell>
    </>
  );
}
