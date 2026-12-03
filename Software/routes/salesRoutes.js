/**
 * Sales Module — main router for /api/sales/*
 *
 * Sub-routers / controllers are mounted here. Permission gates apply per
 * locked decisions in .claude/planning/sales-module-design.md §2.
 */
const express = require('express');
const router = express.Router();
const pv = require('../controllers/salesPaymentVoidController');
const monthLocks = require('../controllers/bookingMonthLockController');
const { requireAdmin: requireMonthLockAdmin } = require('../services/bookingMonthLockService');
const extremeHistoricalGuard = require('../middleware/extremeHistoricalGuard');
const hist = require('../controllers/salesHistoricalController');
const histRef = require('../controllers/salesHistoricalReferenceController');
const histMasterApproval = require('../controllers/salesHistoricalMasterApprovalController');
const cat = require('../controllers/salesCatalogController');
const bk  = require('../controllers/salesBookingController');
const executives = require('../controllers/salesExecutiveController');
const { requireManager: requireExecutiveManager } = require('../services/salesExecutiveService');
const salesCustomer = require('../controllers/salesCustomerController');
const party = require('../controllers/partyController');
const { requirePerm, requireAnyAccess } = require('../middleware/permissions');
const bookingDiscount = require('../controllers/salesBookingDiscountController');
const deliveryMonth = require('../controllers/bookingDeliveryMonthController');
const bookingDate = require('../controllers/bookingDateController');
const { requireBookingDateAdmin } = require('../services/bookingDatePermissionService');
const closedCancellation = require('../controllers/closedBookingCancellationController');
const { requireMainAdmin } = require('../services/closedBookingCancellationService');
const masterInvoiceDocument = require('../controllers/bookingMasterInvoiceDocumentController');
const lc  = require('../controllers/salesLifecycleController');
const inc = require('../controllers/salesIncentiveController');
const mi  = require('../controllers/masterIncentiveController');
const masterRates = require('../controllers/masterIncentiveRateController');
const rec = require('../controllers/salesRecoveryController');
const hier = require('../controllers/salesHierarchyController');
const coa  = require('../controllers/partyCoaLinkController');
const doc = require('../controllers/salesDocumentController');
const freight = require('../controllers/vehicleFreightSlipController');
const swaps = require('../controllers/vehicleSwapController');
const iq  = require('../controllers/salesInquiryController');
const { uploadSalesDoc } = require('../middleware/salesUpload');

const requireAny = (...keys) => (req, res, next) => {
    if (req.user?.modules?.some(m => keys.includes(m))) return next();
    return res.status(403).json({ error: `Access denied: one of (${keys.join(', ')}) required.` });
};

// A refused file (wrong type, over 10 MB) answers in JSON the screen can show,
// instead of Express's HTML error page.
const withUploadErrors = (mw) => (req, res, next) => mw(req, res, (err) => {
    if (!err) return next();
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'The file is larger than 10 MB.' : err.message });
});

// Read permissions: anyone in the sales chain or settings/reports
const SALES_READERS = ['sales_executive', 'sales_agm', 'sales_gm', 'sales_admin_pricing', 'sales_admin_settings', 'sales_master_settlement', 'sales_reports'];

router.get('/booking-month-locks', requireMonthLockAdmin, monthLocks.list);
router.put('/booking-month-locks/:month', requireMonthLockAdmin, monthLocks.update);

router.get('/staff-options', requireAnyAccess(...SALES_READERS), executives.staffOptions);
router.get('/executives', requireAnyAccess(...SALES_READERS), executives.options);
router.get('/executives/setup', requireExecutiveManager, executives.setup);
router.put('/executives/:id', requireExecutiveManager, executives.save);

router.get('/customer-identity-warnings', requireAnyAccess(...SALES_READERS, 'crm_parties:insert', 'crm_parties:edit'), salesCustomer.warnings);
router.post('/customers', requirePerm('crm_parties', 'insert'), party.createSalesCustomer);
// Booking-only customer selection: same Sales access as booking/catalog reads, fixed customer account branch.
router.get('/customers/lookup', requireAny(...SALES_READERS), require('../controllers/salesBookingCustomerLookupController').lookup);
router.get('/bookings/:id/customer', salesCustomer.requireAdmin, salesCustomer.get);
router.put('/bookings/:id/customer', salesCustomer.requireAdmin, salesCustomer.update);

