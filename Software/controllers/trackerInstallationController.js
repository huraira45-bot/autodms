const { sql, getPool } = require('../config/db');
const service = require('../services/trackerInstallationService');
function error(res, e) {
  return res
    .status(e.number === 208 ? 503 : e.status || 500)
    .json({
      error:
        e.number === 208
          ? 'Apply migration 187_booking_tracker_installations.sql before using tracker installation.'
          : e.message,
    });
}
exports.list = async (req, res) => {
  try {
    const pool = await getPool();
    const search = String(req.query.search || '').trim();
    if (search.length > 150) return res.status(400).json({ error: 'Search is too long.' });
    const result = await pool
      .request()
      .input('q', sql.NVarChar(160), '%' + search.replace(/[[%_]/g, '[$&]') + '%')
      .query(`SELECT TOP 100 b.BookingID,b.BookingNo,b.DMSBookingNumber,COALESCE(NULLIF(b.HistoricalCustomerName,''),p.PartyName) CustomerName,veh.ChasisNo,
  CAST(CASE WHEN t.BookingID IS NOT NULL AND t.IsDeleted=0 THEN 1 ELSE 0 END AS bit) TrackerInstalled,
  CASE WHEN t.IsDeleted=0 THEN t.TrackerCompany END TrackerCompany,CASE WHEN t.IsDeleted=0 THEN t.InstallerName END TrackerInstallerName,
  CASE WHEN t.IsDeleted=0 THEN t.InstalledOn END TrackerInstalledOn,CASE WHEN t.IsDeleted=0 THEN t.MobileNumber END TrackerMobileNumber,ISNULL(t.Version,0) TrackerInstallationVersion
  FROM dms_SalesBookings b LEFT JOIN gen_PartiesInfo p ON p.PartyID=b.PartyID LEFT JOIN dms_Vehicle veh ON veh.VehicleID=b.AllocatedVehicleID
  LEFT JOIN dms_BookingTrackerInstallations t ON t.BookingID=b.BookingID
  WHERE b.Status<>'Cancelled' AND (b.BookingNo LIKE @q OR b.DMSBookingNumber LIKE @q OR p.PartyName LIKE @q OR b.HistoricalCustomerName LIKE @q OR veh.ChasisNo LIKE @q)
  ORDER BY b.BookingID DESC`);
    res.json(result.recordset);
  } catch (e) {
    error(res, e);
  }
};
exports.mutate = (mode) => async (req, res) => {
  let tx;
  try {
    const pool = await getPool();
    tx = new sql.Transaction(pool);
    await tx.begin();
    const result = await service.save(tx, req.params.id, req.body || {}, req.user, mode);
    await tx.commit();
    res.json(result);
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    error(res, e);
  }
};
