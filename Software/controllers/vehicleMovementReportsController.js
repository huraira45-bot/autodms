const { getPool } = require('../config/db');
const service = require('../services/vehicleMovementReportsService');
const handler = (kind) => async (req, res) => {
  let filters;
  try {
    filters = service.filters(req.query);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  try {
    res.json(await service.report(await getPool(), kind, filters));
  } catch (e) {
    res.status(e.statusCode || 500).json({ error: e.message });
  }
};
exports.gr = handler('gr');
exports.gi = handler('gi');
