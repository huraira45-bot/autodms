const { sql } = require('../config/db');
const fail = (message) => {
  throw Object.assign(new Error(message), { statusCode: 400 });
};
const pakistanToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail('Select a valid delivery date.');
  const d = new Date(value + 'T00:00:00Z');
  if (
    !Number.isFinite(d.getTime()) ||
    d.toISOString().slice(0, 10) !== value ||
    d.getUTCFullYear() < 1753 ||
    d.getUTCFullYear() > 9998
  )
    fail('Invalid delivery date.');
  return d;
}
function filters(query = {}) {
  const mode = query.mode || 'month',
    history = query.history || 'regular',
    today = pakistanToday();
  if (!['day', 'month'].includes(mode)) fail('Select Day or Month.');
  if (!['regular', 'historical', 'all'].includes(history)) fail('Invalid booking record filter.');
  let from, until;
  if (mode === 'day') {
    from = validDay(query.day === undefined ? today : query.day);
    until = new Date(from);
    until.setUTCDate(until.getUTCDate() + 1);
  } else {
    const month = query.month === undefined ? today.slice(0, 7) : query.month;
    if (typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month))
      fail('Select a valid delivery month.');
    from = validDay(month + '-01');
    until = new Date(from);
    until.setUTCMonth(until.getUTCMonth() + 1);
  }
  if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 150))
    fail('Search is limited to 150 characters.');
  return { mode, history, from, until, search: (query.search || '').trim() };
}
function reportQuery(f) {
  const historical = '(ISNULL(b.IsHistorical,0)=1 OR ISNULL(b.IsExtremeHistorical,0)=1)';
  const scope =
    f.history === 'regular'
      ? `AND NOT ${historical}`
      : f.history === 'historical'
        ? `AND ${historical}`
        : '';
  return `SELECT b.BookingID,b.BookingNo,b.DMSBookingNumber,b.Status,b.IsHistorical,b.IsExtremeHistorical,
        CONVERT(char(10),dates.DeliveryAt,23) AS DeliveryDate,
        CONVERT(char(19),dates.DeliveryAt,126) AS DeliveryTime,
        COALESCE(NULLIF(b.HistoricalCustomerName,''),p.PartyName,pass.CustomerName,'') AS CustomerName,
        p.CNIC,m.ModelName,v.VariantName,COALESCE(veh.ChasisNo,pass.VehicleChassis) AS ChasisNo,
        veh.EngineNo,veh.Color,pass.GatePassNo,e.EmployeeName AS SalespersonName
        FROM dms_SalesBookings b
        LEFT JOIN gen_PartiesInfo p ON p.PartyID=b.PartyID
        LEFT JOIN dms_VehicleModel m ON m.ModelID=b.VehicleModelID
        LEFT JOIN dms_VehicleVariant v ON v.VariantID=b.VehicleVariantID
        LEFT JOIN dms_Vehicle veh ON veh.VehicleID=b.AllocatedVehicleID
        LEFT JOIN gen_EmployeeInfo e ON e.EmployeeID=b.CreatedBy_SalesExecutiveID
        OUTER APPLY(SELECT TOP(1) gp.GatePassNo,gp.IssuedAt,gp.CustomerName,gp.VehicleChassis
            FROM dms_GatePasses gp WHERE gp.DocType='BOOKING' AND gp.DocID=b.BookingID AND gp.RevokedAt IS NULL
            ORDER BY gp.IssuedAt DESC,gp.GatePassID DESC) pass
        CROSS APPLY(SELECT COALESCE(b.DeliveredAt,b.GatePassIssuedAt,pass.IssuedAt,
            CASE WHEN veh.CurrentBookingID=b.BookingID AND veh.Status IN('Delivered','Sold') THEN veh.SoldDeliveredAt END) AS DeliveryAt) dates
        WHERE dates.DeliveryAt>=@from AND dates.DeliveryAt<@until ${scope}
        AND NOT EXISTS(SELECT 1 FROM dms_BookingDeliveryReopens reopened
            WHERE reopened.BookingID=b.BookingID AND reopened.CompletedAtUtc IS NOT NULL
                AND dates.DeliveryAt<=DATEADD(hour,5,reopened.CompletedAtUtc))
        AND (@search='' OR b.BookingNo LIKE @like ESCAPE '~' OR b.DMSBookingNumber LIKE @like ESCAPE '~'
            OR p.PartyName LIKE @like ESCAPE '~' OR b.HistoricalCustomerName LIKE @like ESCAPE '~'
            OR veh.ChasisNo LIKE @like ESCAPE '~' OR pass.VehicleChassis LIKE @like ESCAPE '~'
            OR p.CNIC LIKE @like ESCAPE '~')
        ORDER BY dates.DeliveryAt,b.BookingID`;
}
async function deliveryRows(pool, f) {
  return (
    await pool
      .request()
      .input('from', sql.Date, f.from)
      .input('until', sql.Date, f.until)
      .input('search', sql.NVarChar(150), f.search)
      .input('like', sql.NVarChar(302), '%' + f.search.replace(/[~%_[\]]/g, '~$&') + '%')
      .query(reportQuery(f))
  ).recordset;
}
function summarize(rows, f) {
  const days = new Map(),
    variants = new Map();
  for (let day = new Date(f.from); day < f.until; day.setUTCDate(day.getUTCDate() + 1))
    days.set(day.toISOString().slice(0, 10), 0);
  let historical = 0;
  for (const row of rows) {
    days.set(row.DeliveryDate, (days.get(row.DeliveryDate) || 0) + 1);
    if (row.IsHistorical || row.IsExtremeHistorical) historical++;
    const key = JSON.stringify([row.ModelName || '', row.VariantName || '']);
    if (!variants.has(key))
      variants.set(key, {
        ModelName: row.ModelName || 'Unspecified',
        VariantName: row.VariantName || 'Unspecified',
        Delivered: 0,
      });
    variants.get(key).Delivered++;
  }
  return {
    rows,
    total: rows.length,
    regular: rows.length - historical,
    historical,
    from: f.from.toISOString().slice(0, 10),
    through: new Date(f.until.getTime() - 86400000).toISOString().slice(0, 10),
    mode: f.mode,
    history: f.history,
    daily: [...days].map(([date, delivered]) => ({ date, delivered })),
    variants: [...variants.values()].sort(
      (a, b) => b.Delivered - a.Delivered || a.VariantName.localeCompare(b.VariantName),
    ),
  };
}
module.exports = { filters, validDay, reportQuery, deliveryRows, summarize };
