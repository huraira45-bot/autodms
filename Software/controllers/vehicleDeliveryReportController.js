const { getPool } = require('../config/db');
const service = require('../services/vehicleDeliveryReportService');
exports.report = async (req, res) => {
  let filters;
  try {
    filters = service.filters(req.query);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  try {
    const rows = await service.deliveryRows(await getPool(), filters);
    res.json(service.summarize(rows, filters));
  } catch (error) {
    console.error('vehicleDeliveryReport:', error);
    res.status(500).json({ error: error.message });
  }
};