// =========================================================================
// Vehicle Catalog — Models / Variants / Vehicles
// Read: any sales-side role. Write: sales_admin_settings.
// Vehicle status flips (Receive at dealer): sales_master_settlement.
// =========================================================================

// Models
router.get(   '/models',           requireAny(...SALES_READERS),       cat.listModels);
router.get(   '/models/:id',       requireAny(...SALES_READERS),       cat.getModel);
router.post(  '/models',           requireAny('sales_admin_settings'), cat.createModel);
router.put(   '/models/:id',       requireAny('sales_admin_settings'), cat.updateModel);
router.delete('/models/:id',       requireAny('sales_admin_settings'), cat.deleteModel);

// Variants
router.get(   '/variants',         requireAny(...SALES_READERS),       cat.listVariants);
router.get(   '/variants/:id',     requireAny(...SALES_READERS),       cat.getVariant);
router.post(  '/variants',         requireAny('sales_admin_settings'), cat.createVariant);
router.put(   '/variants/:id',     requireAny('sales_admin_settings'), cat.updateVariant);
router.delete('/variants/:id',     requireAny('sales_admin_settings'), cat.deleteVariant);

// Vehicles
router.post('/vehicles/:id/swap', requireAnyAccess('sales_admin_settings','sales_master_settlement'), withUploadErrors(uploadSalesDoc.array('files',10)), swaps.create);
router.post('/vehicle-swaps/:swapId/restore', requireAnyAccess('sales_admin_settings','sales_master_settlement'), swaps.restore);
router.get('/vehicle-swaps/:swapId/documents/:documentId/download', requireAnyAccess(...SALES_READERS,'report:vehicle_swaps'), swaps.download);
router.get(   '/vehicles',         requireAny(...SALES_READERS),       cat.listVehicles);
router.get('/vehicles/booking-options', requireAny('sales_admin_settings','sales_master_settlement'), cat.receiptBookingOptions);
router.get('/vehicles/:id/freight-slips', requireAny(...SALES_READERS), freight.list);
router.post('/vehicles/:id/freight-slips', requireAny('sales_admin_settings','sales_master_settlement'), withUploadErrors(uploadSalesDoc.single('file')), freight.upload);
router.get('/vehicles/:id/freight-slips/:slipId/download', requireAnyAccess(...SALES_READERS,'report:vehicle_gr'), freight.download);
router.get(   '/vehicles/:id',     requireAny(...SALES_READERS),       cat.getVehicle);
router.post(  '/vehicles',         requireAny('sales_admin_settings', 'sales_master_settlement'), cat.createVehicle);
router.put(   '/vehicles/:id',     requireAny('sales_admin_settings', 'sales_master_settlement'), cat.updateVehicle);
router.delete('/vehicles/:id',     requireAny('sales_admin_settings'), cat.deleteVehicle);

// =========================================================================
// Bookings — create/list/get/cancel
// Create: any existing Sales-reader permission; enabled executive must be explicitly selected.
// Read:   any sales-side role
// Cancel: same as create, plus sales_admin_pricing
// =========================================================================
router.get(   '/bookings',                 requireAny(...SALES_READERS),       bk.listBookings);
router.get('/bookings/cancelled', requireAny(...SALES_READERS), bk.listCancelledBookings);
router.get(   '/bookings/:id',             requireAny(...SALES_READERS),       bk.getBooking);
router.post(  '/bookings',                 requireAny(...SALES_READERS), bk.createBooking);
router.patch('/bookings/:id/delivery-month', requireAny('sales_executive', 'sales_agm', 'sales_gm', 'sales_admin_settings'), deliveryMonth.update);
router.patch('/bookings/:id/date', requireBookingDateAdmin, bookingDate.update);
router.post('/bookings/:id/discount', requireAny('sales_admin_pricing'), bookingDiscount.apply);
router.post('/bookings/:id/master-agreed-amount', requireAny('sales_admin_pricing'), bookingDiscount.setMasterAmount);
// Moving a booking to the right customer. Admin-only, refused once anything
// has posted against it, and the reason goes on the audit trail (owner ask
// 2026-10-02).
router.put(   '/bookings/:id/party',  requireAny('sales_admin_settings', 'admin_unfinalize'), extremeHistoricalGuard, bk.changeBookingParty);
router.post(  '/bookings/:id/cancel',      requireAny('sales_executive', 'sales_agm', 'sales_gm', 'sales_admin_pricing'), extremeHistoricalGuard, bk.cancelBooking);
router.post('/bookings/:id/cancel-closed', requireMainAdmin, closedCancellation.cancel);

