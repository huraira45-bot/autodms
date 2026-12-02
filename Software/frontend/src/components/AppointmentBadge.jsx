export default function AppointmentBadge({ appointment }) {
  if (!appointment) return null;
  return (
    <div
      style={{
        border: '1px solid #8ab8a3',
        background: '#f0fdf4',
        color: '#14532d',
        padding: '6px 10px',
        margin: '6px 0',
        fontSize: 12,
        breakInside: 'avoid',
      }}
    >
      <strong>APPOINTMENT CUSTOMER - APT-{appointment.AppointmentID}</strong>
      {' | '}
      {appointment.VisitDate || String(appointment.AppointmentDate).slice(0, 10)}{' '}
      {appointment.ArrivalTime}
      {' | '}
      {appointment.DepartmentName}
      {appointment.CampaignName && <> | Campaign: {appointment.CampaignName}</>}
      {appointment.Purpose && <div>Purpose: {appointment.Purpose}</div>}
    </div>
  );
}
