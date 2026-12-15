const router = require('express').Router();
const C = require('../controllers/bookingServiceController');
const {
  requirePerm,
  requireAnyPerm,
  requireAccess,
  requireAnyAccess,
} = require('../middleware/permissions');
const { uploadSalesDoc } = require('../middleware/salesUpload');
const upload = (req, res, next) =>
  uploadSalesDoc.single('proof')(req, res, (e) =>
    e ? res.status(400).json({ error: e.message }) : next(),
  );
router.get('/vendors', requirePerm('sales_form_service_vendors', 'view'), C.vendors);
router.post('/vendors', requirePerm('sales_form_service_vendors', 'insert'), C.saveVendor);
router.put('/vendors/:id', requirePerm('sales_form_service_vendors', 'edit'), C.saveVendor);
router.delete('/vendors/:id', requirePerm('sales_form_service_vendors', 'delete'), C.removeVendor);
router.get(
  '/report-options',
  requireAnyAccess(
    'report:booking_service_vendor',
    'report:booking_service_salesperson',
    'report:booking_service_incentives',
  ),
  C.reportOptions,
);
router.get(
  '/options',
  requireAnyPerm(['sales_form_booking_services', 'sales_form_service_bills'], 'view'),
  C.options,
);
router.get('/booking-options', requirePerm('sales_form_booking_services', 'insert'), C.bookings);
router.get(
  '/sales',
  requireAnyPerm(['sales_form_booking_services', 'sales_form_service_bills'], 'view'),
  C.list,
);
router.post('/sales', requirePerm('sales_form_booking_services', 'insert'), upload, C.create);
router.put('/sales/:id/bill', requirePerm('sales_form_service_bills', 'edit'), upload, C.bill);
router.post('/sales/:id/settle', requirePerm('sales_form_service_bills', 'edit'), C.settle);
router.get(
  '/sales/:id/documents/:kind',
  requireAnyPerm(['sales_form_booking_services', 'sales_form_service_bills'], 'view'),
  C.download,
);
for (const [route, key] of [
  ['vendors', 'vendor'],
  ['salespeople', 'salesperson'],
  ['incentives', 'incentives'],
])
  router.get('/reports/' + route, requireAccess('report:booking_service_' + key), C.list);
module.exports = router;