// Reassign the sales executive on a live booking (owner ask 2026-09-11).
// Managers only: this drives 'my bookings' and the incentive workings.
router.patch('/bookings/:id/executive',    requireAny('sales_agm', 'sales_gm', 'sales_admin_settings'), bk.changeSalesExecutive);

// Payments against a booking — Direct or PayOrder path. Multipart: file field 'proof' required.
router.get(   '/bookings/:id/payments',    requireAny(...SALES_READERS),       bk.listPayments);

// Payment void — three stages, like a booking cancellation or a job card
// unfinalize. Anyone in sales can ask for one; the payment, the booking total
// and the GL are untouched until the AM approves and an admin executes it.
router.post(  '/bookings/:id/payments/:paymentId/void-request',
              requireAny('sales_executive', 'sales_agm', 'sales_gm', 'sales_admin_settings'), pv.propose);
router.get(   '/payment-voids',                   requireAny(...SALES_READERS, 'am_approve', 'admin_unfinalize'), pv.list);
router.post(  '/payment-voids/:id/am-approve',    requireAny('am_approve'), pv.amApprove);
router.post(  '/payment-voids/:id/am-reject',     requireAny('am_approve'), pv.amReject);
router.post(  '/payment-voids/:id/admin-execute', requireAny('admin_unfinalize', 'sales_admin_settings'), pv.adminExecute);
router.post(  '/payment-voids/:id/withdraw',      requireAny('sales_executive', 'sales_agm', 'sales_gm'), pv.withdraw);
router.post(  '/bookings/:id/payments',    requireAny('sales_executive', 'sales_agm', 'sales_gm'),
              extremeHistoricalGuard, uploadSalesDoc.single('proof'),
              bk.recordPayment);

// Historical bookings — deals done before DealerDesk, whose vouchers are
// already posted in the ledger. Back-dated data entry that ties the two
// together, so it sits with the people who own the sales data.
router.post('/historical/bookings/:id/master-approval', requireAny('sales_admin_settings', 'sales_gm'), extremeHistoricalGuard, histMasterApproval.approve);
router.delete('/historical/bookings/:id/master-approval', requireAny('sales_admin_settings', 'sales_gm'), extremeHistoricalGuard, histMasterApproval.revoke);
router.get('/historical/voucher-types', requireAny('sales_admin_settings', 'sales_gm'), histRef.types);
router.get('/historical/bookings/:id/voucher-search', requireAny('sales_admin_settings', 'sales_gm'), histRef.search);
router.get('/historical/bookings/:id/voucher-references', requireAny('sales_admin_settings', 'sales_gm'), histRef.list);
router.post('/historical/bookings/:id/voucher-references', requireAny('sales_admin_settings', 'sales_gm'), histRef.add);
router.delete('/historical/bookings/:id/voucher-references/:referenceId', requireAny('sales_admin_settings', 'sales_gm'), histRef.remove);
router.get( '/historical/states',                         requireAny('sales_admin_settings', 'sales_gm', 'sales_agm'), hist.states);
router.post('/historical/bookings',                       requireAny('sales_admin_settings', 'sales_gm'), hist.createBooking);
router.get( '/historical/pending-links',                  requireAny('sales_admin_settings', 'sales_gm', 'sales_agm'), hist.pendingLinks);
router.get( '/historical/bookings/:id/linkable-vouchers', requireAny('sales_admin_settings', 'sales_gm'), hist.linkableVouchers);
// Two steps on purpose: record the payment from the old file first, link its
// ledger voucher whenever it is found.
router.patch('/historical/bookings/:id/date',             requireBookingDateAdmin, hist.setBookingDate);
router.post('/historical/bookings/:id/payment',           requireAny('sales_admin_settings', 'sales_gm'), hist.recordPayment);
// Money forwarded to Master on an old deal: already in the ledger, so it is
// matched to that voucher rather than posted again (owner report 2026-09-25).
router.get( '/historical/bookings/:id/linkable-master-vouchers', requireAny('sales_admin_settings', 'sales_gm'), hist.linkableMasterVouchers);
router.get( '/historical/bookings/:id/linked-master',     requireAny('sales_admin_settings', 'sales_gm', 'sales_agm'), hist.linkedMasterPayments);
router.post('/historical/bookings/:id/link-master',       requireAny('sales_admin_settings', 'sales_gm'), hist.linkMasterPayment);
router.post('/historical/bookings/:id/unlink-master',     requireAny('sales_admin_settings', 'sales_gm'), hist.unlinkMasterPayment);
router.post('/historical/payments/:paymentId/link',       requireAny('sales_admin_settings', 'sales_gm'), hist.linkPayment);
router.post('/historical/payments/:paymentId/unlink',     requireAny('sales_admin_settings', 'sales_gm'), hist.unlinkPayment);

