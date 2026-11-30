const { allocatedStockPositionSql } = require('./vehicleStockStatusFilter');
const { sql } = require('../config/db');

const DELIVERY_LOCK_MESSAGE = 'This vehicle has been delivered. Editing, deletion and reallocation are locked.';
// SQL arguments are application-owned expressions, never request text.
function vehicleDeliveryLockedSql(alias = 'v') {
    return `(EXISTS (
        SELECT 1 FROM dms_SalesBookings deliveredBooking
        WHERE (deliveredBooking.AllocatedVehicleID=${alias}.VehicleID OR deliveredBooking.BookingID=${alias}.CurrentBookingID)
          AND (${alias}.Status IN ('Delivered','Sold') OR ${alias}.SoldDeliveredAt IS NOT NULL
              OR deliveredBooking.DeliveredAt IS NOT NULL OR deliveredBooking.GatePassIssuedAt IS NOT NULL OR EXISTS (
                  SELECT 1 FROM dms_GatePasses pass WHERE pass.DocType='BOOKING' AND pass.DocID=deliveredBooking.BookingID
                AND NOT EXISTS(SELECT 1 FROM dms_BookingDeliveryReopens reopened
                    WHERE reopened.BookingID=pass.DocID AND reopened.GatePassID=pass.GatePassID
                      AND reopened.CompletedAtUtc IS NOT NULL AND pass.RevokedAt IS NOT NULL))))
        OR EXISTS (SELECT 1 FROM dms_GatePasses chassisPass
            JOIN dms_SalesBookings passBooking ON passBooking.BookingID=chassisPass.DocID
            WHERE chassisPass.DocType='BOOKING' AND chassisPass.VehicleChassis=${alias}.ChasisNo
              AND NOT EXISTS(SELECT 1 FROM dms_BookingDeliveryReopens reopened
                  WHERE reopened.GatePassID=chassisPass.GatePassID AND reopened.BookingID=chassisPass.DocID
                    AND reopened.VehicleID=${alias}.VehicleID AND reopened.CompletedAtUtc IS NOT NULL AND chassisPass.RevokedAt IS NOT NULL))
        OR EXISTS (SELECT 1 FROM dms_VehicleInventoryLedger deliveryHistory
            JOIN dms_SalesBookings historyBooking ON historyBooking.BookingID=deliveryHistory.BookingID
            WHERE deliveryHistory.VehicleID=${alias}.VehicleID
              AND NOT EXISTS(SELECT 1 FROM dms_BookingDeliveryReopens reopened
                  WHERE reopened.VehicleID=deliveryHistory.VehicleID AND reopened.BookingID=deliveryHistory.BookingID
                    AND reopened.CompletedAtUtc IS NOT NULL AND deliveryHistory.MovementID<=reopened.LastDeliveryMovementID)
              AND NOT EXISTS (SELECT 1 FROM dms_DeliveredChassisCorrections corrected
                  WHERE corrected.OldVehicleID=deliveryHistory.VehicleID AND corrected.BookingID=deliveryHistory.BookingID
                    AND corrected.CompletedAtUtc IS NOT NULL
                    AND deliveryHistory.MovementID<=corrected.LastOldDeliveryMovementID)
              AND (deliveryHistory.EntryType='Delivered' OR
                  (deliveryHistory.EntryType='Opening' AND deliveryHistory.ToStatus IN ('Delivered','Sold')))))`;
}
const fail = (message, statusCode = 423) => { throw Object.assign(new Error(message), { statusCode }); };

async function markVehicleDelivered(tx, { vehicleId, bookingId, user }) {
    const row = (await new sql.Request(tx).input('vid', sql.Int, vehicleId)
        .query(`SELECT v.VehicleID,v.Status,v.CurrentBookingID,v.SoldDeliveredAt,${allocatedStockPositionSql('v')} AS RecordedStockPosition FROM dms_Vehicle v WITH (UPDLOCK,HOLDLOCK) WHERE VehicleID=@vid`)).recordset[0];
    if (!row) fail('Allocated vehicle not found.', 409);
    if (row.CurrentBookingID && row.CurrentBookingID !== bookingId) fail('The vehicle now belongs to another booking.', 409);
    if (row.Status === 'Delivered' && row.CurrentBookingID === bookingId) return;
    if (['Delivered','Sold'].includes(row.Status) || row.SoldDeliveredAt) fail(DELIVERY_LOCK_MESSAGE);
    if (row.Status === 'Returned') fail('A returned vehicle cannot be delivered.', 409);
    if (row.CurrentBookingID !== bookingId) fail('The chassis must be allocated to this booking before delivery.',409);
    if ((row.RecordedStockPosition || row.Status) !== 'AtDealer') fail('Record the actual At Dealer arrival before issuing the gate pass.',409);
    await new sql.Request(tx).input('vid', sql.Int, vehicleId).input('bid', sql.Int, bookingId)
        .input('by', sql.Int, user?.employeeId || null).input('name', sql.NVarChar(100), user?.userName || 'system')
        .query(`IF NOT EXISTS (SELECT 1 FROM dms_GatePasses WHERE DocType='BOOKING' AND DocID=@bid)
                    THROW 51063,'A gate pass must exist before the vehicle is delivered.',1;
                UPDATE dms_Vehicle SET Status='Delivered',SoldDeliveredAt=COALESCE(SoldDeliveredAt,GETDATE()),
                    CurrentBookingID=@bid,UpdatedAt=GETDATE(),UpdatedByEmployeeID=@by,UpdatedByName=@name
                WHERE VehicleID=@vid;
                UPDATE dms_OpenAllocationLedger SET Status='Sold',SoldAt=COALESCE(SoldAt,GETDATE()),SoldToBookingID=@bid
                WHERE VehicleID=@vid AND Status='AtDealer';`);
}
module.exports = { vehicleDeliveryLockedSql, markVehicleDelivered, DELIVERY_LOCK_MESSAGE };
