const assert = require('node:assert/strict');
const { sql } = require('../config/db');
const { captureVoucherSnapshot, recordVoucherEdit } = require('./voucherEditHistoryService');
const KINDS = {
  BOOKING_SERVICE_RECEIPT: 'Receipt',
  BOOKING_SERVICE_ALLOCATION: 'Allocation',
  BOOKING_SERVICE_PAYMENT: 'Payment',
};
const clean = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ');
function serviceNarration(service, kind, context) {
  if (!context?.BookingNo)
    throw new Error('Booking reference is missing for this service voucher.');
  return `${service.ServiceType} ${kind.toLowerCase()} / Customer: ${clean(context.CustomerName) || 'not recorded'} / Variant: ${clean(context.VariantName) || 'not recorded'} / Chassis: ${clean(context.ChasisNo) || 'not allocated'} / Booking: ${clean(context.BookingNo)} / Service #${service.ServiceID}`;
}
async function loadServiceNarration(tx, service, kind) {
  const context = (
    await new sql.Request(tx)
      .input('id', sql.Int, service.BookingID)
      .input('party', sql.Int, service.PartyID || null).query(`
   SELECT b.BookingNo,COALESCE(NULLIF(b.HistoricalCustomerName,''),p.PartyName) CustomerName,veh.ChasisNo,variant.VariantName
   FROM dms_SalesBookings b LEFT JOIN gen_PartiesInfo p ON p.PartyID=COALESCE(@party,b.PartyID)
   LEFT JOIN dms_Vehicle veh ON veh.VehicleID=b.AllocatedVehicleID
   LEFT JOIN dms_VehicleVariant variant ON variant.VariantID=b.VehicleVariantID WHERE b.BookingID=@id`)
  ).recordset[0];
  return serviceNarration(service, kind, context);
}
function financialSnapshot(snapshot) {
  const { Remarks, ...header } = snapshot.Header;
  void Remarks;
  return {
    Header: header,
    Lines: snapshot.Lines.map((line) => {
      const { Narration, ...rest } = line;
      void Narration;
      return rest;
    }),
    Charity: snapshot.Charity,
  };
}
async function previewNarration(tx, voucherId, lock = false) {
  const before = await captureVoucherSnapshot(tx, voucherId, lock),
    h = before.Header;
  if (!KINDS[h.SourceDocType] || h.ReversesVoucherID || !['Draft', 'Posted'].includes(h.Status))
    throw new Error('Only original Draft or Posted booking-service vouchers can be refreshed.');
  const service = (
    await new sql.Request(tx).input('id', sql.Int, h.SourceDocID)
      .query(`SELECT s.ServiceID,s.ServiceType,s.BookingID,
   (SELECT TOP 1 x.PartyID FROM dms_BookingServiceVoucherLines x WHERE x.VoucherID=s.ReceiptVoucherID AND x.PartyID IS NOT NULL) PartyID
   FROM dms_BookingServices s WHERE s.ServiceID=@id`)
  ).recordset[0];
  if (!service) throw new Error('The source booking service was not found.');
  const narration = await loadServiceNarration(tx, service, KINDS[h.SourceDocType]);
  return {
    before,
    narration,
    changed: h.Remarks !== narration || before.Lines.some((l) => l.Narration !== narration),
  };
}
async function refreshNarration(tx, voucherId, user, reason) {
  const { before, narration, changed } = await previewNarration(tx, voucherId, true);
  if (!changed) return { VoucherID: voucherId, VoucherNo: before.Header.VoucherNo, changed: false };
  await new sql.Request(tx)
    .input('id', sql.Int, voucherId)
    .input('n', sql.NVarChar(sql.MAX), narration)
    .query('UPDATE data_FinanceVoucherInfo SET Remarks=@n WHERE VoucherID=@id');
  await new sql.Request(tx)
    .input('id', sql.Int, voucherId)
    .input('n', sql.NVarChar(sql.MAX), narration)
    .query('UPDATE data_FinanceVoucherDetail SET Narration=@n WHERE VoucherID=@id');
  const after = await captureVoucherSnapshot(tx, voucherId);
  assert.deepEqual(
    financialSnapshot(after),
    financialSnapshot(before),
    'Narration correction changed financial data; transaction must be rolled back.',
  );
  await recordVoucherEdit(
    tx,
    { user, body: { Reason: reason } },
    'SERVICE_NARRATION',
    before,
    after,
  );
  return {
    VoucherID: voucherId,
    VoucherNo: before.Header.VoucherNo,
    Status: after.Header.Status,
    changed: true,
    narration,
    before,
    after,
  };
}
module.exports = {
  serviceNarration,
  loadServiceNarration,
  previewNarration,
  refreshNarration,
  financialSnapshot,
};
