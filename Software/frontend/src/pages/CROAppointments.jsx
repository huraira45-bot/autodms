import AppointmentRescheduleModal from '../components/AppointmentRescheduleModal';
import axios from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PrintHeader, downloadCsv, fmt } from './reports/ReportShell';
import './CROAppointments.css';
const API = '/api/cro/appointments';
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const blank = () => ({
  CustomerProfileID: '',
  CustomerName: '',
  PhoneNo: '',
  VehicleRegNo: '',
  VehicleModel: '',
  JobTypeID: '',
  AppointmentDate: today(),
  ArrivalTime: '09:00',
  Purpose: '',
  CampaignID: '',
});
const errorText = (e) => e.response?.data?.error || e.message;
const csvSafe = (value) => (/^[=+@\-\t\r]/.test(String(value || '')) ? "'" + value : value);
export default function CROAppointments({ reportKind = null }) {
  const reportOnly = Boolean(reportKind),
    revenueReport = reportKind === 'revenue';
  const listApi = reportOnly
    ? `/api/cro/reports/appointment-${revenueReport ? 'revenue' : 'arrivals'}`
    : API;
  const title = reportOnly
    ? revenueReport
      ? 'Appointment Revenue'
      : 'Appointment Arrivals'
    : 'CRO Appointments';
  const [reschedule, setReschedule] = useState(null);
  const { hasPermission } = useAuth();
  useEffect(() => {
    const hadLandscape = document.body.classList.contains('print-landscape');
    document.body.classList.add('print-landscape');
    return () => {
      if (!hadLandscape) document.body.classList.remove('print-landscape');
    };
  }, []);

  const canWrite =
    !reportOnly &&
    ['cro_appointments', 'cro_workspace', 'cro_admin'].some((key) => hasPermission(key));
  const [form, setForm] = useState(blank),
    [filters, setFilters] = useState({
      from: today(),
      to: today(),
      department: '',
      status: '',
      search: '',
    });
  const [options, setOptions] = useState({ departments: [], campaigns: [] }),
    [data, setData] = useState({ rows: [], totals: {} });
  const [search, setSearch] = useState(''),
    [matches, setMatches] = useState([]),
    [selected, setSelected] = useState(false);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [loading, setLoading] = useState(false),
    [saving, setSaving] = useState(false),
    [searching, setSearching] = useState(false),
    [optionsLoading, setOptionsLoading] = useState(true),
    [optionsError, setOptionsError] = useState(''),
    [campaignVisit, setCampaignVisit] = useState(false);
  const activeRequest = useRef(null);
  const set = (key, value) => setForm((p) => ({ ...p, [key]: value }));
  const reload = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setError('');
    try {
      const result = await axios.get(listApi, { params: filters, signal: controller.signal });
      if (!controller.signal.aborted) setData(result.data);
    } catch (e) {
      if (!axios.isCancel(e)) {
        setData({ rows: [], totals: {} });
        setError(errorText(e));
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [filters, listApi]);
  useEffect(() => {
    const timer = setTimeout(() => reload(), 200);
    return () => {
      clearTimeout(timer);
      activeRequest.current?.abort();
    };
  }, [reload]);
  useEffect(() => {
    const controller = new AbortController();
    axios
      .get(API + '/options', { params: { date: form.AppointmentDate }, signal: controller.signal })
      .then((r) => {
        setOptions(r.data);
        setOptionsError('');
        setOptionsLoading(false);
      })
      .catch((e) => {
        if (!axios.isCancel(e)) {
          setOptionsError(errorText(e));
          setOptionsLoading(false);
        }
      });
    return () => controller.abort();
  }, [form.AppointmentDate]);
  useEffect(() => {
    const controller = new AbortController();
    if (search.trim().length < 2) return;
    const timer = setTimeout(() => {
      setSearching(true);
      axios
        .get(API + '/customers', { params: { search }, signal: controller.signal })
        .then((r) => setMatches(r.data))
        .catch((e) => {
          if (!axios.isCancel(e)) setError(errorText(e));
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search]);
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await axios.post(API, { ...form, CampaignID: campaignVisit ? form.CampaignID : null });
      setNotice(
        'Appointment saved. No workshop customer or vehicle was created. The matching vehicle number and visit date will identify the appointed job card.',
      );
      setForm(blank());
      setSelected(false);
      setCampaignVisit(false);
      setSearch('');
      setMatches([]);
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  async function status(row, value) {
    const reason =
      value === 'Cancelled' ? window.prompt('Reason for cancelling this appointment:') : '';
    if (value === 'Cancelled' && !reason?.trim()) return;
    setSaving(true);
    setError('');
    try {
      await axios.patch(`${API}/${row.AppointmentID}/status`, { Status: value, Reason: reason });
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }
  function exportCsv() {
    downloadCsv(
      revenueReport ? 'appointment-revenue.csv' : 'appointment-arrivals.csv',
      [
        'Appointment',
        'Date',
        'Time',
        'Customer',
        'Phone',
        'Registration',
        'Vehicle',
        'Department',
        'Campaign',
        'Purpose',
        'Status',
        'Job card',
        ...(revenueReport ? ['Finalized net revenue'] : []),
        'Previous appointment',
        'Next appointment',
        'Next appointment date',
        'Next appointment time',
      ],
      data.rows.map((r) =>
        [
          r.AppointmentID,
          r.VisitDate,
          r.ArrivalTime,
          r.CustomerName,
          r.PhoneNo,
          r.VehicleRegNo,
          r.VehicleModel,
          r.DepartmentName,
          r.CampaignName,
          r.Purpose,
          r.Status,
          r.JobCardNo,
          ...(revenueReport ? [r.Revenue] : []),
          r.PreviousAppointmentID,
          r.NextAppointmentID,
          r.NextVisitDate,
          r.NextArrivalTime,
        ].map(csvSafe),
      ),
    );
  }
  const totals = data.totals;
  return (
    <div className="cro-appointments">
      <div className="card cro-appointment-toolbar no-print">
        <div>
          <h2>{title}</h2>
          <p>Book workshop visits and track arrivals and the business they generate.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {reportOnly && (
            <Link className="btn btn-secondary" to="/module/reports">
              All reports
            </Link>
          )}
          {!reportOnly && hasPermission('report:cro_appointment_arrivals') && (
            <Link className="btn btn-secondary" to="/reports/cro/appointment-arrivals">
              Appointment Arrivals
            </Link>
          )}
          {!reportOnly && hasPermission('report:cro_appointment_revenue') && (
            <Link className="btn btn-secondary" to="/reports/cro/appointment-revenue">
              Appointment Revenue
            </Link>
          )}
        </div>
      </div>
      {reschedule && (
        <AppointmentRescheduleModal
          appointment={reschedule}
          onClose={() => setReschedule(null)}
          onSaved={(result) => {
            setReschedule(null);
            setNotice(
              `Next appointment APT-${result.AppointmentID} booked for ${result.AppointmentDate} at ${result.ArrivalTime}. The original no-show is kept in history.`,
            );
            reload();
          }}
        />
      )}
      {error && (
        <div role="alert" className="cro-appt-error no-print">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="cro-appt-notice no-print">
          {notice}
        </div>
      )}
      {canWrite && (
        <form className="card no-print" onSubmit={save}>
          <h3>New appointment</h3>
          <p>
            These details are saved for the appointment only. Staff will create workshop customer
            and vehicle records when the customer arrives. Vehicle number and visit date identify
            the appointment.
          </p>
          <label>
            Find workshop customer by name or vehicle registration
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setMatches([]);
                setSearching(false);
              }}
              placeholder="Type at least 2 characters"
            />
          </label>
          {searching && <p>Searching workshop customers...</p>}
          {matches.length > 0 && (
            <div className="cro-appt-matches">
              {matches.map((r, i) => (
                <button
                  type="button"
                  key={`${r.ProfileID}-${i}`}
                  onClick={() => {
                    setForm((p) => ({
                      ...p,
                      CustomerProfileID: r.ProfileID,
                      CustomerName: r.CustomerName,
                      PhoneNo: r.PhoneNo || '',
                      VehicleRegNo: r.VehicleRegNo || '',
                      VehicleModel: r.VehicleModel || '',
                    }));
                    setSelected(true);
                    setMatches([]);
                    setSearch('');
                    setSearching(false);
                  }}
                >
                  {r.CustomerName} | {r.VehicleRegNo || 'No vehicle saved'} | {r.VehicleModel} |{' '}
                  {r.PhoneNo}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setForm((p) => ({
                ...p,
                CustomerProfileID: '',
                CustomerName: '',
                PhoneNo: '',
                VehicleRegNo: '',
                VehicleModel: '',
              }));
              setSelected(false);
              setSearch('');
              setMatches([]);
              setSearching(false);
            }}
          >
            Enter a new customer
          </button>
          {selected && (
            <p className="cro-appt-notice">
              Existing workshop customer selected. Their existing details are used as a reference;
              no workshop data is changed.
            </p>
          )}
          <div className="cro-appt-grid">
            <label>
              Customer name *
              <input
                required
                maxLength={150}
                readOnly={selected}
                value={form.CustomerName}
                onChange={(e) => set('CustomerName', e.target.value)}
              />
            </label>
            <label>
              Phone
              <input
                maxLength={150}
                readOnly={selected}
                value={form.PhoneNo}
                onChange={(e) => set('PhoneNo', e.target.value)}
              />
            </label>
            <label>
              Vehicle registration *
              <input
                required
                maxLength={150}
                value={form.VehicleRegNo}
                onChange={(e) => set('VehicleRegNo', e.target.value)}
              />
            </label>
            <label>
              Vehicle name / model *
              <input
                required
                maxLength={150}
                value={form.VehicleModel}
                onChange={(e) => set('VehicleModel', e.target.value)}
              />
            </label>
            <label>
              Workshop department / Business Unit *
              <select
                required
                value={form.JobTypeID}
                onChange={(e) => set('JobTypeID', e.target.value)}
              >
                <option value="">Select department</option>
                {options.departments.map((d) => (
                  <option key={d.JobCardTypeId} value={d.JobCardTypeId}>
                    {d.CardCode} - {d.Title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Appointment date *
              <input
                type="date"
                required
                value={form.AppointmentDate}
                onChange={(e) => {
                  set('AppointmentDate', e.target.value);
                  set('CampaignID', '');
                  setOptionsLoading(true);
                }}
              />
            </label>
            <label>
              Expected arrival time *
              <input
                type="time"
                required
                value={form.ArrivalTime}
                onChange={(e) => set('ArrivalTime', e.target.value)}
              />
            </label>
            <label className="cro-appt-check">
              <input
                type="checkbox"
                checked={campaignVisit}
                onChange={(e) => {
                  setCampaignVisit(e.target.checked);
                  set('CampaignID', '');
                }}
              />
              Customer is coming for a campaign
            </label>
            {campaignVisit && (
              <label>
                Campaign active on appointment date *
                <select
                  required
                  value={form.CampaignID}
                  onChange={(e) => set('CampaignID', e.target.value)}
                >
                  <option value="">Select campaign</option>
                  {options.campaigns.map((c) => (
                    <option key={c.CampaignID} value={c.CampaignID}>
                      {c.CampaignCode} - {c.CampaignName}
                    </option>
                  ))}
                </select>
                {!options.campaigns.length && <small>No active campaigns on this date.</small>}
              </label>
            )}
          </div>
          {campaignVisit &&
            options.campaigns
              .filter((c) => String(c.CampaignID) === String(form.CampaignID))
              .map((c) => (
                <p key={c.CampaignID}>
                  {c.Description} ({String(c.ValidFrom).slice(0, 10)} to{' '}
                  {String(c.ValidTo).slice(0, 10)})
                </p>
              ))}
          {optionsError && (
            <p role="alert" className="cro-appt-error">
              Cannot load departments/campaigns: {optionsError}
            </p>
          )}
          <label>
            Remarks / purpose of appointment *
            <textarea
              required
              maxLength={1000}
              rows={3}
              value={form.Purpose}
              onChange={(e) => set('Purpose', e.target.value)}
            />
          </label>
          <p>
            Campaign selection records the visit purpose. Eligibility and discounts are checked when
            the campaign is applied to the job card.
          </p>
          <button className="btn btn-primary" disabled={saving || optionsLoading || !!optionsError}>
            {saving ? 'Saving...' : 'Save appointment'}
          </button>
        </form>
      )}
      <div className="card no-print cro-appt-filters">
        <label>
          Appointments from
          <input
            type="date"
            value={filters.from}
            onChange={(e) => setFilters((p) => ({ ...p, from: e.target.value }))}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={filters.to}
            onChange={(e) => setFilters((p) => ({ ...p, to: e.target.value }))}
          />
        </label>
        <label>
          Department
          <select
            value={filters.department}
            onChange={(e) => setFilters((p) => ({ ...p, department: e.target.value }))}
          >
            <option value="">All departments</option>
            {options.departments.map((d) => (
              <option key={d.JobCardTypeId} value={d.JobCardTypeId}>
                {d.Title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={filters.status}
            onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
          >
            <option value="">All</option>
            {['Scheduled', 'Arrived', 'Cancelled', 'NoShow'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Search customer / registration / phone
          <input
            value={filters.search}
            onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
          />
        </label>
        <button className="btn btn-secondary" onClick={reload} disabled={loading}>
          Refresh
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => window.print()}
          disabled={loading || !!error}
        >
          Print
        </button>
        <button className="btn btn-secondary" onClick={exportCsv} disabled={loading || !!error}>
          Export CSV
        </button>
      </div>
      <PrintHeader
        title={title}
        filterSummary={`${filters.from} to ${filters.to} | ${options.departments.find((d) => String(d.JobCardTypeId) === filters.department)?.Title || 'All departments'} | ${filters.status || 'All statuses'}${filters.search ? ' | Search: ' + filters.search : ''}`}
      />
      <div className="card">
        <h3>{reportOnly ? title : 'Appointments'}</h3>
        <p>
          {totals.appointments || 0} appointments | {totals.scheduled || 0} expected |{' '}
          {totals.arrived || 0} arrived | {totals.cancelled || 0} cancelled | {totals.noShow || 0}{' '}
          no-show{' '}
          {revenueReport && (
            <>
              {' '}
              | {totals.finalizedJobs || 0} finalized job cards |{' '}
              <strong>Net revenue PKR {fmt(totals.revenue)}</strong>
            </>
          )}
        </p>
        {revenueReport && (
          <p>
            Revenue is net labour + parts + sublet after discounts, excluding tax, from finalized
            linked job cards. Draft jobs show zero revenue. Dates filter the appointment date.
          </p>
        )}
        {loading ? (
          <p className="no-print">Loading appointments...</p>
        ) : (
          <div className="cro-appt-table">
            <table>
              <thead>
                <tr>
                  {[
                    'Date / time',
                    'Customer / vehicle',
                    'Department / campaign',
                    'Purpose',
                    'Status / job card',
                    ...(revenueReport ? ['Net revenue (PKR)'] : []),
                    ...(canWrite ? ['Actions'] : []),
                  ].map((h) => (
                    <th key={h} className={h === 'Actions' ? 'no-print' : ''}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.AppointmentID}>
                    <td>
                      {r.VisitDate}
                      <br />
                      <strong>{r.ArrivalTime}</strong>
                      <br />
                      APT-{r.AppointmentID}
                      {r.PreviousAppointmentID && (
                        <>
                          <br />
                          <small>After no-show APT-{r.PreviousAppointmentID}</small>
                        </>
                      )}
                    </td>
                    <td>
                      <strong>{r.CustomerName}</strong>
                      <br />
                      {r.PhoneNo}
                      <br />
                      {r.VehicleRegNo} | {r.VehicleModel}
                    </td>
                    <td>
                      {r.DepartmentName}
                      {r.CampaignName && (
                        <>
                          <br />
                          Campaign: {r.CampaignName}
                        </>
                      )}
                    </td>
                    <td>{r.Purpose}</td>
                    <td>
                      {r.Status}
                      {r.JobCardID && (
                        <>
                          <br />
                          <Link to={`/workshop/jobs/${r.JobCardID}`}>
                            {r.JobCardNo || r.JobCardID}
                          </Link>
                          <br />
                          {r.IsFinalized ? 'Finalized' : 'Draft'}
                        </>
                      )}
                      {r.NextAppointmentID && (
                        <>
                          <br />
                          <strong>Next: APT-{r.NextAppointmentID}</strong>
                          <br />
                          {r.NextVisitDate} {r.NextArrivalTime}
                        </>
                      )}
                      {r.CancellationReason && (
                        <>
                          <br />
                          {r.CancellationReason}
                        </>
                      )}
                    </td>
                    {revenueReport && <td className="cro-appt-money">{fmt(r.Revenue)}</td>}
                    {canWrite && (
                      <td className="no-print">
                        {r.Status === 'Scheduled' && (
                          <>
                            <button disabled={saving} onClick={() => status(r, 'NoShow')}>
                              No-show
                            </button>
                            <button disabled={saving} onClick={() => status(r, 'Cancelled')}>
                              Cancel
                            </button>
                          </>
                        )}
                        {r.Status === 'NoShow' && !r.NextAppointmentID && (
                          <button disabled={saving} onClick={() => setReschedule(r)}>
                            Reschedule
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {!data.rows.length && (
                  <tr>
                    <td colSpan={5 + (revenueReport ? 1 : 0) + (canWrite ? 1 : 0)}>
                      No appointments in the selected period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
