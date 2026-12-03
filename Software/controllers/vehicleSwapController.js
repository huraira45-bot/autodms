const fs = require('fs');
const path = require('path');
const { sql, getPool } = require('../config/db');
const { UPLOAD_DIR } = require('../middleware/salesUpload');
const { swapVehicle, restoreVehicleSwap } = require('../services/vehicleSwapService');
const { filters } = require('../services/vehicleMovementReportsService');
exports.create = async (req, res) => {
  try {
    res
      .status(201)
      .json(await swapVehicle(Number(req.params.id), req.body || {}, req.files || [], req.user));
  } catch (e) {
    await Promise.allSettled((req.files || []).map((f) => fs.promises.unlink(f.path)));
    res
      .status(
        e.statusCode || (e.number === 1205 || e.number === 2627 || e.number === 51068 ? 409 : 500),
      )
      .json({ error: e.message });
  }
};
exports.restore = async (req, res) => {
  try {
    res.json(await restoreVehicleSwap(Number(req.params.swapId), req.body || {}, req.user));
  } catch (e) {
    res
      .status(e.statusCode || ([1205, 2601, 2627, 51068].includes(e.number) ? 409 : 500))
      .json({ error: e.message });
  }
};
exports.report = async (req, res) => {
  let f;
  try {
    f = filters(req.query);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  try {
    const pool = await getPool();
    const result = await pool
      .request()
      .input('from', sql.Date, f.from)
      .input('until', sql.Date, f.until)
      .input('search', sql.NVarChar(302), '%' + f.search.replace(/[~%_[]/g, '~$&') + '%')
      .query(`SELECT s.SwapID,s.VehicleID,CONVERT(char(19),s.SwappedAt,126) SwappedAt,s.Remarks,s.ActorName,s.RecordedAtUtc,s.RestoredAtUtc,s.RestoreReason,s.RestoredByName,
        CONVERT(char(19),DATEADD(hour,5,s.RestoredAtUtc),126) RestoredAt, v.Status VehicleStatus,
        v.ChasisNo,v.EngineNo,v.Color,v.InTransitAt,v.ReceivedAt,m.ModelName,vr.VariantName,
        d.DocumentID,d.OriginalFileName
        FROM dms_VehicleSwaps s JOIN dms_Vehicle v ON v.VehicleID=s.VehicleID
        JOIN dms_VehicleVariant vr ON vr.VariantID=v.VariantID JOIN dms_VehicleModel m ON m.ModelID=vr.ModelID
        JOIN dms_VehicleSwapDocuments d ON d.SwapID=s.SwapID
        WHERE s.SwappedAt>=@from AND s.SwappedAt<@until
          AND (v.ChasisNo LIKE @search ESCAPE '~' OR v.EngineNo LIKE @search ESCAPE '~'
            OR vr.VariantName LIKE @search ESCAPE '~' OR m.ModelName LIKE @search ESCAPE '~')
        ORDER BY s.SwappedAt DESC,s.SwapID,d.DocumentID`);
    const grouped = new Map();
    for (const row of result.recordset) {
      if (!grouped.has(row.SwapID)) {
        const vehicle = { ...row };
        delete vehicle.DocumentID;
        delete vehicle.OriginalFileName;
        grouped.set(row.SwapID, { ...vehicle, documents: [] });
      }
      grouped
        .get(row.SwapID)
        .documents.push({ DocumentID: row.DocumentID, OriginalFileName: row.OriginalFileName });
    }
    res.json({
      rows: [...grouped.values()],
      total: grouped.size,
      from: f.from.toISOString().slice(0, 10),
      to: f.to.toISOString().slice(0, 10),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
exports.download = async (req, res) => {
  try {
    const swap = Number(req.params.swapId),
      doc = Number(req.params.documentId);
    if (![swap, doc].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647))
      return res.status(400).json({ error: 'Invalid swap document.' });
    const pool = await getPool();
    const row = (
      await pool
        .request()
        .input('swap', sql.Int, swap)
        .input('doc', sql.Int, doc)
        .query(
          'SELECT FilePath,OriginalFileName FROM dms_VehicleSwapDocuments WHERE SwapID=@swap AND DocumentID=@doc',
        )
    ).recordset[0];
    if (!row) return res.status(404).json({ error: 'Supporting document not found.' });
    const file = path.resolve(__dirname, '..', row.FilePath);
    if (!file.startsWith(path.resolve(UPLOAD_DIR) + path.sep))
      return res.status(400).json({ error: 'Invalid document path.' });
    res.download(file, row.OriginalFileName, (e) => {
      if (e && !res.headersSent) res.status(404).json({ error: 'Document file is unavailable.' });
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
