const { sql, getPool } = require('../config/db');
const { parseActualDate } = require('./vehicleReceiptWorkflowService');
const docs = require('../controllers/salesDocumentController');
const fail = (message, statusCode = 400) => {
  throw Object.assign(new Error(message), { statusCode });
};
function validateTransitCreation(body) {
  for (const field of ['ChasisNo', 'EngineNo'])
    if (typeof body[field] !== 'string' || !body[field].trim() || body[field].trim().length > 50)
      fail(field + ' must contain 1 to 50 characters.');
  const type = body.AllocationType || 'Booked';
  if (!['Booked', 'OpenAllocation'].includes(type)) fail('Invalid allocation type.');
  if (body.Status && body.Status !== 'InTransit')
    fail('New chassis start In Transit; record arrival later.');
  const variant = Number(body.VariantID);
  if (!Number.isSafeInteger(variant) || variant <= 0) fail('Select a vehicle variant.');
  const booking = body.BookingID == null || body.BookingID === '' ? null : Number(body.BookingID);
  if (
    (type === 'Booked' && !booking) ||
    (booking !== null && (!Number.isSafeInteger(booking) || booking <= 0))
  )
    fail('Select the relevant booking for this booked chassis.');
  const actualAt = parseActualDate(body.ActualMovementAt, 'in-transit');
  return { type, variant, booking, actualAt };
}
// This trusted service option is used by an owner-authorized import only.
// HTTP handlers do not pass request fields into this option.
async function createTransitVehicle(body, user, { allocationDocumentExceptionReason } = {}) {
  const plan = validateTransitCreation(body);
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    let booking = null;
    let missingAllocationDocuments = [];
    if (plan.booking) {
      booking = (
        await new sql.Request(tx)
          .input('id', sql.Int, plan.booking)
          .query(
            `SELECT b.BookingID,b.Status,b.IsHistorical,b.IsExtremeHistorical,b.AllocatedVehicleID,b.VehicleVariantID,b.AmountPaidToDate,v.MinimumBookingAmount FROM dms_SalesBookings b WITH(UPDLOCK,HOLDLOCK) JOIN dms_VehicleVariant v ON v.VariantID=b.VehicleVariantID WHERE b.BookingID=@id`,
          )
      ).recordset[0];
      if (!booking) fail('Booking not found.', 404);
      if (booking.IsExtremeHistorical)
        fail(
          'Extreme historical bookings are plain records and cannot receive a physical chassis.',
          409,
        );
      if (booking.AllocatedVehicleID) fail('This booking already has an allocated chassis.', 409);
      if (
        !(
          ['BookingConfirmed', 'PendingPayment', 'MasterInvoicePending'].includes(booking.Status) ||
          (booking.IsHistorical && booking.Status === 'PendingBookingPayment')
        )
      )
        fail('This booking is not ready for allocation.', 409);
      if (booking.VehicleVariantID !== plan.variant)
        fail('The vehicle variant does not match the selected booking.', 409);
      const minimum = Number(booking.MinimumBookingAmount) || 0,
        paid = Number(booking.AmountPaidToDate) || 0;
      if ((minimum > 0 && paid < minimum) || (minimum <= 0 && paid <= 0))
        fail('The required booking payment must be received before allocation.', 412);
      const missing = await docs.missingRequiredDocs(
        tx,
        plan.booking,
        plan.type === 'OpenAllocation' ? ['CNIC'] : ['PBO', 'CNIC'],
      );
      missingAllocationDocuments = missing;
      const approvedException = typeof allocationDocumentExceptionReason === 'string' && allocationDocumentExceptionReason.trim().length >= 10 && allocationDocumentExceptionReason.length <= 250;
      if (missing.length && !approvedException)
        fail(
          'Upload required booking documents before allocation: ' + missing.join(', ') + '.',
          412,
        );
    }
    const result = await new sql.Request(tx)
      .input('variant', sql.Int, plan.variant)
      .input('chassis', sql.NVarChar(50), body.ChasisNo.trim())
      .input('engine', sql.NVarChar(50), body.EngineNo.trim())
      .input('color', sql.NVarChar(50), body.Color || null)
      .input('year', sql.Int, body.ManufactureYear || null)
      .input('type', sql.NVarChar(20), plan.type)
      .input('location', sql.NVarChar(100), body.Location || null)
      .input('bid', sql.Int, plan.booking)
      .input('actual', sql.DateTime2, plan.actualAt)
      .input('emp', sql.Int, user?.employeeId || null)
      .input('name', sql.NVarChar(100), user?.userName || 'system')
      .query(
        `DECLARE @created TABLE(VehicleID INT); INSERT dms_Vehicle(VariantID,ChasisNo,EngineNo,Color,ManufactureYear,AllocationType,Status,Location,CurrentBookingID,ReceiptStage,InTransitAt,CreatedByEmployeeID,CreatedByName) OUTPUT INSERTED.VehicleID INTO @created VALUES(@variant,@chassis,@engine,@color,@year,@type,'InTransit',@location,@bid,'InTransit',@actual,@emp,@name); SELECT VehicleID FROM @created;`,
      );
    const id = result.recordset[0].VehicleID;
    if (plan.type === 'OpenAllocation')
      await new sql.Request(tx)
        .input('id', sql.Int, id)
        .input('emp', sql.Int, user?.employeeId || null)
        .input('name', sql.NVarChar(100), user?.userName || 'system')
        .query(
          'INSERT dms_OpenAllocationLedger(VehicleID,AllocatedToUsAt,CreatedByEmployeeID,CreatedByName) VALUES(@id,GETDATE(),@emp,@name)',
        );
    if (booking)
      await new sql.Request(tx)
        .input('id', sql.Int, booking.BookingID)
        .input('vid', sql.Int, id)
        .input('state', sql.NVarChar(30), booking.Status)
        .input('emp', sql.Int, user?.employeeId || null)
        .input('uid', sql.Int, user?.userId || null)
        .input('name', sql.NVarChar(100), user?.userName || 'system')
        .input(
          'old',
          sql.NVarChar(sql.MAX),
          JSON.stringify({ AllocatedVehicleID: null, Status: booking.Status }),
        )
        .input(
          'next',
          sql.NVarChar(sql.MAX),
          JSON.stringify({ AllocatedVehicleID: id, Status: 'Allocated' }),
        )
        .input(
          'reason',
          sql.NVarChar(500),
          'Chassis ' + body.ChasisNo.trim() + ' received In Transit and allocated to this booking.' +
          (missingAllocationDocuments.length ? ' Missing allocation documents: ' + missingAllocationDocuments.join(', ') + '. Owner exception: ' + allocationDocumentExceptionReason + '. Gate pass requires documents.' : ''),
        )
        .query(
          `UPDATE dms_SalesBookings SET AllocatedVehicleID=@vid,Status='Allocated',UpdatedAt=GETDATE(),UpdatedByEmployeeID=@emp,UpdatedByName=@name WHERE BookingID=@id AND AllocatedVehicleID IS NULL AND Status=@state; IF @@ROWCOUNT<>1 THROW 51064,'Booking allocation changed. Refresh and retry.',1; INSERT dms_BookingStateTransitions(BookingID,FromState,ToState,ActorEmployeeID,ActorName,Reason) VALUES(@id,@state,'Allocated',@emp,@name,@reason); INSERT dms_SalesAuditLog(BookingID,EntityType,EntityID,Action,OldValue,NewValue,ActorEmployeeID,ActorUserID,ActorName,Notes) VALUES(@id,'Booking',@id,'AllocateVehicle',@old,@next,@emp,@uid,@name,@reason);`,
        );
    await new sql.Request(tx)
      .input('vid', sql.Int, id)
      .input('bid', sql.Int, plan.booking)
      .input('actual', sql.DateTime2, plan.actualAt)
      .input('uid', sql.Int, user?.userId || null)
      .input('name', sql.NVarChar(100), user?.userName || 'system')
      .query(
        "INSERT dms_VehicleReceiptEvents(VehicleID,BookingID,FromStage,ToStage,ActualAt,ActorUserID,ActorName) VALUES(@vid,@bid,'Registered','InTransit',@actual,@uid,@name)",
      );
    await tx.commit();
    return { message: 'Chassis received In Transit', VehicleID: id, BookingID: plan.booking };
  } catch (error) {
    try {
      await tx.rollback();
    } catch {}
    throw error;
  }
}
module.exports = { validateTransitCreation, createTransitVehicle };
