const { sql, getPool } = require('../config/db');
exports.save = async (req, res) => {
  if (req.user?.groupId !== 1 && !req.user?.modules?.includes('finalize'))
    return res.status(403).json({ error: 'Finalize permission required.' });
  const id = Number(req.params.id),
    value = req.body?.VehicleColor;
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647)
    return res.status(400).json({ error: 'Invalid job card.' });
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 100)
    return res
      .status(422)
      .json({
        error: 'Enter the vehicle colour (up to 100 characters).',
        code: 'vehicle_colour_required',
      });
  try {
    const pool = await getPool();
    const r = await pool
      .request()
      .input('id', sql.Int, id)
      .input('colour', sql.NVarChar(100), value.trim()).query(`
  DECLARE @saved TABLE(JobCardId int,VehicleColor nvarchar(100));
  UPDATE Addata_JobCardInfo SET VehicleColor=@colour
  OUTPUT INSERTED.JobCardId,INSERTED.VehicleColor INTO @saved
  WHERE JobCardId=@id AND ISNULL(IsFinalized,0)=0;
  SELECT * FROM @saved;`);
    if (!r.recordset.length) {
      const state = await pool
        .request()
        .input('id', sql.Int, id)
        .query('SELECT IsFinalized FROM Addata_JobCardInfo WHERE JobCardId=@id');
      return res
        .status(state.recordset.length ? 423 : 404)
        .json({
          error: state.recordset.length
            ? 'Job card is finalized. Request unfinalization before changing its colour.'
            : 'Job card not found.',
        });
    }
    return res.json({ ...r.recordset[0], message: 'Vehicle colour saved.' });
  } catch (error) {
    console.error('saveJobCardColour:', error);
    return res.status(500).json({ error: 'Could not save vehicle colour. Please try again.' });
  }
};
