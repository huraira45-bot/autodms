const { sql, getPool } = require('../config/db');
const svc = require('../services/croAppointmentService');
const fail = (res, error) =>
  res.status(error.statusCode || ([2601, 2627].includes(error.number) ? 409 : 500)).json({
    error: [2601, 2627].includes(error.number)
      ? 'A scheduled appointment already exists for this vehicle on that date.'
      : error.message,
  });
exports.options = async (req, res) => {
  try {
    const pool = await getPool();
    const day = svc.calendarDate(req.query.date);
    const departments = (
      await pool
        .request()
        .query(
          'SELECT JobCardTypeId,CardCode,Title FROM gen_JobCardType WHERE Status=1 ORDER BY SNo',
        )
    ).recordset;
    const campaigns = (
      await pool.request().input('day', sql.Date, day)
        .query(`SELECT CampaignID,CampaignName,CampaignCode,Description,ValidFrom,ValidTo
            FROM dms_ServiceCampaigns WHERE Status='Active' AND ValidFrom<=@day AND ValidTo>=@day ORDER BY CampaignName`)
    ).recordset;
    res.json({ departments, campaigns });
  } catch (e) {
    fail(res, e);
  }
};
exports.search = async (req, res) => {
  try {
    const q = String(req.query.search || '').trim();
    if (q.length < 2) return res.json([]);
    if (q.length > 150) throw new svc.AppointmentError('Search is limited to 150 characters.');
    const pool = await getPool();
    const rows = (
      await pool
        .request()
        .input('q', sql.NVarChar(160), '%' + q.replace(/[[\]%_]/g, '[$&]') + '%')
        .input(
          'registration',
          sql.NVarChar(160),
          '%' + svc.registrationKey(q).replace(/[[\]%_]/g, '[$&]') + '%',
        ).query(`SELECT TOP(50) c.ProfileID,c.endUserName AS CustomerName,c.PhoneNo,
                ISNULL(v.RegistrationNo,'') AS VehicleRegNo,ISNULL(v.VehicleModel,'') AS VehicleModel
                FROM addata_CustomerInfo c
                LEFT JOIN(SELECT EndUserID,RegistrationNo,MAX(VehicleModel) AS VehicleModel FROM (
                    SELECT EndUserID,RegistrationNo,VehicleModel FROM WorkshopVehicles
                    UNION ALL SELECT EndUserID,VehicleRegNo,VersionCode FROM Addata_JobCardInfo
                    ) vehicles GROUP BY EndUserID,RegistrationNo) v ON v.EndUserID=c.ProfileID
                WHERE c.endUserName LIKE @q OR v.RegistrationNo LIKE @q
                    OR UPPER(REPLACE(REPLACE(v.RegistrationNo,' ',''),'-','')) LIKE @registration
                ORDER BY c.endUserName,c.ProfileID`)
    ).recordset;
    res.json(rows);
  } catch (e) {
    fail(res, e);
  }
};
exports.create = async (req, res) => {
  let tx;
  try {
    const b = svc.validateAppointment(req.body || {}),
      pool = await getPool();
    tx = new sql.Transaction(pool);
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const department = (
      await new sql.Request(tx)
        .input('id', sql.Int, b.JobTypeID)
        .query('SELECT JobCardTypeId FROM gen_JobCardType WHERE JobCardTypeId=@id AND Status=1')
    ).recordset[0];
    if (!department) throw new svc.AppointmentError('Select an active workshop department.');
    if (b.CampaignID) {
      const campaign = (
        await new sql.Request(tx)
          .input('id', sql.Int, b.CampaignID)
          .input('day', sql.Date, b.AppointmentDate)
          .query(
            "SELECT CampaignID FROM dms_ServiceCampaigns WHERE CampaignID=@id AND Status='Active' AND ValidFrom<=@day AND ValidTo>=@day",
          )
      ).recordset[0];
      if (!campaign)
        throw new svc.AppointmentError(
          'The selected campaign is not active on the appointment date.',
        );
    }
    if (b.CustomerProfileID) {
      const customer = (
        await new sql.Request(tx)
          .input('id', sql.Int, b.CustomerProfileID)
          .query('SELECT endUserName,PhoneNo FROM addata_CustomerInfo WHERE ProfileID=@id')
      ).recordset[0];
      if (!customer) throw new svc.AppointmentError('Workshop customer not found.');
      b.CustomerName = customer.endUserName;
      b.PhoneNo = customer.PhoneNo;
    }
    const r = new sql.Request(tx);
    for (const k of ['CustomerName', 'PhoneNo', 'VehicleRegNo', 'VehicleModel', 'Purpose'])
      r.input(k, sql.NVarChar(k === 'Purpose' ? 1000 : 150), b[k] || null);
    r.input('customer', sql.Int, b.CustomerProfileID)
      .input('department', sql.Int, b.JobTypeID)
      .input('day', sql.Date, b.AppointmentDate)
      .input('time', sql.Char(5), b.ArrivalTime)
      .input('campaign', sql.Int, b.CampaignID)
      .input('by', sql.Int, req.user.userId)
      .input('name', sql.NVarChar(100), req.user.userName);
    const id = (
      await r.query(`INSERT dms_CRO_Appointments(CustomerProfileID,CustomerName,PhoneNo,VehicleRegNo,VehicleModel,
            Purpose,JobTypeID,AppointmentDate,ArrivalTime,CampaignID,CreatedBy,CreatedByName)
            OUTPUT INSERTED.AppointmentID VALUES(@customer,@CustomerName,@PhoneNo,@VehicleRegNo,@VehicleModel,@Purpose,@department,@day,@time,@campaign,@by,@name)`)
    ).recordset[0].AppointmentID;
    await tx.commit();
    tx = null;
    res.status(201).json({ AppointmentID: id, message: 'Appointment saved.' });
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    fail(res, e);
  }
};
async function list(req, res, revenue = false) {
  try {
    const from = svc.calendarDate(req.query.from),
      to = svc.calendarDate(req.query.to);
    if (from > to) throw new svc.AppointmentError('From date must not follow To date.');
    const department = req.query.department ? Number(req.query.department) : null;
    if (department !== null && (!Number.isInteger(department) || department < 1))
      throw new svc.AppointmentError('Invalid department.');
    const status = String(req.query.status || '');
    if (status && !['Scheduled', 'Arrived', 'Cancelled', 'NoShow'].includes(status))
      throw new svc.AppointmentError('Invalid status.');
    const pool = await getPool(),
      r = pool
        .request()
        .input('from', sql.Date, from)
        .input('to', sql.Date, to)
        .input('department', sql.Int, department)
        .input('status', sql.VarChar(12), status)
        .input(
          'q',
          sql.NVarChar(160),
          '%' +
            String(req.query.search || '')
              .slice(0, 150)
              .replace(/[[\]%_]/g, '[$&]') +
            '%',
        );
    const financeColumns = revenue
      ? `, ISNULL(l.NetLabour,0) AS NetLabour,ISNULL(p.Parts,0) AS Parts,ISNULL(s.Sublet,0) AS Sublet`
      : '';
    const financeJoins = revenue
      ? `            OUTER APPLY(SELECT SUM(ROUND(ISNULL(d.Price,0),2)-ROUND(ISNULL(d.DiscAmt,0),2)) AS NetLabour
                FROM Addata_JobCardInfoDetail d WHERE d.JobCardId=a.JobCardID) l
            OUTER APPLY(SELECT SUM(ROUND(ISNULL(d.IssueQuantity,0)*ISNULL(d.ItemRate,0),2)-ROUND(ISNULL(d.DiscAmt,0),2)) AS Parts
                FROM data_StockIssuetoJobCardDetail d JOIN data_StockIssuetoJobCard h ON h.StockIssueID=d.StockIssueID WHERE h.JobCardId=a.JobCardID) p
            OUTER APPLY(SELECT SUM(ROUND(ISNULL(d.PayableAmount,0),2)) AS Sublet
                FROM Addata_JobCardInfoSubletJobDetail d WHERE d.JobCardId=a.JobCardID) s
            `
      : '';
    const rows = (
      await r.query(`SELECT ${svc.columns}${financeColumns}
            FROM dms_CRO_Appointments a ${svc.joins} ${financeJoins}
            WHERE a.AppointmentDate BETWEEN @from AND @to AND (@department IS NULL OR a.JobTypeID=@department)
            AND (@status='' OR a.Status=@status) AND (a.CustomerName LIKE @q OR a.VehicleRegNo LIKE @q OR a.PhoneNo LIKE @q)
            ORDER BY a.AppointmentDate,a.ArrivalTime,a.AppointmentID`)
    ).recordset;
    const report = svc.summarize(rows);
    if (!revenue) {
      delete report.totals.revenue;
      delete report.totals.finalizedJobs;
      for (const row of report.rows) {
        delete row.Revenue;
        delete row.NetBusiness;
        delete row.NetLabour;
        delete row.Parts;
        delete row.Sublet;
      }
    }
    res.json(report);
  } catch (e) {
    fail(res, e);
  }
}
exports.list = (req, res) => list(req, res, false);
exports.arrivals = (req, res) => list(req, res, false);
exports.revenue = (req, res) => list(req, res, true);
exports.reschedule = async (req, res) => {
  try {
    const result = await require('../services/croAppointmentRescheduleService').reschedule(
      await getPool(),
      req.params.id,
      req.body,
      req.user,
    );
    res.status(201).json({
      ...result,
      message: 'Next appointment booked. The original no-show remains in history.',
    });
  } catch (error) {
    fail(res, error);
  }
};
exports.changeStatus = async (req, res) => {
  try {
    const status = req.body?.Status,
      reason = String(req.body?.Reason || '').trim();
    if (!['Cancelled', 'NoShow'].includes(status))
      throw new svc.AppointmentError('Invalid appointment status.');
    if (status === 'Cancelled' && (!reason || reason.length > 500))
      throw new svc.AppointmentError('Enter a cancellation reason (up to 500 characters).');
    const pool = await getPool();
    const r = await pool
      .request()
      .input('id', sql.Int, req.params.id)
      .input('status', sql.VarChar(12), status)
      .input('reason', sql.NVarChar(500), reason || null)
      .input('by', sql.NVarChar(100), req.user.userName)
      .query(`UPDATE dms_CRO_Appointments SET Status=@status,CancellationReason=@reason,UpdatedByName=@by,UpdatedAt=SYSUTCDATETIME()
                OUTPUT INSERTED.AppointmentID WHERE AppointmentID=@id AND JobCardID IS NULL AND Status='Scheduled'
                AND NOT EXISTS(SELECT 1 FROM dms_CRO_Appointments following WHERE following.PreviousAppointmentID=@id)`);
    if (!r.recordset.length)
      throw new svc.AppointmentError(
        'Only a scheduled, unlinked appointment without a follow-up can change status.',
        409,
      );
    res.json({ message: 'Appointment status updated.' });
  } catch (e) {
    fail(res, e);
  }
};
exports.match = async (req, res) => {
  try {
    res.json(await svc.findMatch(await getPool(), req.query));
  } catch (e) {
    fail(res, e);
  }
};
