import { useEffect, useState } from 'react';
import axios from 'axios';
export default function AppointmentRescheduleModal({ appointment, onClose, onSaved }) {
  const [date, setDate] = useState(appointment.VisitDate),
    [time, setTime] = useState(appointment.ArrivalTime),
    [campaign, setCampaign] = useState(
      appointment.CampaignID ? String(appointment.CampaignID) : '',
    );
  const [options, setOptions] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    axios
      .get('/api/cro/appointments/options', { params: { date }, signal: abort.signal })
      .then((r) => setOptions({ date, campaigns: r.data.campaigns }))
      .catch((e) => {
        if (!axios.isCancel(e)) setError(e.response?.data?.error || e.message);
      });
    return () => abort.abort();
  }, [date]);
  const ready = options?.date === date,
    validCampaign = ready && options.campaigns.some((c) => String(c.CampaignID) === campaign);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.post(
        `/api/cro/appointments/${appointment.AppointmentID}/reschedule`,
        { AppointmentDate: date, ArrivalTime: time, CampaignID: validCampaign ? campaign : null },
      );
      onSaved(data);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cro-appt-modal-backdrop no-print">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="reschedule-title"
        className="card cro-appt-modal"
        onSubmit={save}
      >
        <h3 id="reschedule-title">Reschedule no-show - APT-{appointment.AppointmentID}</h3>
        <p>
          <strong>{appointment.CustomerName}</strong> | {appointment.VehicleRegNo}
        </p>
        <p>
          The missed visit on {appointment.VisitDate} at {appointment.ArrivalTime} stays in history.
          A new appointment will be booked for the same customer, vehicle and department.
        </p>
        <label>
          Next appointment date *
          <input
            aria-label="Next appointment date"
            autoFocus
            required
            type="date"
            min={appointment.VisitDate}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setError('');
            }}
          />
        </label>
        <label>
          Next appointment time *
          <input
            aria-label="Next appointment time"
            required
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        <label>
          Campaign on the new date
          <select
            aria-label="Next appointment campaign"
            value={validCampaign ? campaign : ''}
            disabled={!ready}
            onChange={(e) => setCampaign(e.target.value)}
          >
            <option value="">No campaign</option>
            {ready &&
              options.campaigns.map((c) => (
                <option key={c.CampaignID} value={c.CampaignID}>
                  {c.CampaignCode} - {c.CampaignName}
                </option>
              ))}
          </select>
        </label>
        {campaign && !validCampaign && ready && (
          <p>
            The previous campaign is not active on this date. Choose another campaign or leave No
            campaign selected.
          </p>
        )}
        {error && (
          <div role="alert" className="cro-appt-error">
            {error}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            Close
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !ready}>
            {busy ? 'Saving...' : 'Book next appointment'}
          </button>
        </div>
      </form>
    </div>
  );
}