// Cancellation 3-step finalization loop
router.get(   '/cancellations',                       requireAny(...SALES_READERS, 'am_approve', 'admin_unfinalize'), bk.listCancellations);
router.post(  '/cancellations/:id/am-approve',        requireAny('am_approve'), bk.amApproveCancellation);
router.post(  '/cancellations/:id/am-reject',         requireAny('am_approve'), bk.amRejectCancellation);
router.post(  '/cancellations/:id/admin-execute',     requireAny('admin_unfinalize', 'sales_admin_settings'), bk.adminExecuteCancellation);
router.post(  '/cancellations/:id/withdraw',          requireAny('sales_executive', 'sales_agm', 'sales_gm'), bk.withdrawCancellation);

// Booking documents (PBO, CNIC, AuthorityLetter, Other) — separate from payment proof
router.get( '/bookings/:id/documents',               requireAny(...SALES_READERS), doc.listForBooking);
router.post('/bookings/:id/documents',               requireAny('sales_executive', 'sales_agm', 'sales_gm'),
            withUploadErrors(uploadSalesDoc.single('file')), doc.upload);
router.delete('/bookings/:id/documents/:docId',      requireAny('sales_agm', 'sales_gm', 'sales_admin_settings'), doc.remove);

// Lifecycle — allocation, Master invoice posting, delivery, gate pass
router.get( '/bookings/:id/allocation-readiness',    requireAny(...SALES_READERS), lc.allocationReadiness);
router.post('/bookings/:id/allocate',                requireAny('sales_agm', 'sales_gm', 'sales_admin_settings'), extremeHistoricalGuard, lc.allocateVehicle);
// Admin corrections are allowed only before the delivered-vehicle lock.
router.post('/bookings/:id/swap-vehicle',            requireAny('sales_admin_settings', 'admin_unfinalize'), extremeHistoricalGuard, lc.swapAllocatedVehicle);
router.post('/bookings/:id/unallocate',              requireAny('sales_agm', 'sales_gm'), extremeHistoricalGuard, lc.unallocateVehicle);
router.post('/bookings/:id/pay-master',              requireAny('sales_master_settlement', 'sales_admin_settings'), extremeHistoricalGuard, lc.payMaster);
router.post('/bookings/:id/master-payments/:voucherId/void', requireAny('sales_master_settlement', 'sales_admin_settings'), extremeHistoricalGuard, lc.voidMasterPayment);
router.post('/bookings/:id/post-master-invoice',     requireAny('sales_master_settlement'), extremeHistoricalGuard, lc.postMasterInvoice);
router.post('/bookings/:id/master-invoice-document', requireAny('sales_master_settlement', 'sales_admin_settings', 'sales_gm'),
    withUploadErrors(uploadSalesDoc.single('file')), masterInvoiceDocument.record);
