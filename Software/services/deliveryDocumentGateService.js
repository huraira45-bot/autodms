const { sql } = require('../config/db');

// HOLDLOCK retains document rows/ranges through the gate-pass transaction,
// preventing a concurrent deletion from invalidating the final check.
async function deliveryDocumentGate(executor, bookingId, vehicleId) {
  const result = await executor
    .request()
    .input('booking', sql.Int, bookingId)
    .input('vehicle', sql.Int, vehicleId)
    .query(`SELECT AllocationType FROM dms_Vehicle WITH(HOLDLOCK) WHERE VehicleID=@vehicle;
      SELECT DISTINCT DocType FROM dms_SalesDocuments WITH(HOLDLOCK)
      WHERE BookingID=@booking AND DeletedAt IS NULL AND DocType IN('CNIC','PBO','VehicleDeliveryAcceptance')
        AND (DocType<>'VehicleDeliveryAcceptance' OR (NULLIF(LTRIM(RTRIM(FilePath)),'') IS NOT NULL AND SizeBytes>0));`);
  const vehicle = result.recordsets[0][0];
  if (!vehicle || !['Booked', 'OpenAllocation'].includes(vehicle.AllocationType))
    throw Object.assign(new Error('Allocated vehicle stock type cannot be verified.'), {
      statusCode: 409,
    });
  const required =
    vehicle.AllocationType === 'OpenAllocation'
      ? ['CNIC', 'VehicleDeliveryAcceptance']
      : ['CNIC', 'PBO', 'VehicleDeliveryAcceptance'];
  const present = new Set(result.recordsets[1].map((row) => row.DocType));
  const missing = required.filter((type) => !present.has(type));
  return {
    required,
    missing,
    message: missing.length
      ? `Required documents missing: ${missing.map((type) => (type === 'VehicleDeliveryAcceptance' ? 'Vehicle Delivery Acceptance Certificate' : type)).join(', ')}. Upload them before issuing the gate pass.`
      : null,
  };
}
module.exports = { deliveryDocumentGate };
