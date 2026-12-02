const { sql, getPool } = require('../config/db');
const { parseActualDate } = require('./vehicleReceiptWorkflowService');
const { allocatedStockPositionSql } = require('./vehicleStockStatusFilter');
const { vehicleDeliveryLockedSql } = require('./vehicleDeliveryLockService');
const path = require('path');
const fail = (message, statusCode = 409) => {
  throw Object.assign(new Error(message), { statusCode });
};
function validateSwap(vehicle, body, files, now) {
  if (!vehicle) fail('Vehicle not found.', 404);
  if (vehicle.Status === 'Swapped') fail('This vehicle has already been swapped.');
  if (vehicle.IsDeliveryLocked) fail('A delivered vehicle cannot be swapped.', 423);
  if (vehicle.AllocationType !== 'OpenAllocation' || vehicle.RecordedStockPosition !== 'AtDealer')
    fail('Only Open Allocation vehicles currently At Dealership can be swapped.');
  if (vehicle.CurrentBookingID || vehicle.HasBooking)
    fail('This vehicle is assigned to a booking. Unallocate it before swapping.');
  if (
    !Array.isArray(files) ||
    !files.length ||
    files.length > 10 ||
    files.some((f) => !f.size || !f.path)
  )
    fail('Upload at least one non-empty supporting document (up to 10 files).', 400);
  const actualAt = parseActualDate(body.ActualMovementAt, 'swap', now);
  if (vehicle.ReceivedAt && actualAt < new Date(vehicle.ReceivedAt))
    fail('Swap date cannot be earlier than dealership arrival.', 400);
  if (
    body.Remarks !== undefined &&
    (typeof body.Remarks !== 'string' || body.Remarks.length > 1000)
  )
    fail('Remarks are limited to 1,000 characters.', 400);
  return { actualAt, remarks: (body.Remarks || '').trim() };
}
async function swapVehicle(vehicleId, body, files, user) {
  if (!Number.isSafeInteger(vehicleId) || vehicleId <= 0 || vehicleId > 2147483647) fail('Invalid vehicle.', 400);
  const pool = await getPool(),
    tx = new sql.Transaction(pool);
  await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const vehicle = (
      await new sql.Request(tx).input('id', sql.Int, vehicleId).query(`
      SELECT v.*,${allocatedStockPositionSql('v')} AS RecordedStockPosition,
        CAST(CASE WHEN ${vehicleDeliveryLockedSql('v')} THEN 1 ELSE 0 END AS BIT) IsDeliveryLocked,
        CAST(CASE WHEN EXISTS(SELECT 1 FROM dms_SalesBookings b WITH(UPDLOCK,HOLDLOCK) WHERE b.AllocatedVehicleID=v.VehicleID) THEN 1 ELSE 0 END AS BIT) HasBooking
      FROM dms_Vehicle v WITH(UPDLOCK,HOLDLOCK) WHERE v.VehicleID=@id`)
    ).recordset[0];
    const plan = validateSwap(vehicle, body, files);
    const swap = (
      await new sql.Request(tx)
        .input('vid', sql.Int, vehicleId)
        .input('at', sql.DateTime2, plan.actualAt)
        .input('remarks', sql.NVarChar(1000), plan.remarks)
        .input('uid', sql.Int, user?.userId || null)
        .input('actor', sql.NVarChar(100), user?.userName || 'system')
        .query(`INSERT dms_VehicleSwaps(VehicleID,SwappedAt,Remarks,ActorUserID,ActorName)
        OUTPUT INSERTED.SwapID VALUES(@vid,@at,@remarks,@uid,@actor)`)
    ).recordset[0];
    for (const file of files) {
      await new sql.Request(tx)
        .input('swap', sql.Int, swap.SwapID)
        .input('file', sql.NVarChar(500), 'uploads/sales/' + path.basename(file.path))
        .input('name', sql.NVarChar(255), file.originalname)
        .input('mime', sql.NVarChar(100), file.mimetype)
        .input('size', sql.BigInt, file.size)
        .query(
          'INSERT dms_VehicleSwapDocuments(SwapID,FilePath,OriginalFileName,MimeType,SizeBytes) VALUES(@swap,@file,@name,@mime,@size)',
        );
    }
    await new sql.Request(tx)
      .input('vid', sql.Int, vehicleId)
      .input('emp', sql.Int, user?.employeeId || null)
      .input('actor', sql.NVarChar(100), user?.userName || 'system')
      .query(`UPDATE dms_Vehicle SET Status='Swapped',UpdatedAt=GETDATE(),UpdatedByEmployeeID=@emp,UpdatedByName=@actor WHERE VehicleID=@vid;
        UPDATE dms_OpenAllocationLedger SET Status='Swapped' WHERE VehicleID=@vid AND Status='AtDealer';`);
    await tx.commit();
    return {
      SwapID: swap.SwapID,
      message:
        'Vehicle marked Swapped and removed from active stock. No accounting entries changed.',
    };
  } catch (e) {
    try {
      await tx.rollback();
    } catch {}
    throw e;
  }
}
module.exports = { validateSwap, swapVehicle };