router.get( '/bookings/:id/delivery-readiness',      requireAny(...SALES_READERS), lc.deliveryReadiness);
router.post('/bookings/:id/enable-partial-delivery', requireAny('sales_gm'), extremeHistoricalGuard, lc.enablePartialDelivery);
router.post('/bookings/:id/finance-cosign',          requireAny('sales_admin_settings'), extremeHistoricalGuard, lc.financeCoSignPartial);  // proxy for Finance Head — wire to real finance role when HR adds it
router.post('/bookings/:id/issue-gate-pass',         requireAny('sales_agm', 'sales_gm', 'sales_admin_settings'), extremeHistoricalGuard, lc.issueGatePass);
router.get( '/bookings/:id/audit',                   requireAny(...SALES_READERS, 'am_approve', 'admin_unfinalize'), lc.bookingAudit);
router.get( '/draft-vouchers',                       requireAny(...SALES_READERS), lc.listDraftVouchers);

// Sales-side inquiry queue (from CRO inquiries with Category='ProductInfo')
router.get(  '/inquiries',                  requireAny(...SALES_READERS), iq.list);
router.post( '/inquiries/:id/assign',       requireAny('sales_agm', 'sales_gm', 'sales_admin_settings'), iq.assign);
router.post( '/inquiries/:id/drop',         requireAny('sales_agm', 'sales_gm', 'sales_admin_settings'), iq.drop);
router.post( '/inquiries/:id/close',        requireAny('sales_executive', 'sales_agm', 'sales_gm', 'sales_admin_settings'), iq.close);

// Negotiation queue
router.get(   '/negotiations',             requireAny('sales_admin_pricing', 'sales_gm', 'sales_reports'), bk.listNegotiations);
router.post(  '/negotiations/:id/approve', requireAny('sales_admin_pricing'),  bk.approveNegotiation);
router.post(  '/negotiations/:id/reject',  requireAny('sales_admin_pricing'),  bk.rejectNegotiation);

// =========================================================================
// Sales incentive policies / assignments / accruals / disbursement
// =========================================================================
router.get(   '/incentive-policies',                requireAny('sales_admin_settings', 'sales_gm', 'sales_reports'), inc.listPolicies);
router.get(   '/incentive-policies/:id',            requireAny('sales_admin_settings', 'sales_gm', 'sales_reports'), inc.getPolicy);
router.post(  '/incentive-policies',                requireAny('sales_admin_settings'), inc.createPolicy);
router.put(   '/incentive-policies/:id',            requireAny('sales_admin_settings'), inc.updatePolicy);
router.delete('/incentive-policies/:id',            requireAny('sales_admin_settings'), inc.deletePolicy);

router.get(   '/incentive-assignments',             requireAny('sales_admin_settings', 'sales_gm', 'sales_reports'), inc.listAssignments);
router.post(  '/incentive-assignments',             requireAny('sales_admin_settings'), inc.createAssignment);
router.post(  '/incentive-assignments/:id/deactivate', requireAny('sales_admin_settings'), inc.deactivateAssignment);

router.get(   '/incentives/balances',               requireAny('sales_admin_settings', 'sales_gm', 'sales_reports'), inc.balances);
router.get(   '/incentives/accruals',               requireAny('sales_admin_settings', 'sales_gm', 'sales_reports'), inc.listAccruals);
router.post(  '/incentives/disburse',               requireAny('sales_admin_settings'), inc.disburse);

