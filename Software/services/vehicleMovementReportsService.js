const { sql } = require('../config/db');
const { validDay, reportQuery: deliveryQuery } = require('./vehicleDeliveryReportService');
const { allocatedStockPositionSql } = require('./vehicleStockStatusFilter');
const { vehicleDeliveryLockedSql } = require('./vehicleDeliveryLockService');
function filters(query = {}) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const from = validDay(query.from === undefined ? today.slice(0, 8) + '01' : query.from),
    to = validDay(query.to === undefined ? today : query.to);
  if (from > to)
    throw Object.assign(new Error('From date must not follow To date.'), { statusCode: 400 });
  if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 150))
    throw Object.assign(new Error('Search is limited to 150 characters.'), { statusCode: 400 });
  return {
    from,
    to,
    until: new Date(to.getTime() + 86400000),
    search: (query.search || '').trim(),
  };
}
function queryFor(kind) {
  if (kind === 'gi') {
    const base = deliveryQuery().replace(/\s+ORDER BY pass.IssuedAt,b.BookingID\s*$/, '');
    return `WITH delivered AS (${base}) SELECT d.*,d.DeliveryDate AS EventDate,d.DeliveryTime AS EventAt,
   certificate.DocumentID AS AcceptanceDocumentID,certificate.FilePath AS AcceptanceFilePath,
   certificate.OriginalFileName AS AcceptanceFileName
   FROM delivered d OUTER APPLY(SELECT TOP(1) DocumentID,FilePath,OriginalFileName FROM dms_SalesDocuments
     WHERE BookingID=d.BookingID AND DocType='VehicleDeliveryAcceptance' AND DeletedAt IS NULL
      AND NULLIF(LTRIM(RTRIM(FilePath)),'') IS NOT NULL AND SizeBytes>0 ORDER BY UploadedAt DESC,DocumentID DESC) certificate
   ORDER BY d.DeliveryTime,d.BookingID`;
  }
  if (kind !== 'gr')
    throw Object.assign(new Error('Invalid movement report.'), { statusCode: 400 });
  return `SELECT v.VehicleID,v.ChasisNo,v.EngineNo,v.Color,v.AllocationType,model.ModelName,variant.VariantName,
   b.BookingID,b.BookingNo,b.DMSBookingNumber,b.Status,
   COALESCE(NULLIF(b.HistoricalCustomerName,''),party.PartyName,'') AS CustomerName,
   executive.EmployeeName AS SalespersonName,
   CONVERT(char(10),COALESCE(v.ReceivedAt,receipt.ActualAt),23) AS EventDate,
   CONVERT(char(19),COALESCE(v.ReceivedAt,receipt.ActualAt),126) AS EventAt,
   freight.FreightSlipID,freight.OriginalFileName AS FreightSlipFileName,receipt.ActorName AS ReceivedByName
   FROM dms_Vehicle v
   LEFT JOIN dms_VehicleVariant variant ON variant.VariantID=v.VariantID
   LEFT JOIN dms_VehicleModel model ON model.ModelID=variant.ModelID
   OUTER APPLY(SELECT TOP(1) sb.* FROM dms_SalesBookings sb
     WHERE sb.BookingID=v.CurrentBookingID OR (sb.AllocatedVehicleID=v.VehicleID AND sb.Status<>'Cancelled')
     ORDER BY CASE WHEN sb.BookingID=v.CurrentBookingID THEN 0 ELSE 1 END,sb.BookingID DESC) b
   LEFT JOIN gen_PartiesInfo party ON party.PartyID=b.PartyID
   LEFT JOIN gen_EmployeeInfo executive ON executive.EmployeeID=b.CreatedBy_SalesExecutiveID
   OUTER APPLY(SELECT TOP(1) ActualAt,ActorName,FreightSlipID FROM dms_VehicleReceiptEvents
     WHERE VehicleID=v.VehicleID AND ToStage='AtDealer' ORDER BY ReceiptEventID DESC) receipt
   OUTER APPLY(SELECT TOP(1) FreightSlipID,OriginalFileName FROM dms_VehicleFreightSlips
     WHERE VehicleID=v.VehicleID ORDER BY CASE WHEN FreightSlipID=receipt.FreightSlipID THEN 0 ELSE 1 END,FreightSlipID DESC) freight
   WHERE ${allocatedStockPositionSql('v')}='AtDealer' AND NOT ${vehicleDeliveryLockedSql('v')}
     AND COALESCE(v.ReceivedAt,receipt.ActualAt)>=@from AND COALESCE(v.ReceivedAt,receipt.ActualAt)<@until
     AND (@search='' OR v.ChasisNo LIKE @like ESCAPE '~' OR v.EngineNo LIKE @like ESCAPE '~'
       OR b.BookingNo LIKE @like ESCAPE '~' OR b.DMSBookingNumber LIKE @like ESCAPE '~'
       OR party.PartyName LIKE @like ESCAPE '~' OR b.HistoricalCustomerName LIKE @like ESCAPE '~')
   ORDER BY COALESCE(v.ReceivedAt,receipt.ActualAt),v.VehicleID`;
}
async function report(pool, kind, f) {
  const rows = (
    await pool
      .request()
      .input('from', sql.Date, f.from)
      .input('until', sql.Date, f.until)
      .input('search', sql.NVarChar(150), f.search)
      .input('like', sql.NVarChar(302), '%' + f.search.replace(/[~%_[\]]/g, '~$&') + '%')
      .query(queryFor(kind))
  ).recordset;
  return {
    rows,
    total: rows.length,
    from: f.from.toISOString().slice(0, 10),
    to: f.to.toISOString().slice(0, 10),
    kind,
    missingDocuments: rows.filter((r) =>
      kind === 'gi' ? !r.AcceptanceDocumentID : !r.FreightSlipID,
    ).length,
  };
}
module.exports = { filters, queryFor, report };
