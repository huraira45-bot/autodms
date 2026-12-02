import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Truck } from 'lucide-react';
import ReportShell, { TH, TD, fmtInt } from './ReportShell';
import './VehicleDeliveryReport.css';
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const scopeLabel = {
  regular: 'Actual deliveries - regular bookings',
  historical: 'Historical delivery records',
  all: 'All delivery records',
};
const csv = (value) => (/^[=+\-@\t\r]/.test(String(value || '')) ? "'" + value : (value ?? ''));
function Controls({ params, updateParam }) {
  const [search, setSearch] = useState(params.search || '');
  return (
    <>
      <Link className="erp-btn" to="/module/sales-reports">
        All sale reports
      </Link>
      <label>
        View{' '}
        <select
          aria-label="Delivery period"
          value={params.mode}
          onChange={(e) => updateParam('mode', e.target.value)}
        >
          <option value="day">Particular day</option>
          <option value="month">Particular month</option>
        </select>
      </label>
      {params.mode === 'day' ? (
        <label>
          Delivery date{' '}
          <input
            aria-label="Delivery date"
            type="date"
            value={params.day}
            onChange={(e) => updateParam('day', e.target.value)}
          />
        </label>
      ) : (
        <label>
          Delivery month{' '}
          <input
            aria-label="Delivery month"
            type="month"
            value={params.month}
            onChange={(e) => updateParam('month', e.target.value)}
          />
        </label>
      )}
      <label>
        Records{' '}
        <select
          aria-label="Delivery records"
          value={params.history}
          onChange={(e) => updateParam('history', e.target.value)}
        >
          {Object.entries(scopeLabel).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateParam('search', search.trim() || undefined);
        }}
        style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
      >
        <input
          aria-label="Search delivered bookings"
          type="search"
          placeholder="Customer / CNIC / booking / DMS / chassis"
          maxLength={150}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 260 }}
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
export default function VehicleDeliveryReport() {
  const date = today();
  return (
    <ReportShell
      title="Vehicle Deliveries - Daily & Monthly"
      icon={Truck}
      endpoint="sales/vehicle-deliveries"
      subtitle="Cars delivered by recorded delivery / gate-pass date. Allocation alone is not a delivery."
      defaultParams={{ mode: 'month', month: date.slice(0, 7), day: date, history: 'regular' }}
      controls={(props) => <Controls {...props} />}
      printFilterSummary={(p) =>
        [
          p.mode === 'day' ? `Delivery date: ${p.day}` : `Delivery month: ${p.month}`,
          scopeLabel[p.history],
          p.search && `Search: ${p.search}`,
        ]
          .filter(Boolean)
          .join(' | ')
      }
      excelExport={(data) => ({
        filename: `vehicle-deliveries-${data.from}-${data.through}.csv`,
        headers: [
          'Delivery date',
          'Delivery time',
          'Booking',
          'DMS booking number',
          'Customer',
          'CNIC',
          'Model',
          'Variant',
          'Chassis',
          'Engine',
          'Colour',
          'Gate pass',
          'Salesperson',
          'Booking status',
          'Record type',
        ],
        rows: data.rows.map((r) =>
          [
            r.DeliveryDate,
            r.DeliveryTime,
            r.BookingNo,
            r.DMSBookingNumber,
            r.CustomerName,
            r.CNIC,
            r.ModelName,
            r.VariantName,
            r.ChasisNo,
            r.EngineNo,
            r.Color,
            r.GatePassNo,
            r.SalespersonName,
            r.Status,
            r.IsHistorical || r.IsExtremeHistorical ? 'Historical' : 'Regular',
          ].map(csv),
        ),
      })}
    >
      {(data, { updateParam }) => (
        <div className="vehicle-delivery-report">
          <div className="card delivery-counts">
            <div>
              <span>Cars delivered</span>
              <strong>{fmtInt(data.total)}</strong>
            </div>
            <div>
              <span>Period</span>
              <strong>
                {data.from}
                {data.from !== data.through ? ` to ${data.through}` : ''}
              </strong>
            </div>
            <div>
              <span>Regular bookings</span>
              <strong>{fmtInt(data.regular)}</strong>
            </div>
            <div>
              <span>Historical records</span>
              <strong>{fmtInt(data.historical)}</strong>
            </div>
          </div>
          <p className="hint">
            Each booking is counted once, even if its gate pass was printed more than once.
            Cancelled bookings with retained delivery history are included. Reopened deliveries are
            excluded until delivered again.
          </p>
          <div className="delivery-breakdowns">
            <div className="card">
              <h3>Daily deliveries</h3>
              <table>
                <thead>
                  <tr>
                    <TH>Date</TH>
                    <TH align="right">Cars delivered</TH>
                  </tr>
                </thead>
                <tbody>
                  {data.daily.map((d) => (
                    <tr key={d.date}>
                      <TD>
                        <button
                          className="delivery-day"
                          onClick={() => {
                            updateParam('day', d.date);
                            updateParam('mode', 'day');
                          }}
                        >
                          {d.date}
                        </button>
                      </TD>
                      <TD align="right">{fmtInt(d.delivered)}</TD>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <TH>Total</TH>
                    <TH align="right">{fmtInt(data.total)}</TH>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="card">
              <h3>By model / variant</h3>
              <table>
                <thead>
                  <tr>
                    <TH>Model / variant</TH>
                    <TH align="right">Delivered</TH>
                  </tr>
                </thead>
                <tbody>
                  {data.variants.map((v, i) => (
                    <tr key={i}>
                      <TD>
                        {v.ModelName}
                        <br />
                        {v.VariantName}
                      </TD>
                      <TD align="right">{fmtInt(v.Delivered)}</TD>
                    </tr>
                  ))}
                  {!data.variants.length && (
                    <tr>
                      <TD>No deliveries in this period.</TD>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card delivery-details">
            <h3>Delivered vehicles</h3>
            <table>
              <colgroup>
                {[9, 12, 18, 17, 17, 11, 16].map((w, i) => (
                  <col key={i} style={{ width: `${w}%` }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {[
                    'Delivered',
                    'Booking / DMS',
                    'Customer',
                    'Model / variant',
                    'Chassis / engine',
                    'Gate pass',
                    'Salesperson / record',
                  ].map((h) => (
                    <TH key={h}>{h}</TH>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.BookingID}>
                    <TD>{r.DeliveryDate}</TD>
                    <TD>
                      <Link to={`/sales/bookings/${r.BookingID}`}>{r.BookingNo}</Link>
                      <br />
                      {r.DMSBookingNumber || 'DMS not recorded'}
                    </TD>
                    <TD>
                      {r.CustomerName}
                      <br />
                      <small>{r.CNIC}</small>
                    </TD>
                    <TD>
                      {r.ModelName}
                      <br />
                      {r.VariantName}
                      <br />
                      <small>{r.Color}</small>
                    </TD>
                    <TD>
                      {r.ChasisNo || 'Chassis not recorded'}
                      <br />
                      <small>{r.EngineNo}</small>
                    </TD>
                    <TD>{r.GatePassNo || 'Not recorded'}</TD>
                    <TD>
                      {r.SalespersonName}
                      <br />
                      <small>
                        {r.IsHistorical || r.IsExtremeHistorical ? 'Historical' : 'Regular'} |{' '}
                        {r.Status}
                      </small>
                    </TD>
                  </tr>
                ))}
                {!data.rows.length && (
                  <tr>
                    <td colSpan={7} style={{ padding: 24 }}>
                      No delivered cars match this period and these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ReportShell>
  );
}
