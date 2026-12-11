import { Link } from 'react-router-dom';
import { Gauge } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import ReportShell from './ReportShell';
import './GrOdometerReport.css';

const style = { padding: '7px 9px', border: '1px solid #cbd5e1', borderRadius: 6 };
const monthNow = () => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  return (
    parts.find((p) => p.type === 'year').value + '-' + parts.find((p) => p.type === 'month').value
  );
};
const safe = (value) =>
  typeof value === 'string' && /^\s*[=+\-@\t\r]/.test(value) ? "'" + value : value;
const serviceText = (row) =>
  [
    ...row.Labour.map((l) => l.Description),
    ...row.Sublet.map((l) => 'Sublet: ' + l.Description),
  ].join('; ');
const partsText = (row) =>
  row.Parts.map((p) => `${p.ItemNumber || ''} ${p.ItemName || 'Part'} x ${p.IssueQuantity}`).join(
    '; ',
  );

export default function GrOdometerReport() {
  const { hasPermission } = useAuth();
  const canOpen = hasPermission('workshop_jobs:view');
  return (
    <div className="gr-odometer-report">
      <ReportShell
        title="GR Monthly Odometer Report"
        subtitle="General Repair visits at 12,500-17,500 km and 22,500-27,500 km. Month is based on job-card date; finalized cards are shown by default."
        icon={Gauge}
        endpoint="service/gr-odometer"
        defaultParams={{ month: monthNow(), band: 'all', finalized: 'finalized', search: '' }}
        printFilterSummary={(p) =>
          `Job-card month: ${p.month} | Odometer: ${p.band === 'all' ? 'Both ranges' : p.band + ' km'} | ${p.finalized === 'finalized' ? 'Finalized only' : 'All job cards, including drafts'}${p.search ? ' | Search: ' + p.search : ''}`
        }
        excelExport={(data) => ({
          filename: `gr-odometer-${data.month}.csv`,
          headers: [
            'Job-card month',
            'Odometer group',
            'Job card',
            'DMS job card',
            'Job date',
            'Finalization',
            'Customer',
            'Phone',
            'Registration',
            'Model',
            'Chassis',
            'Engine',
            'Odometer (km)',
            'Work done',
            'Parts issued',
            'Job-card notes',
            'Advisor',
          ],
          rows: (data.rows || []).map((r) =>
            [
              data.month,
              r.BandLabel,
              r.JobCardNo,
              r.DMSJobCardNo,
              r.JobCardDate,
              r.IsFinalized ? 'Finalized' : 'Draft',
              r.CustomerName,
              r.PhoneNo,
              r.VehicleRegNo,
              r.VehicleModel,
              r.ChasisNo,
              r.EngineNo,
              r.Odometer,
              serviceText(r),
              partsText(r),
              r.JobRemarks,
              r.ServiceAdvisor,
            ].map(safe),
          ),
        })}
        controls={({ params, updateParam }) => (
          <>
            <label>
              Job-card month{' '}
              <input
                aria-label="Job-card month"
                type="month"
                value={params.month}
                onChange={(e) => {
                  if (e.target.value) updateParam('month', e.target.value);
                }}
                style={style}
              />
            </label>
            <label>
              Odometer{' '}
              <select
                aria-label="Odometer range"
                value={params.band}
                onChange={(e) => updateParam('band', e.target.value)}
                style={style}
              >
                <option value="all">Both ranges</option>
                <option value="12500-17500">12,500-17,500 km</option>
                <option value="22500-27500">22,500-27,500 km</option>
              </select>
            </label>
            <label>
              Job cards{' '}
              <select
                aria-label="Finalization"
                value={params.finalized}
                onChange={(e) => updateParam('finalized', e.target.value)}
                style={style}
              >
                <option value="finalized">Finalized only</option>
                <option value="all">All, including drafts</option>
              </select>
            </label>
            <input
              aria-label="Search customers or vehicles"
              value={params.search}
              maxLength={150}
              onChange={(e) => updateParam('search', e.target.value)}
              placeholder="Customer / registration / chassis / RO"
              style={style}
            />
          </>
        )}
      >
        {(data, { loading }) => (
          <>
            <div className="card gr-odometer-summary" role="status">
              <strong>
                {data.count} job card(s), {data.vehicleCount} vehicle(s)
              </strong>
              {(data.groups || []).map((g) => (
                <span key={g.key}>
                  {g.label}: <strong>{g.jobCards}</strong> visit(s)
                </span>
              ))}
              {loading && <span>Loading...</span>}
            </div>
            {data.finalized === 'all' && (
              <p>Draft cards are included and are labelled below. They may contain planned work.</p>
            )}
            {!data.rows.length ? (
              <div className="card">No GR job cards match this month and odometer selection.</div>
            ) : (
              <div className="card gr-odometer-table-wrap">
                <table>
                  <colgroup>
                    {[10, 9, 10, 20, 22, 29].map((width, i) => (
                      <col key={i} style={{ width: width + '%' }} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Job card / DMS</th>
                      <th>Job date</th>
                      <th>Odometer</th>
                      <th>Customer</th>
                      <th>Vehicle details</th>
                      <th>Work done / parts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.JobCardId}>
                        <td>
                          {canOpen ? (
                            <Link to={`/workshop/jobs/${r.JobCardId}`}>{r.JobCardNo}</Link>
                          ) : (
                            r.JobCardNo
                          )}
                          <div>{r.DMSJobCardNo || ''}</div>
                          <small>{r.IsFinalized ? 'Finalized' : 'Draft'}</small>
                        </td>
                        <td className="gr-odometer-date">{r.JobCardDate}</td>
                        <td>
                          <strong>{Number(r.Odometer).toLocaleString('en-PK')} km</strong>
                          <div>
                            <small>{r.BandLabel}</small>
                          </div>
                        </td>
                        <td>
                          <strong>{r.CustomerName || 'Not recorded'}</strong>
                          <div>{r.PhoneNo || ''}</div>
                        </td>
                        <td>
                          <strong>{r.VehicleRegNo || 'Registration not recorded'}</strong>
                          <div>{r.VehicleModel || ''}</div>
                          <div>Chassis: {r.ChasisNo || 'Not recorded'}</div>
                          <div>Engine: {r.EngineNo || 'Not recorded'}</div>
                        </td>
                        <td>
                          {r.Labour.length || r.Sublet.length ? (
                            <ul>
                              {r.Labour.map((l) => (
                                <li key={'l' + l.DetailId}>{l.Description}</li>
                              ))}
                              {r.Sublet.map((l) => (
                                <li key={'s' + l.SubletJobDetailID}>Sublet: {l.Description}</li>
                              ))}
                            </ul>
                          ) : (
                            <div>No work lines recorded.</div>
                          )}
                          {!!r.Parts.length && (
                            <>
                              <strong>Parts issued</strong>
                              <ul>
                                {r.Parts.map((p) => (
                                  <li key={p.StockIssueDetailID}>
                                    {p.ItemName || p.ItemNumber || 'Part'} x {p.IssueQuantity}
                                  </li>
                                ))}
                              </ul>
                            </>
                          )}
                          {r.JobRemarks && (
                            <div>
                              <strong>Job-card notes: </strong>
                              {r.JobRemarks}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </ReportShell>
    </div>
  );
}
