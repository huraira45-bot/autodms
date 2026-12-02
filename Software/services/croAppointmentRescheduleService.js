const { sql } = require('../config/db');
const { AppointmentError, calendarDate } = require('./croAppointmentService');
function validateSchedule(body = {}) {
  if (typeof body.AppointmentDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.AppointmentDate))
    throw new AppointmentError('Select the next appointment date.');
  const date = calendarDate(body.AppointmentDate),
    time = String(body.ArrivalTime || '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new AppointmentError('Select a valid next appointment time.');
  const campaign =
    body.CampaignID == null || body.CampaignID === '' ? null : Number(body.CampaignID);
  if (campaign !== null && (!Number.isInteger(campaign) || campaign <= 0))
    throw new AppointmentError('Select a valid campaign.');
  return { date, time, campaign };
}
async function reschedule(pool, id, body, user) {
  const next = validateSchedule(body);
  id = Number(id);
  if (!Number.isInteger(id) || id <= 0) throw new AppointmentError('Invalid appointment.');
  const tx = new sql.Transaction(pool);
  await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const old = (
      await new sql.Request(tx).input('id', sql.Int, id).query(`SELECT a.*,
            (SELECT AppointmentID FROM dms_CRO_Appointments WHERE PreviousAppointmentID=a.AppointmentID) AS NextAppointmentID
            FROM dms_CRO_Appointments a WITH(UPDLOCK,HOLDLOCK) WHERE a.AppointmentID=@id`)
    ).recordset[0];
    if (!old || old.Status !== 'NoShow' || old.JobCardID)
      throw new AppointmentError('Only an unlinked no-show appointment can be rescheduled.', 409);
    if (old.NextAppointmentID)
      throw new AppointmentError(
        'A next appointment has already been booked for this no-show.',
        409,
      );
    if (next.date + 'T' + next.time <= calendarDate(old.AppointmentDate) + 'T' + old.ArrivalTime)
      throw new AppointmentError('The next appointment must be after the missed appointment.');
    if (next.campaign) {
      const active = (
        await new sql.Request(tx)
          .input('id', sql.Int, next.campaign)
          .input('day', sql.Date, next.date)
          .query(
            "SELECT CampaignID FROM dms_ServiceCampaigns WHERE CampaignID=@id AND Status='Active' AND ValidFrom<=@day AND ValidTo>=@day",
          )
      ).recordset[0];
      if (!active)
        throw new AppointmentError(
          'The selected campaign is not active on the next appointment date.',
        );
    }
    const result = await new sql.Request(tx)
      .input('id', sql.Int, id)
      .input('day', sql.Date, next.date)
      .input('time', sql.Char(5), next.time)
      .input('campaign', sql.Int, next.campaign)
      .input('by', sql.Int, user?.userId || null)
      .input('name', sql.NVarChar(100), user?.userName || '')
      .query(`INSERT dms_CRO_Appointments(CustomerProfileID,CustomerName,PhoneNo,VehicleRegNo,VehicleModel,JobTypeID,
                AppointmentDate,ArrivalTime,Purpose,CampaignID,CreatedBy,CreatedByName,PreviousAppointmentID)
                OUTPUT INSERTED.AppointmentID SELECT CustomerProfileID,CustomerName,PhoneNo,VehicleRegNo,VehicleModel,JobTypeID,
                @day,@time,Purpose,@campaign,@by,@name,AppointmentID FROM dms_CRO_Appointments WHERE AppointmentID=@id`);
    await tx.commit();
    return {
      AppointmentID: result.recordset[0].AppointmentID,
      PreviousAppointmentID: id,
      AppointmentDate: next.date,
      ArrivalTime: next.time,
    };
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}
module.exports = { validateSchedule, reschedule };
