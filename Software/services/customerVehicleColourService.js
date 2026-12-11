const { sql } = require('../config/db');
const clean = (column) => `UPPER(LTRIM(RTRIM(ISNULL(${column},''))))`;
// Match the same owner and chassis. Registration is only a fallback when
// one chassis is missing and engine numbers do not conflict. Never overwrite a saved job-card colour or final invoice.
const match = (job = 'j', vehicle = 'v') =>
  `(${clean(job + '.ChasisNo')}<>'' AND ${clean(job + '.ChasisNo')}=${clean(vehicle + '.ChasisNo')}) OR ((${clean(job + '.ChasisNo')}='' OR ${clean(vehicle + '.ChasisNo')}='') AND ${clean(job + '.VehicleRegNo')}<>'' AND ${clean(job + '.VehicleRegNo')}=${clean(vehicle + '.RegistrationNo')} AND (${clean(job + '.EngineNo')}='' OR ${clean(vehicle + '.EngineNo')}='' OR ${clean(job + '.EngineNo')}=${clean(vehicle + '.EngineNo')}))`;
async function fillOpenJobCardColours(tx, vehicleId, customerId) {
  const result = await new sql.Request(tx)
    .input('vid', sql.Int, vehicleId)
    .input('owner', sql.Int, customerId).query(`
  DECLARE @changed TABLE(JobCardId int,PreviousColour nvarchar(100),VehicleColor nvarchar(100));
  UPDATE j SET VehicleColor=LTRIM(RTRIM(v.VehicleColor))
  OUTPUT INSERTED.JobCardId,DELETED.VehicleColor,INSERTED.VehicleColor INTO @changed
  FROM Addata_JobCardInfo j WITH(UPDLOCK)
  JOIN WorkshopVehicles v WITH(HOLDLOCK) ON v.VehicleID=@vid AND v.EndUserID=@owner AND j.EndUserID=v.EndUserID
  WHERE ISNULL(j.IsFinalized,0)=0 AND NULLIF(LTRIM(RTRIM(j.VehicleColor)),'') IS NULL
   AND NULLIF(LTRIM(RTRIM(v.VehicleColor)),'') IS NOT NULL AND (${match()})
   AND NOT EXISTS(SELECT 1 FROM WorkshopVehicles other WITH(HOLDLOCK)
     WHERE other.EndUserID=v.EndUserID AND other.VehicleID<>v.VehicleID AND (${match('j', 'other')}));
  SELECT * FROM @changed ORDER BY JobCardId;`);
  return result.recordset;
}
module.exports = { fillOpenJobCardColours, customerVehicleMatchSql: match };
