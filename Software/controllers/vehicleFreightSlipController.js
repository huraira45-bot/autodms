const { sql, getPool } = require('../config/db');
const fs = require('fs'),
  path = require('path');
const { UPLOAD_DIR } = require('../middleware/salesUpload');
const validId = (value) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0)
    throw Object.assign(new Error('Invalid vehicle or freight slip.'), { statusCode: 400 });
  return id;
};
exports.list = async (req, res) => {
  try {
    const pool = await getPool();
    const r = await pool
      .request()
      .input('id', sql.Int, validId(req.params.id))
      .query(
        `SELECT FreightSlipID,VehicleID,OriginalFileName,MimeType,SizeBytes,UploadedAt,UploadedByName FROM dms_VehicleFreightSlips WHERE VehicleID=@id ORDER BY FreightSlipID DESC`,
      );
    res.json(r.recordset);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
};
exports.upload = async (req, res) => {
  const discard = () => {
    if (req.file?.path) fs.unlink(req.file.path, () => {});
  };
  try {
    const id = validId(req.params.id);
    if (!req.file || !req.file.size) {
      discard();
      return res.status(400).json({ error: 'Upload a non-empty freight slip (PDF or image).' });
    }
    const pool = await getPool();
    const vehicle = (
      await pool
        .request()
        .input('id', sql.Int, id)
        .query('SELECT VehicleID FROM dms_Vehicle WHERE VehicleID=@id')
    ).recordset[0];
    if (!vehicle) {
      discard();
      return res.status(404).json({ error: 'Vehicle not found.' });
    }
    const r = await pool
      .request()
      .input('id', sql.Int, id)
      .input('file', sql.NVarChar(500), 'uploads/sales/' + path.basename(req.file.path))
      .input('name', sql.NVarChar(255), req.file.originalname)
      .input('mime', sql.NVarChar(100), req.file.mimetype)
      .input('size', sql.BigInt, req.file.size)
      .input('by', sql.Int, req.user?.userId || null)
      .input('user', sql.NVarChar(100), req.user?.userName || '')
      .query(`INSERT dms_VehicleFreightSlips(VehicleID,FilePath,OriginalFileName,MimeType,SizeBytes,UploadedByUserID,UploadedByName)
    OUTPUT INSERTED.FreightSlipID VALUES(@id,@file,@name,@mime,@size,@by,@user)`);
    res
      .status(201)
      .json({
        FreightSlipID: r.recordset[0].FreightSlipID,
        message: 'Freight slip uploaded. Vehicle status is unchanged until you save the arrival.',
      });
  } catch (error) {
    discard();
    res.status(error.statusCode || 500).json({ error: error.message });
  }
};
exports.download = async (req, res) => {
  try {
    const pool = await getPool();
    const r = (
      await pool
        .request()
        .input('id', sql.Int, validId(req.params.id))
        .input('slip', sql.Int, validId(req.params.slipId))
        .query(
          'SELECT FilePath,OriginalFileName FROM dms_VehicleFreightSlips WHERE VehicleID=@id AND FreightSlipID=@slip',
        )
    ).recordset[0];
    if (!r) return res.status(404).json({ error: 'Freight slip not found.' });
    const file = path.resolve(__dirname, '..', r.FilePath);
    if (!file.startsWith(path.resolve(UPLOAD_DIR) + path.sep))
      return res.status(400).json({ error: 'Invalid freight file path.' });
    res.download(file, r.OriginalFileName, (error) => {
      if (error && !res.headersSent)
        res.status(404).json({ error: 'Freight slip file is not available.' });
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
};
