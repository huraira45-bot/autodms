const { sql } = require('../config/db');
async function requireFreightSlip(tx, vehicleId, slipId) {
  const id = slipId == null || slipId === '' ? null : Number(slipId);
  if (id !== null && (!Number.isSafeInteger(id) || id <= 0))
    throw Object.assign(new Error('Select a valid freight slip.'), { statusCode: 400 });
  const result = await new sql.Request(tx)
    .input('vehicle', sql.Int, vehicleId)
    .input('slip', sql.Int, id)
    .query(`SELECT TOP(1) FreightSlipID FROM dms_VehicleFreightSlips WITH(HOLDLOCK)
            WHERE VehicleID=@vehicle AND (@slip IS NULL OR FreightSlipID=@slip)
            AND NULLIF(LTRIM(RTRIM(FilePath)),'') IS NOT NULL AND SizeBytes>0 ORDER BY FreightSlipID DESC`);
  if (!result.recordset[0])
    throw Object.assign(
      new Error('Upload a freight slip for this chassis before marking it At Dealership.'),
      { statusCode: 412 },
    );
  return result.recordset[0].FreightSlipID;
}
module.exports = { requireFreightSlip };
