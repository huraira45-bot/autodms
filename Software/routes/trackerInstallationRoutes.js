const router = require('express').Router();
const { requirePerm } = require('../middleware/permissions');
const c = require('../controllers/trackerInstallationController');
router.get('/bookings', requirePerm('sales_form_tracker_installations', 'view'), c.list);
router.post('/:id', requirePerm('sales_form_tracker_installations', 'insert'), c.mutate('create'));
router.put('/:id', requirePerm('sales_form_tracker_installations', 'edit'), c.mutate('edit'));
router.delete(
  '/:id',
  requirePerm('sales_form_tracker_installations', 'delete'),
  c.mutate('remove'),
);
module.exports = router;
