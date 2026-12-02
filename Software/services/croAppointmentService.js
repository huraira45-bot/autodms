const { sql } = require('../config/db');
class AppointmentError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}
const registrationKey = (value) =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[ -]/g, '');
function calendarDate(value) {
  const text =
    value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
    !Number.isFinite(Date.parse(text)) ||
    new Date(text).toISOString().slice(0, 10) !== text
  )
    throw new AppointmentError('Select a valid appointment date.');
  return text;
}
function validateAppointment(body) {
  const result = {};
  for (const [key, limit] of [
    ['CustomerName', 150],
    ['VehicleRegNo', 150],
    ['VehicleModel', 150],
    ['PhoneNo', 150],
    ['Purpose', 1000],
  ]) {
    result[key] = String(body[key] || '').trim();
    if ((!result[key] && key !== 'PhoneNo') || result[key].length > limit)
      throw new AppointmentError(
        `${key} is ${result[key] ? `limited to ${limit} characters` : 'required'}.`,
      );
  }
  if (!registrationKey(result.VehicleRegNo))
    throw new AppointmentError('Vehicle registration is required.');
  result.AppointmentDate = calendarDate(body.AppointmentDate);
  result.ArrivalTime = String(body.ArrivalTime || '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(result.ArrivalTime))
    throw new AppointmentError('Select a valid arrival time.');
  for (const key of ['JobTypeID', 'CustomerProfileID', 'CampaignID']) {
    const value = body[key];
    result[key] = value == null || value === '' ? null : Number(value);
    if (
      (key === 'JobTypeID' && !result[key]) ||
      (result[key] !== null && (!Number.isInteger(result[key]) || result[key] <= 0))
    )
      throw new AppointmentError(`Select a valid ${key}.`);
  }
  return result;
}
const columns = `a.*, CONVERT(char(10),a.AppointmentDate,23) AS VisitDate,
    t.Title AS DepartmentName,c.CampaignName,c.CampaignCode,j.JobCardNo,j.IsFinalized`;
const joins = `LEFT JOIN gen_JobCardType t ON t.JobCardTypeId=a.JobTypeID
    LEFT JOIN dms_ServiceCampaigns c ON c.CampaignID=a.CampaignID
    LEFT JOIN Addata_JobCardInfo j ON j.JobCardId=a.JobCardID`;
async function forJob(pool, jobCardId) {
  return (
    (
      await pool
        .request()
        .input('jc', sql.Int, jobCardId)
        .query(`SELECT ${columns} FROM dms_CRO_Appointments a ${joins} WHERE a.JobCardID=@jc`)
    ).recordset[0] || null
  );
}
async function findMatch(pool, { EndUserID, VehicleRegNo, JobTypeId, ReceiptDate }) {
  if (!EndUserID || !VehicleRegNo || !JobTypeId || !ReceiptDate) return null;
  return (
    (
      await pool
        .request()
        .input('customer', sql.Int, EndUserID)
        .input('reg', sql.NVarChar(150), registrationKey(VehicleRegNo))
        .input('department', sql.Int, JobTypeId)
        .input('day', sql.Date, calendarDate(ReceiptDate))
        .query(`SELECT ${columns} FROM dms_CRO_Appointments a ${joins}
            WHERE a.CustomerProfileID=@customer AND a.RegistrationKey=@reg
            AND a.JobTypeID=@department AND a.AppointmentDate=@day AND a.Status='Scheduled'`)
    ).recordset[0] || null
  );
}
// Caller owns the transaction. The row is claimed under a lock so one visit
// cannot credit two job cards, including concurrent desk/tablet submissions.
async function linkJob(transaction, jobCardId) {
  const jc = (
    await new sql.Request(transaction)
      .input('jc', sql.Int, jobCardId)
      .query(
        'SELECT EndUserID,VehicleRegNo,JobTypeId,ReceiptDate FROM Addata_JobCardInfo WHERE JobCardId=@jc',
      )
  ).recordset[0];
  if (!jc) throw new AppointmentError('Job card not found.', 404);
  const linked = (
    await new sql.Request(transaction)
      .input('jc', sql.Int, jobCardId)
      .query('SELECT * FROM dms_CRO_Appointments WITH(UPDLOCK,HOLDLOCK) WHERE JobCardID=@jc')
  ).recordset[0];
  if (linked) {
    if (
      linked.CustomerProfileID !== jc.EndUserID ||
      registrationKey(linked.VehicleRegNo) !== registrationKey(jc.VehicleRegNo) ||
      linked.JobTypeID !== jc.JobTypeId ||
      calendarDate(linked.AppointmentDate) !== calendarDate(jc.ReceiptDate)
    )
      throw new AppointmentError(
        'This job card is linked to a CRO appointment. Its customer, registration, department and visit date must match that appointment.',
        409,
      );
    return linked;
  }
  if (!jc.EndUserID || !jc.VehicleRegNo || !jc.JobTypeId || !jc.ReceiptDate) return null;
  const matched = (
    await new sql.Request(transaction)
      .input('customer', sql.Int, jc.EndUserID)
      .input('reg', sql.NVarChar(150), registrationKey(jc.VehicleRegNo))
      .input('department', sql.Int, jc.JobTypeId)
      .input('day', sql.Date, calendarDate(jc.ReceiptDate))
      .input('jc', sql.Int, jobCardId)
      .query(`UPDATE a WITH(UPDLOCK,HOLDLOCK) SET JobCardID=@jc,Status='Arrived',UpdatedAt=SYSUTCDATETIME()
            OUTPUT INSERTED.AppointmentID FROM dms_CRO_Appointments a
            WHERE CustomerProfileID=@customer AND RegistrationKey=@reg AND JobTypeID=@department
            AND AppointmentDate=@day AND Status='Scheduled'`)
  ).recordset;
  return matched[0] || null;
}
function summarize(rows) {
  const totals = {
    appointments: rows.length,
    arrived: 0,
    scheduled: 0,
    cancelled: 0,
    noShow: 0,
    finalizedJobs: 0,
    revenue: 0,
  };
  for (const row of rows) {
    const key = {
      Arrived: 'arrived',
      Scheduled: 'scheduled',
      Cancelled: 'cancelled',
      NoShow: 'noShow',
    }[row.Status];
    if (key) totals[key]++;
    row.NetBusiness =
      Math.round(
        (Number(row.NetLabour || 0) + Number(row.Parts || 0) + Number(row.Sublet || 0)) * 100,
      ) / 100;
    row.Revenue = row.IsFinalized ? row.NetBusiness : 0;
    if (row.IsFinalized) {
      totals.finalizedJobs++;
      totals.revenue += row.Revenue;
    }
  }
  totals.revenue = Math.round(totals.revenue * 100) / 100;
  return { rows, totals };
}
module.exports = {
  AppointmentError,
  registrationKey,
  calendarDate,
  validateAppointment,
  columns,
  joins,
  forJob,
  findMatch,
  linkJob,
  summarize,
};