// Master Incentive — accrual visibility + MRV (Master Receipt Voucher) workflow
router.get(   '/master-incentive/summary',           requireAny('sales_master_settlement', 'sales_admin_settings', 'sales_gm', 'sales_reports'), mi.summary);
router.get('/master-incentive/rates', requireAnyAccess('sales_admin_settings', 'sales_reports', 'sales_gm', 'sales_master_settlement', 'report:incentive_receivable_aging'), masterRates.list);
router.get('/master-incentive/rate-options', requireAnyAccess('sales_admin_settings', 'sales_reports', 'sales_gm', 'sales_master_settlement', 'report:incentive_receivable_aging'), masterRates.options);
router.post('/master-incentive/rates', requireAnyAccess('sales_admin_settings'), masterRates.create);
router.post('/master-incentive/rates/:id/end', requireAnyAccess('sales_admin_settings'), masterRates.end);
router.get(   '/master-incentive/accruals',          requireAny('sales_master_settlement', 'sales_admin_settings', 'sales_gm', 'sales_reports'), mi.listAccruals);
router.get(   '/master-incentive/receipts',          requireAny('sales_master_settlement', 'sales_admin_settings', 'sales_gm', 'sales_reports'), mi.listReceipts);
router.post(  '/master-incentive/receipts',         requireAny('sales_master_settlement', 'sales_admin_settings'), mi.createReceipt);
router.post(  '/master-incentive/receipts/bulk',     requireAny('sales_master_settlement', 'sales_admin_settings'), mi.createBulkReceipt);
router.post(  '/master-incentive/receipts/:id/mark-cert-received', requireAny('sales_master_settlement', 'sales_admin_settings'), mi.markCertReceived);
router.post(  '/master-incentive/receipts/:id/revoke',             requireAny('sales_master_settlement', 'sales_admin_settings'), mi.revokeReceipt);

// Recovery — installment plans for partial-delivery bookings (§20)
const RECOVERY_READERS = ['sales_recovery', 'sales_admin_settings', 'sales_gm', 'sales_agm', 'sales_reports'];
router.get(   '/recovery/plans',                       requireAny(...RECOVERY_READERS), rec.listPlans);
router.get(   '/recovery/plans/:id',                   requireAny(...RECOVERY_READERS), rec.getPlan);
router.post(  '/recovery/plans',                       requireAny('sales_recovery', 'sales_admin_settings', 'sales_gm'), rec.createPlan);
router.post(  '/recovery/installments/:id/mark-paid',  requireAny('sales_recovery', 'sales_admin_settings', 'sales_gm'), rec.markInstallmentPaid);
router.post(  '/recovery/plans/:id/write-off',         requireAny('admin_unfinalize', 'sales_admin_settings'),           rec.writeOffPlan);
router.get(   '/recovery/aging',                       requireAny(...RECOVERY_READERS, 'reports'), rec.aging);
router.post(  '/recovery/sweep-overdue',               requireAny('sales_admin_settings', 'admin_unfinalize'), rec.sweepOverdue);

// Sales Hierarchy & Targets (§19)
const HIER_READERS = ['sales_hierarchy', 'sales_admin_settings', 'sales_gm', 'sales_reports'];
router.get(   '/hierarchy/assignments',     requireAny(...HIER_READERS, 'sales_agm'), hier.listAssignments);
router.post(  '/hierarchy/assignments',     requireAny('sales_hierarchy', 'sales_admin_settings', 'sales_gm'), hier.assign);
router.post(  '/hierarchy/assignments/:id/end', requireAny('sales_hierarchy', 'sales_admin_settings', 'sales_gm'), hier.endAssignment);
router.get(   '/targets',                   requireAny(...HIER_READERS, 'sales_agm', 'sales_executive'), hier.listTargets);
router.post(  '/targets',                   requireAny('sales_hierarchy', 'sales_admin_settings', 'sales_gm'), hier.setTarget);
router.get(   '/targets/performance',       requireAny(...HIER_READERS, 'sales_agm'), hier.targetPerformance);

// Customer ↔ COA leaf wiring (linking each customer to their own GL leaf
// under 102009 "Trade Receivables - Vehicle Parties")
router.get(   '/parties/:id/coa-status',         requireAny(...SALES_READERS, 'crm_parties'), coa.coaStatus);
router.get(   '/coa/vehicle-party-leaves',       requireAny(...SALES_READERS, 'crm_parties', 'finance_coa'), coa.vehiclePartyLeaves);
router.post(  '/parties/:id/link-coa',           requireAny('sales_admin_settings', 'finance_coa', 'crm_parties'), coa.linkCoa);
router.post(  '/parties/:id/create-coa-leaf',    requireAny('sales_admin_settings', 'finance_coa'), coa.createCoaLeaf);

require('../services/salesPagePermissions').installSalesPermissions(router,false);
module.exports = router;
