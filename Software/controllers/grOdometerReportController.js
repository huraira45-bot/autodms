const { getPool } = require('../config/db');
const { parseFilters, loadRows } = require('../services/grOdometerReportService');
exports.report = async (req, res) => {
  try {
    const filters = parseFilters(req.query);
    return res.json(await loadRows(await getPool(), filters));
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('grOdometerReport:', error);
    return res
      .status(500)
      .json({ error: 'Unable to load the GR odometer report. Please try again.' });
  }
};
