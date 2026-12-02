const { sql, getPool } = require('../config/db');
const { vehicleDeliveryLockedSql, DELIVERY_LOCK_MESSAGE } = require('./vehicleDeliveryLockService');
const { allocatedStockPositionSql } = require('./vehicleStockStatusFilter');
const fail = (message, statusCode = 409) => {
  throw Object.assign(new Error(message), { statusCode });
};
function parseActualDate(value, label, now = new Date()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value))
    fail(`Enter the actual ${label} date and time.`, 400);
  const text = value.length === 16 ? value + ':00' : value;
  const date = new Date(text + 'Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== text)
    fail(`Invalid ${label} date and time.`, 400);
  // SQL stores Pakistan wall-clock time; the driver returns it with a UTC tag.
  if (date.getTime() > now.getTime() + 5 * 3600000)
    fail(`${label} date and time cannot be in the future.`, 400);
  return date;
}
function planReceipt(vehicle, body, now) {
  if (vehicle.Status === 'Swapped') fail('Swapped vehicles cannot be edited or restocked.', 423);
  if (vehicle.IsDeliveryLocked) fail(DELIVERY_LOCK_MESSAGE, 423);
  if (
    ['ReceivedAt', 'ReceiptStage', 'CurrentBookingID', 'SoldDeliveredAt'].some(
      (k) => body[k] !== undefined,
    )
  )
    fail('Use the receipt stages or booking allocation workflow to change these fields.', 400);
  const target = body.Status ?? vehicle.Status;
  const from = vehicle.RecordedStockPosition || vehicle.ReceiptStage || vehicle.Status;
  if (target === vehicle.Status || target === from) {
    if (body.ActualMovementAt || body.InTransitAt)
      fail('A movement date requires a new receipt stage.', 400);
    return null;
  }
  if (
    !(
      (from === 'AtMaster' && target === 'InTransit') ||
      (from === 'InTransit' && target === 'AtDealer')
    )
  )
    fail('Follow At Master -> In Transit -> At Dealer. Delivery is set by the gate pass.');
  if (body.InTransitAt !== undefined && (target !== 'AtDealer' || vehicle.InTransitAt))
    fail('The saved in-transit date cannot be overwritten.', 400);
  if (vehicle.AllocationType !== 'OpenAllocation' && !vehicle.CurrentBookingID)
    fail('Allocate this booked chassis to its booking before recording transit or arrival.');
  const actualAt = parseActualDate(
    body.ActualMovementAt,
    target === 'InTransit' ? 'in-transit' : 'at-dealer arrival',
    now,
  );
  const transitAt =
    target === 'InTransit'
      ? actualAt
      : vehicle.InTransitAt
        ? new Date(vehicle.InTransitAt)
        : parseActualDate(body.InTransitAt, 'earlier in-transit', now);
  if (target === 'AtDealer' && actualAt < transitAt)
    fail('Arrival cannot be earlier than the in-transit date.', 400);
  return { from, target, actualAt, transitAt };
}
async function updateVehicleReceipt(vehicleId, body, user) {
  if (!Number.isSafeInteger(vehicleId) || vehicleId <= 0) fail('Invalid vehicle.', 400);
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const vehicle = (
      await new sql.Request(tx).input('id', sql.Int, vehicleId).query(`
      SELECT v.*,${allocatedStockPositionSql('v')} AS RecordedStockPosition,
        CAST(CASE WHEN ${vehicleDeliveryLockedSql('v')} THEN 1 ELSE 0 END AS BIT) IsDeliveryLocked
      FROM dms_Vehicle v WITH(UPDLOCK,HOLDLOCK) WHERE v.VehicleID=@id`)
    ).recordset[0];
    if (!vehicle) fail('Vehicle not found.', 404);
    const movement = planReceipt(vehicle, body);
    if (movement && vehicle.CurrentBookingID) {
      const booking = (
        await new sql.Request(tx)
          .input('bid', sql.Int, vehicle.CurrentBookingID)
          .query(
            'SELECT BookingID,AllocatedVehicleID,Status FROM dms_SalesBookings WITH(UPDLOCK,HOLDLOCK) WHERE BookingID=@bid',
          )
      ).recordset[0];
      if (
        !booking ||
        booking.AllocatedVehicleID !== vehicleId ||
        ['Cancelled', 'Closed', 'Delivered', 'GatePassIssued'].includes(booking.Status)
      )
        fail('The linked booking has changed. Refresh and check its vehicle allocation.');
    }
    const freightSlipId = movement?.target === 'AtDealer' ? await require('./vehicleFreightSlipService').requireFreightSlip(tx,vehicleId,body.FreightSlipID) : null;
    const request = new sql.Request(tx)
      .input('id', sql.Int, vehicleId)
      .input('emp', sql.Int, user?.employeeId || null)
      .input('actor', sql.NVarChar(100), user?.userName || 'system');
    const sets = ['UpdatedAt=GETDATE()', 'UpdatedByEmployeeID=@emp', 'UpdatedByName=@actor'];
    if (body.Color !== undefined) {
      request.input('color', sql.NVarChar(50), body.Color);
      sets.push('Color=@color');
    }
    if (body.ManufactureYear !== undefined) {
      request.input('year', sql.Int, body.ManufactureYear || null);
      sets.push('ManufactureYear=@year');
    }
    if (body.Location !== undefined) {
      request.input('location', sql.NVarChar(100), body.Location);
      sets.push('Location=@location');
    }
    if (movement) {
      request
        .input('stage', sql.NVarChar(20), movement.target)
        .input('actual', sql.DateTime2, movement.actualAt)
        .input('transit', sql.DateTime2, movement.transitAt);
      sets.push('Status=@stage', 'ReceiptStage=@stage', 'InTransitAt=@transit');
      if (movement.target === 'AtDealer')
        sets.push('ReceivedAt=@actual', 'ReceivedByEmployeeID=@emp');
    }
    if (sets.length === 3) fail('Nothing to update.', 400);
    const out = await request.query(
      `DECLARE @updated TABLE(VehicleID INT); UPDATE v SET ${sets.join(', ')} OUTPUT INSERTED.VehicleID INTO @updated FROM dms_Vehicle v WHERE v.VehicleID=@id AND NOT ${vehicleDeliveryLockedSql('v')}; SELECT VehicleID FROM @updated;`,
    );
    if (!out.recordset.length)
      fail('Vehicle changed or was delivered. Refresh before editing.', 423);
    if (movement) {
      await new sql.Request(tx)
        .input('vid', sql.Int, vehicleId)
        .input('bid', sql.Int, vehicle.CurrentBookingID || null)
        .input('from', sql.NVarChar(20), movement.from)
        .input('to', sql.NVarChar(20), movement.target)
        .input('actual', sql.DateTime2, movement.actualAt)
        .input('freight', sql.Int, freightSlipId)
        .input('uid', sql.Int, user?.userId || null)
        .input('actor', sql.NVarChar(100), user?.userName || 'system')
        .query(
          'INSERT dms_VehicleReceiptEvents(VehicleID,BookingID,FromStage,ToStage,ActualAt,ActorUserID,ActorName,FreightSlipID) VALUES(@vid,@bid,@from,@to,@actual,@uid,@actor,@freight)',
        );
      if (vehicle.AllocationType === 'OpenAllocation' && movement.target === 'AtDealer')
        await new sql.Request(tx)
          .input('id', sql.Int, vehicleId)
          .input('date', sql.DateTime2, movement.actualAt)
          .query(
            "UPDATE dms_OpenAllocationLedger SET PhysicalArrivalAt=@date,Status='AtDealer' WHERE VehicleID=@id AND Status NOT IN('Sold','Returned')",
          );
    }
    await tx.commit();
    return { message: 'Updated', ReceiptStage: movement?.target || vehicle.RecordedStockPosition };
  } catch (error) {
    try {
      await tx.rollback();
    } catch {}
    throw error;
  }
}
module.exports = { parseActualDate, planReceipt, updateVehicleReceipt };
