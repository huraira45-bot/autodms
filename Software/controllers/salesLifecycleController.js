const { deliveryDocumentGate } = require('../services/deliveryDocumentGateService');
/**
 * Sales Module — Lifecycle transitions: Allocation, Master Invoice, Delivery, Gate Pass.
 *
 * Source spec: .claude/planning/sales-module-design.md §12 (booking lifecycle), §13 (Master), §18 (workflow).
 *
 * Each transition:
 *   1. Validates the booking is in the right prior state
 *   2. Validates the new state's preconditions (e.g., delivery requires payment or partial-delivery co-sign)
 *   3. Writes audit rows (state transition, accrual rows where applicable)
 *   4. Posts the matching §14 voucher IF system-account roles are mapped; otherwise warns and continues
 *      (the booking flow is usable from day one; GL impact lights up the moment admin maps the roles)
 */
const { sql, getPool } = require('../config/db');
const { allocatedStockPositionSql } = require('../services/vehicleStockStatusFilter');
const docs = require('./salesDocumentController');
const { voidMasterPayment, LOCKED_BOOKINGS } = require('../services/masterPaymentVoidService');
const { loadMasterPosition } = require('../services/masterPaymentPositionService');
const { effectiveMasterPaid } = require('../services/historicalMasterApprovalService');
const { masterAmountDue } = require('../services/salesMasterAmount');
const { requireUploadedMasterInvoice, MASTER_INVOICE_STATES } = require('../services/masterInvoiceAccrualGuard');
const { vehicleDeliveryLockedSql, markVehicleDelivered, DELIVERY_LOCK_MESSAGE } = require('../services/vehicleDeliveryLockService');

// =========================================================================
// Helpers
// =========================================================================

const { logAudit } = require('../services/salesAuditService');

function addDaysISO(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
}

// POST /api/sales/bookings/:id/pay-master  body: { Amount, Mode, BankAccountGLCAID?, Reference?, Notes? }
//
// Agency-model step: dealer remits the wholesale price to Master Motors for
// this booking. Dr BOOKING_VARIANT_RECEIVABLE / Cr Bank|Cash.
exports.payMaster = async (req, res) => {
    const bookingId = Number(req.params.id);
    const { Amount, Mode, BankAccountGLCAID, Reference, Notes } = req.body || {};
    const amt = Number(Amount);
    if (!Number.isSafeInteger(bookingId) || bookingId <= 0) return res.status(400).json({ error: 'Invalid booking.' });
    if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'Amount must be > 0.' });
    if (!['Cash', 'Bank'].includes(Mode)) return res.status(400).json({ error: 'Mode must be Cash or Bank.' });

    let tx;
    try {
        const pool = await getPool();
        tx = new sql.Transaction(pool);
        await tx.begin();
        const booking = await new sql.Request(tx).input('b', sql.Int, bookingId)
            .query(`SELECT IsHistorical, BookingNo, Status FROM dms_SalesBookings WITH (UPDLOCK, HOLDLOCK)
                    WHERE BookingID=@b`);
        if (!booking.recordset.length) throw Object.assign(new Error('Booking not found.'), { statusCode: 404 });
        const b = booking.recordset[0];
        if (b.IsHistorical) {
            throw Object.assign(new Error(`${b.BookingNo} is historical. Link its existing Master payment voucher instead of posting another payment.`), { statusCode: 409 });
        }
        if (LOCKED_BOOKINGS.includes(b.Status) || b.Status === 'Cancelled') {
            throw Object.assign(new Error('This booking cannot accept another Master payment.'), { statusCode: 409 });
        }
        // Share the booking lock with voids and concurrent payment attempts.
        const pending = await new sql.Request(tx).input('b', sql.Int, bookingId).query(`
            SELECT VoucherNo FROM data_FinanceVoucherInfo WITH (UPDLOCK, HOLDLOCK)
            WHERE SourceDocType='PAY_MASTER' AND SourceDocID=@b AND Status='Draft'`);
        if (pending.recordset.length) {
            const list = pending.recordset.map(v => v.VoucherNo).join(', ');
            throw Object.assign(new Error(`A Master payment is already waiting to be posted (${list}). Post or void it before making another payment.`), { statusCode: 409 });
        }
        const { postPayMasterVoucher } = require('../services/payMasterService');
        const { voucherId, voucherNo } = await postPayMasterVoucher({
            bookingId, amount: amt, mode: Mode,
            bankAccountGLCAID: BankAccountGLCAID ? Number(BankAccountGLCAID) : null,
            reference: Reference, notes: Notes,
        }, req.user, tx);
        await logAudit(tx, {
            bookingId, entityType: 'Booking', entityId: bookingId, action: 'PayMaster',
            newValue: { amount: amt, mode: Mode, voucherNo }, actor: req.user, notes: Notes,
        });
        await tx.commit();
        res.json({ message: 'Master payment recorded.', VoucherID: voucherId, VoucherNo: voucherNo });
    } catch (err) {
        if (tx) { try { await tx.rollback(); } catch {} }
        res.status(err.statusCode || 400).json({ error: err.message });
    }
};

exports.voidMasterPayment = async (req, res) => {
    let tx;
    try {
        const pool = await getPool();
        tx = new sql.Transaction(pool);
        await tx.begin();
        const result = await voidMasterPayment(tx, {
            bookingId: Number(req.params.id), voucherId: Number(req.params.voucherId),
            reason: req.body?.Reason, user: req.user,
        });
        await tx.commit();
        res.status(result.requiresApproval ? 201 : 200).json(result);
    } catch (err) {
        if (tx) { try { await tx.rollback(); } catch {} }
        res.status(err.statusCode || 400).json({ error: err.message, ...(err.blockers ? { blockers: err.blockers } : {}) });
    }
};

// GET /api/sales/bookings/:id/audit — chronological audit timeline for a booking
exports.bookingAudit = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const pool = await getPool();
        const r = await pool.request().input('bid', sql.Int, id).query(`
            SELECT AuditID, EntityType, EntityID, Action, OldValue, NewValue,
                   ActorEmployeeID, ActorName, At, Notes
            FROM dms_SalesAuditLog
            WHERE BookingID=@bid
            ORDER BY At DESC, AuditID DESC`);
        res.json(r.recordset);
    } catch (err) {
        console.error('bookingAudit:', err);
        res.status(500).json({ error: err.message });
    }
};

async function logTransition(tx, bookingId, fromState, toState, user, reason) {
    await new sql.Request(tx)
        .input('bid', sql.Int, bookingId)
        .input('from', sql.NVarChar(30), fromState)
        .input('to', sql.NVarChar(30), toState)
        .input('emp', sql.Int, user?.employeeId || null)
        .input('name', sql.NVarChar(100), user?.userName || null)
        .input('role', sql.NVarChar(50), user?.groupTitle || null)
        .input('reason', sql.NVarChar(sql.MAX), reason || null)
        .query(`INSERT INTO dms_BookingStateTransitions
                    (BookingID, FromState, ToState, ActorEmployeeID, ActorName, ActorRole, Reason)
                VALUES (@bid, @from, @to, @emp, @name, @role, @reason)`);
    // Mirror into the wider audit log (§23) — never throws.
    await logAudit(tx, {
        bookingId, entityType: 'Booking', entityId: bookingId,
        action: `Transition: ${fromState} → ${toState}`,
        oldValue: fromState, newValue: toState, actor: user, notes: reason,
    });
}

// Resolve a system-account role to its GL account ID. Returns null if unmapped.
async function resolveRole(executor, roleKey) {
    const r = await executor.request().input('k', sql.NVarChar(50), roleKey)
        .query(`SELECT GLCAID FROM dms_SystemAccounts WHERE RoleKey=@k`);
    return r.recordset[0]?.GLCAID || null;
}

// Resolve all roles needed for a given operation. Returns { resolved: {key: glcaid}, missing: [keys] }.
async function resolveRolesBatch(executor, roleKeys) {
    const resolved = {}; const missing = [];
    for (const k of roleKeys) {
        const id = await resolveRole(executor, k);
        if (id) resolved[k] = id; else missing.push(k);
    }
    return { resolved, missing };
}

// =========================================================================
// ALLOCATION — assign a Vehicle to a Booking (Sales Manager role)
// =========================================================================

// Historical payment entry preserves the imported state. A paid historical
// booking may therefore still be PendingBookingPayment; the payment/document
// gates below apply before it can be allocated, just as for confirmed bookings.
const allocationStateAllowed = booking =>
    ['BookingConfirmed', 'PendingPayment', 'MasterInvoicePending'].includes(booking.Status)
    || (booking.IsHistorical && booking.Status === 'PendingBookingPayment');

// GET /api/sales/bookings/:id/allocation-readiness — preflight for the UI
exports.allocationReadiness = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const pool = await getPool();
        const bk = await pool.request().input('id', sql.Int, id).query(`
            SELECT b.BookingID, b.Status, b.IsHistorical, b.AllocatedVehicleID, b.AmountPaidToDate, b.NegotiatedPrice,
                   v.MinimumBookingAmount, v.VariantCode, v.VariantName
            FROM dms_SalesBookings b
            LEFT JOIN dms_VehicleVariant v ON b.VehicleVariantID = v.VariantID
            WHERE b.BookingID=@id`);
        if (!bk.recordset.length) return res.status(404).json({ error: 'Booking not found' });
        const b = bk.recordset[0];

        const reasons = [];
        const minAmt = Number(b.MinimumBookingAmount) || 0;
        const paid = Number(b.AmountPaidToDate) || 0;

        if (b.AllocatedVehicleID) reasons.push('Already allocated');
        if (!allocationStateAllowed(b)) {
            reasons.push(`Booking status is "${b.Status}" — must be BookingConfirmed / PendingPayment`);
        }
        if (minAmt > 0 && paid < minAmt) reasons.push(`Minimum booking payment of PKR ${minAmt.toLocaleString()} not yet received (paid: PKR ${paid.toLocaleString()})`);
        if (minAmt <= 0 && paid <= 0)   reasons.push('No payment received yet');

        // This preflight runs BEFORE a vehicle is picked, so it cannot know
        // whether the allocation will be against a Booked unit (PBO required)
        // or an OpenAllocation one (no PBO exists — see allocateVehicle).
        // CNIC therefore blocks; a missing PBO is reported as conditional so
        // the page can say "only if you allocate a booked unit" rather than
        // declaring the booking not ready when it may well be.
        const missingDocs = await docs.missingRequiredDocs(pool, id, ['CNIC']);
        for (const t of missingDocs) reasons.push(`Required document missing: ${t}`);

        const missingPBO = (await docs.missingRequiredDocs(pool, id, ['PBO'])).length > 0;

        res.json({
            ready: reasons.length === 0,
            blockingReasons: reasons,
            paidAmount: paid,
            minimumRequired: minAmt,
            missingDocuments: missingDocs,
            // Not blocking on its own — only bites if a Booked vehicle is chosen.
            conditionalDocuments: missingPBO
                ? [{ DocType: 'PBO', requiredWhen: 'Allocating a Booked vehicle. Not needed for an open-allocation unit.' }]
                : [],
        });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// POST /api/sales/bookings/:id/allocate  { VehicleID, Notes? }
exports.allocateVehicle = async (req, res) => {
    try {
        const bookingId = parseInt(req.params.id);
        const vehicleId = parseInt(req.body?.VehicleID);
        if (!vehicleId) return res.status(400).json({ error: 'VehicleID is required.' });

        const pool = await getPool();
        const bk = await pool.request().input('id', sql.Int, bookingId).query(`
            SELECT b.BookingID, b.Status, b.IsHistorical, b.AllocatedVehicleID, b.VehicleVariantID,
                   b.AmountPaidToDate, b.NegotiatedPrice,
                   v.MinimumBookingAmount
            FROM dms_SalesBookings b
            LEFT JOIN dms_VehicleVariant v ON b.VehicleVariantID = v.VariantID
            WHERE b.BookingID=@id`);
        if (!bk.recordset.length) return res.status(404).json({ error: 'Booking not found' });
        const booking = bk.recordset[0];

        // Allow the imported historical pending state; payment/document gates still apply.
        if (booking.AllocatedVehicleID) return res.status(409).json({ error: `Booking already allocated to vehicle #${booking.AllocatedVehicleID}` });
        if (!allocationStateAllowed(booking)) {
            return res.status(409).json({ error: `Cannot allocate from status "${booking.Status}". Must be BookingConfirmed / PendingPayment / MasterInvoicePending.` });
        }

        // PAYMENT GATE
        const minAmt = Number(booking.MinimumBookingAmount) || 0;
        const paid = Number(booking.AmountPaidToDate) || 0;
        if (minAmt > 0 && paid < minAmt) {
            return res.status(412).json({ error: `Minimum booking payment of PKR ${minAmt.toLocaleString()} not yet received (paid: PKR ${paid.toLocaleString()}).` });
        }
        if (minAmt <= 0 && paid <= 0) {
            return res.status(412).json({ error: 'At least one payment must be received before a vehicle can be allocated.' });
        }

        const vh = await pool.request().input('vid', sql.Int, vehicleId)
            .query(`SELECT VehicleID, VariantID, Status, AllocationType, CurrentBookingID, ChasisNo FROM dms_Vehicle WHERE VehicleID=@vid`);
        if (!vh.recordset.length) return res.status(404).json({ error: 'Vehicle not found' });
        const vehicle = vh.recordset[0];

        // DOCUMENT GATE — CNIC always; PBO only for a Booked vehicle.
        //
        // Owner 2026-09-11: a PBO is the Purchase Booking Order raised with
        // Master to bring in a specific unit for a specific customer. A vehicle
        // held as OpenAllocation was never ordered against a customer, so no
        // PBO exists for it and demanding one blocked the allocation outright.
        // CNIC stays mandatory either way — that is customer KYC, not order
        // paperwork.
        const requiredDocs = vehicle.AllocationType === 'OpenAllocation'
            ? ['CNIC']
            : ['PBO', 'CNIC'];
        const missing = await docs.missingRequiredDocs(pool, bookingId, requiredDocs);
        if (missing.length) {
            return res.status(412).json({ error: `Required customer documents missing: ${missing.join(', ')}. Upload them on the booking page before allocating a vehicle.` });
        }

        if (vehicle.VariantID !== booking.VehicleVariantID) {
            return res.status(409).json({ error: 'Vehicle variant does not match the booking variant.' });
        }
        if (vehicle.CurrentBookingID && vehicle.CurrentBookingID !== bookingId) {
            return res.status(409).json({ error: `Vehicle is already allocated to booking #${vehicle.CurrentBookingID}` });
        }
        if (!['AtMaster', 'InTransit', 'AtDealer'].includes(vehicle.Status)) {
            return res.status(409).json({ error: `Vehicle status "${vehicle.Status}" is not allocatable.` });
        }

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            await new sql.Request(tx)
                .input('bid', sql.Int, bookingId)
                .input('vid', sql.Int, vehicleId)
                .input('by', sql.Int, req.user?.employeeId || null)
                .input('byN', sql.NVarChar(100), req.user?.userName || null)
                .input('expectedState',sql.NVarChar(30),booking.Status)
                .query(`UPDATE dms_SalesBookings
                        SET AllocatedVehicleID=@vid, Status='Allocated',
                            UpdatedAt=GETDATE(), UpdatedByEmployeeID=@by, UpdatedByName=@byN
                        WHERE BookingID=@bid AND AllocatedVehicleID IS NULL AND Status=@expectedState;
                        IF @@ROWCOUNT<>1 THROW 51064,'Booking allocation changed. Refresh and retry.',1;`);

            await new sql.Request(tx)
                .input('vid', sql.Int, vehicleId)
                .input('bid', sql.Int, bookingId)
                .input('by', sql.Int, req.user?.employeeId || null)
                .input('byN', sql.NVarChar(100), req.user?.userName || null)
                .query(`UPDATE v
                        SET CurrentBookingID=@bid, Status='Allocated',
                            UpdatedAt=GETDATE(), UpdatedByEmployeeID=@by, UpdatedByName=@byN
                        FROM dms_Vehicle v WHERE VehicleID=@vid AND (CurrentBookingID IS NULL OR CurrentBookingID=@bid)
                          AND Status IN ('AtMaster','InTransit','AtDealer') AND NOT ${vehicleDeliveryLockedSql('v')};
                        IF @@ROWCOUNT<>1 THROW 51064,'Chassis allocation changed. Refresh and retry.',1;`);

            await logTransition(tx, bookingId, booking.Status, 'Allocated', req.user,
                `Vehicle ${vehicle.ChasisNo} allocated by ${req.user?.userName || 'manager'}${req.body?.Notes ? ` — ${req.body.Notes}` : ''}.`);

            await tx.commit();
            res.json({ message: 'Allocated', BookingID: bookingId, VehicleID: vehicleId, ChasisNo: vehicle.ChasisNo });
        } catch (err) { try { await tx.rollback(); } catch {} throw err; }
    } catch (err) {
        console.error('allocateVehicle:', err);
        res.status(err.number === 51064 || err.number === 1205 ? 409 : 500).json({ error: err.message });
    }
};

// POST /api/sales/bookings/:id/unallocate  — Sales Manager only, reverts to PendingPayment
exports.unallocateVehicle = async (req, res) => {
    try {
        const bookingId = parseInt(req.params.id);
        const reason = req.body?.Reason?.trim();
        if (!reason) return res.status(400).json({ error: 'Reason is required.' });

        const pool = await getPool();
        const bk = await pool.request().input('id', sql.Int, bookingId)
            .query(`SELECT BookingID, Status, AllocatedVehicleID FROM dms_SalesBookings WHERE BookingID=@id`);
        if (!bk.recordset.length) return res.status(404).json({ error: 'Booking not found' });
        const booking = bk.recordset[0];

        if (booking.Status !== 'Allocated') return res.status(409).json({ error: `Can only unallocate from Allocated status (currently ${booking.Status}).` });
        if (!booking.AllocatedVehicleID) return res.status(409).json({ error: 'Booking has no allocated vehicle.' });

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            const vehicleId = booking.AllocatedVehicleID;
            await new sql.Request(tx).input('bid', sql.Int, bookingId)
                .query(`UPDATE dms_SalesBookings SET AllocatedVehicleID=NULL, Status='PendingPayment', UpdatedAt=GETDATE() WHERE BookingID=@bid`);
            await new sql.Request(tx).input('vid', sql.Int, vehicleId)
                .input('actor',sql.NVarChar(100),req.user?.userName || 'system').input('emp',sql.Int,req.user?.employeeId || null)
                .query(`UPDATE dms_Vehicle SET CurrentBookingID=NULL, Status=${allocatedStockPositionSql('dms_Vehicle')}, UpdatedAt=GETDATE(),UpdatedByName=@actor,UpdatedByEmployeeID=@emp WHERE VehicleID=@vid`);
            await logTransition(tx, bookingId, 'Allocated', 'PendingPayment', req.user, `Unallocated: ${reason}`);
            await tx.commit();
            res.json({ message: 'Unallocated' });
        } catch (err) { try { await tx.rollback(); } catch {} throw err; }
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// =========================================================================
// MASTER INVOICE POSTING — flips Allocated → MasterInvoicePosted + accrual rows
// =========================================================================

// POST /api/sales/bookings/:id/post-master-invoice
// body: { MasterInvoiceNo, MasterInvoiceDate, WholesalePrice?, Notes? }
exports.postMasterInvoice = async (req, res) => {
    try {
        const bookingId = parseInt(req.params.id);
        const b = req.body || {};
        if (!b.MasterInvoiceNo?.trim()) return res.status(400).json({ error: 'MasterInvoiceNo is required.' });
        if (!b.MasterInvoiceDate) return res.status(400).json({ error: 'MasterInvoiceDate is required.' });

        const pool = await getPool();
        const bk = await pool.request().input('id', sql.Int, bookingId).query(`
            SELECT b.BookingID, b.Status, b.AllocatedVehicleID, b.VehicleVariantID, b.NegotiatedPrice,
                   v.StandardIncentiveAmount, v.StandardIncentiveTaxTreatment,
                   v.WholesalePrice AS VariantWholesale,
                   veh.ChasisNo
            FROM dms_SalesBookings b
            LEFT JOIN dms_VehicleVariant v ON b.VehicleVariantID = v.VariantID
            LEFT JOIN dms_Vehicle veh ON b.AllocatedVehicleID = veh.VehicleID
            WHERE b.BookingID=@id`);
        if (!bk.recordset.length) return res.status(404).json({ error: 'Booking not found' });
        const booking = bk.recordset[0];

        if (!booking.AllocatedVehicleID) return res.status(409).json({ error: 'Booking must have an allocated vehicle first.' });
        if (!MASTER_INVOICE_STATES.includes(booking.Status)) {
            return res.status(409).json({ error: `Cannot post Master invoice from "${booking.Status}".` });
        }

        const wholesalePrice = b.WholesalePrice != null ? Number(b.WholesalePrice) : Number(booking.VariantWholesale);
        if (!Number.isFinite(wholesalePrice) || wholesalePrice <= 0) return res.status(400).json({ error: 'Wholesale price must be > 0.' });

        const invoiceDate = new Date(b.MasterInvoiceDate);
        if (!Number.isFinite(invoiceDate.getTime())) return res.status(400).json({ error: 'Master invoice date is invalid.' });

        // Look up applicable campaigns (Special + Additional) for this Variant + invoice date
        const camps = await pool.request()
            .input('vid', sql.Int, booking.VehicleVariantID)
            .input('dt', sql.Date, invoiceDate)
            .query(`SELECT CampaignID, Name, IncentiveType, AmountPerCar, TaxTreatment
                    FROM dms_MasterIncentiveCampaigns
                    WHERE Status='Active'
                      AND (AppliesToVariantID = @vid OR AppliesToVariantID IS NULL)
                      AND EffectiveFrom <= @dt
                      AND (EffectiveTo IS NULL OR EffectiveTo >= @dt)`);

        const specialSum    = camps.recordset.filter(c => c.IncentiveType === 'Special').reduce((s, c) => s + Number(c.AmountPerCar), 0);
        const additionalSum = camps.recordset.filter(c => c.IncentiveType === 'Additional').reduce((s, c) => s + Number(c.AmountPerCar), 0);
        const standardAmt   = Number(booking.StandardIncentiveAmount) || 0;

        // Resolve system-account roles (GL posting gated on this)
        const required = ['VEHICLE_INVENTORY', 'MASTER_VEHICLE_PAYABLE',
                          'MASTER_INCENTIVE_RECEIVABLE', 'MASTER_INCENTIVE_INCOME'];
        const { resolved, missing } = await resolveRolesBatch(pool, required);
        const glPostingEnabled = missing.length === 0;

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            const current = await requireUploadedMasterInvoice(tx, bookingId, b.MasterInvoiceNo.trim(), invoiceDate.toISOString().slice(0,10));
            if(current.Status!==booking.Status || current.AllocatedVehicleID!==booking.AllocatedVehicleID)
                throw Object.assign(new Error('Booking changed. Refresh before processing the Master incentive.'), {status:409});
            // Insert Master accruals only after the saved invoice has been verified.
            const campaignIDs = camps.recordset.map(c => c.CampaignID);
            const accruals = [];

            if (standardAmt > 0) {
                const ar = await new sql.Request(tx)
                    .input('bid', sql.Int, bookingId)
                    .input('vid', sql.Int, booking.AllocatedVehicleID)
                    .input('amt', sql.Decimal(18, 2), standardAmt)
                    .input('base', sql.Decimal(18, 2), booking.NegotiatedPrice)
                    .input('tt', sql.NVarChar(30), booking.StandardIncentiveTaxTreatment)
                    .query(`DECLARE @newAccrual TABLE (AccrualID INT);
                            INSERT INTO dms_SalesIncentiveAccruals
                                (BookingID, VehicleID, EarnerType, IncentiveCategory,
                                 AmountAccrued, IncentiveBaseAmount, TaxTreatment, Status, AccruedAt)
                            OUTPUT INSERTED.AccrualID INTO @newAccrual
                            VALUES (@bid, @vid, 'Master', 'Standard', @amt, @base, @tt, 'Accrued', GETDATE());
                            SELECT AccrualID FROM @newAccrual`);
                accruals.push({ id: ar.recordset[0].AccrualID, category: 'Standard', amount: standardAmt });
            }
            if (specialSum > 0) {
                const ar = await new sql.Request(tx)
                    .input('bid', sql.Int, bookingId)
                    .input('vid', sql.Int, booking.AllocatedVehicleID)
                    .input('amt', sql.Decimal(18, 2), specialSum)
                    .input('camps', sql.NVarChar(sql.MAX), JSON.stringify(camps.recordset.filter(c => c.IncentiveType === 'Special')))
                    .query(`DECLARE @newAccrual TABLE (AccrualID INT);
                            INSERT INTO dms_SalesIncentiveAccruals
                                (BookingID, VehicleID, EarnerType, IncentiveCategory,
                                 AmountAccrued, MasterCampaignIDsJSON, Status, AccruedAt)
                            OUTPUT INSERTED.AccrualID INTO @newAccrual
                            VALUES (@bid, @vid, 'Master', 'Special', @amt, @camps, 'Accrued', GETDATE());
                            SELECT AccrualID FROM @newAccrual`);
                accruals.push({ id: ar.recordset[0].AccrualID, category: 'Special', amount: specialSum });
            }
            if (additionalSum > 0) {
                const ar = await new sql.Request(tx)
                    .input('bid', sql.Int, bookingId)
                    .input('vid', sql.Int, booking.AllocatedVehicleID)
                    .input('amt', sql.Decimal(18, 2), additionalSum)
                    .input('camps', sql.NVarChar(sql.MAX), JSON.stringify(camps.recordset.filter(c => c.IncentiveType === 'Additional')))
                    .query(`DECLARE @newAccrual TABLE (AccrualID INT);
                            INSERT INTO dms_SalesIncentiveAccruals
                                (BookingID, VehicleID, EarnerType, IncentiveCategory,
                                 AmountAccrued, MasterCampaignIDsJSON, Status, AccruedAt)
                            OUTPUT INSERTED.AccrualID INTO @newAccrual
                            VALUES (@bid, @vid, 'Master', 'Additional', @amt, @camps, 'Accrued', GETDATE());
                            SELECT AccrualID FROM @newAccrual`);
                accruals.push({ id: ar.recordset[0].AccrualID, category: 'Additional', amount: additionalSum });
            }

            // Vehicle update: record the Master invoice reference (voucher-id will be wired when GL posts)
            await new sql.Request(tx)
                .input('vid', sql.Int, booking.AllocatedVehicleID)
                .query(`UPDATE dms_Vehicle SET UpdatedAt=GETDATE() WHERE VehicleID=@vid`);

            // GL posting — if roles are mapped, create the Master invoice
            // voucher as Draft (Dr Master Incentive Receivable; Cr Master
            // Incentive Income). It does NOT auto-post (owner ask 2026-08-07)
            // — someone must review + Finalize it via the Voucher screen,
            // same as any other manual voucher. Special/Additional campaign
            // incentives go through their own accrual vouchers via the
            // incentive posting service if mapped — they're already saved as
            // accrual rows above with Status='Accrued'.
            let masterVoucherId = null;
            if (glPostingEnabled) {
                try {
                    const { postMasterInvoiceVoucher } = require('../services/salesMasterInvoicePostingService');
                    const posted = await postMasterInvoiceVoucher(bookingId, {
                        invoiceNo: b.MasterInvoiceNo.trim(),
                        invoiceDate,
                        wholesalePrice,
                        stdIncentive: standardAmt,
                    }, req.user, tx);
                    if (posted) {
                        masterVoucherId = posted.voucherId;
                        // Stamp the voucher link onto the Standard accrual row
                        // inserted above (this service call only posts the
                        // voucher — it no longer inserts its own accrual row).
                        const stdAccrual = accruals.find(a => a.category === 'Standard');
                        if (stdAccrual) {
                            await new sql.Request(tx)
                                .input('id',  sql.Int, stdAccrual.id)
                                .input('vid', sql.Int, posted.voucherId)
                                .input('vno', sql.NVarChar(20), posted.voucherNo)
                                .query(`UPDATE dms_SalesIncentiveAccruals
                                        SET AccrualVoucherID=@vid, AccrualVoucherNo=@vno
                                        WHERE AccrualID=@id`);
                        }
                    }
                } catch (glErr) {
                    if (glErr.code !== 'SYSTEM_ACCOUNT_NOT_CONFIGURED') throw glErr;
                    console.warn(`[sales] Master invoice GL posting SKIPPED — ${glErr.message}`);
                }
            }

            // Booking status: if a Draft voucher was actually created, the
            // booking stays MasterInvoicePending until someone finalizes
            // that voucher (finalizeController.js's POST_COMMIT_HOOKS.VOUCHER
            // advances it to MasterInvoicePosted from there). If there was
            // nothing to post (GL not configured yet, or no standard
            // incentive on this variant), there's nothing to wait for, so
            // advance immediately as before.
            const newStatus = ['Allocated','MasterInvoicePending'].includes(booking.Status)
                ? (masterVoucherId ? 'MasterInvoicePending' : 'MasterInvoicePosted') : booking.Status;
            await new sql.Request(tx).input('bid', sql.Int, bookingId).input('st', sql.NVarChar(30), newStatus)
                .query(`UPDATE dms_SalesBookings SET Status=@st, UpdatedAt=GETDATE() WHERE BookingID=@bid`);
            await new sql.Request(tx).input('id',sql.Int,bookingId)
                .query(`UPDATE dms_BookingMasterInvoices SET IncentiveProcessedAt=SYSUTCDATETIME() WHERE BookingID=@id`);

            const glIntent = masterVoucherId
                ? `GL voucher #${masterVoucherId} created as Draft — awaiting review + Finalize.${newStatus==='MasterInvoicePending' ? ' Booking awaits MasterInvoicePosted.' : ` Booking remains ${newStatus}.`}`
                : glPostingEnabled
                    ? `No Draft voucher needed (no standard incentive). Booking status: ${newStatus}.`
                    : `GL posting SKIPPED — unmapped roles: ${missing.join(', ')}. Admin must map via /accounting/setup. Booking status: ${newStatus}.`;
            await logTransition(tx, bookingId, booking.Status, newStatus, req.user,
                `Master invoice ${b.MasterInvoiceNo} recorded (${invoiceDate.toISOString().slice(0,10)}). Wholesale: PKR ${wholesalePrice.toLocaleString()}. Std incentive: ${standardAmt.toLocaleString()}, Special: ${specialSum.toLocaleString()}, Additional: ${additionalSum.toLocaleString()}. ${glIntent}`);

            await tx.commit();

            res.json({
                message: masterVoucherId
                    ? 'Master invoice recorded — GL voucher created as Draft, awaiting Finalize.'
                    : 'Master invoice recorded.',
                BookingID: bookingId,
                Status: newStatus,
                WholesalePrice: wholesalePrice,
                MasterInvoiceVoucherID: masterVoucherId,
                IncentiveAccrued: { standard: standardAmt, special: specialSum, additional: additionalSum, total: standardAmt + specialSum + additionalSum },
                ContributingCampaigns: camps.recordset,
                AccrualsCreated: accruals,
                GLPostingEnabled: glPostingEnabled,
                UnmappedRoles: missing,
            });
        } catch (err) { try { await tx.rollback(); } catch {} throw err; }
    } catch (err) {
        console.error('postMasterInvoice:', err);
        res.status(err.status || 500).json({ error: err.message });
    }
};

// =========================================================================
// DELIVERY — readiness check + approval (with partial-delivery co-sign per #13)
// =========================================================================

// GET /api/sales/bookings/:id/delivery-readiness — preflight check for the UI
/**
 * Master remittance position for a booking.
 *
 * Owner decision 2026-09-11. Two payment routes exist — the customer pays us
 * and we forward it, or the customer pays Master directly by pay order — and
 * both must add up to the VARIANT'S DEFINED RATE before the vehicle leaves.
 *
 * The reconciliation target is the variant's wholesale rate, NOT the booking's
 * negotiated price: Master's price for a chassis is Master's price, and any
 * discount given to the customer comes out of our own premium, never out of
 * what Master is owed.
 *
 * `remitted` includes current and legacy Master account balances, explicit
 * historical allocations and linked historical direct pay orders. Delivery
 * settles those same accounts, so readiness and posting agree.
 */
async function masterRemittancePosition(pool, bookingId) {
    const r = await pool.request().input('id', sql.Int, bookingId).query(`
        SELECT b.BookingID, b.IsHistorical, b.HistoricalMasterApprovedAmount, b.NegotiatedPrice, b.MasterPriceBeforeDiscount, b.MasterAgreedAmount, v.WholesalePrice, v.VariantCode, v.VariantName,
               veh.ChasisNo, veh.EngineNo
        FROM   dms_SalesBookings b
        LEFT   JOIN dms_VehicleVariant v   ON v.VariantID = b.VehicleVariantID
        LEFT   JOIN dms_Vehicle        veh ON veh.VehicleID = b.AllocatedVehicleID
        WHERE  b.BookingID = @id`);
    if (!r.recordset.length) return null;
    const row = r.recordset[0];

    // Fall back to the negotiated price only if the variant carries no rate —
    // better than silently reconciling to zero and waving everything through.
    const definedRate = masterAmountDue(row);

    const bvrGL = await resolveRole(pool, 'BOOKING_VARIANT_RECEIVABLE');
    if (!bvrGL) {
        const approvedAmount=row.IsHistorical?Number(row.HistoricalMasterApprovedAmount||0):0;
        return { definedRate, remitted: approvedAmount, ledgerRemitted: 0, approvedAmount,
                 shortfall: approvedAmount>0?Math.max(0,definedRate-approvedAmount):0,
                 enforceable: approvedAmount>0&&definedRate>0,
                 ChasisNo: row.ChasisNo, EngineNo: row.EngineNo,
                 VariantCode: row.VariantCode, VariantName: row.VariantName };
    }
    // A database error must propagate; it must not waive the Master gate.
    const position = await loadMasterPosition(pool, bookingId, bvrGL);
    const ledgerRemitted = Math.round(position.reduce((sum, account) => sum + account.Net, 0) * 100) / 100;
    const remitted = effectiveMasterPaid(row,ledgerRemitted);
    const shortfall = Math.round((definedRate - remitted) * 100) / 100;
    return {
        definedRate, remitted, ledgerRemitted,
        approvedAmount: row.IsHistorical ? Number(row.HistoricalMasterApprovedAmount||0) : 0,
        shortfall: shortfall > 0.01 ? shortfall : 0,
        enforceable: definedRate > 0,
        ChasisNo: row.ChasisNo, EngineNo: row.EngineNo,
        VariantCode: row.VariantCode, VariantName: row.VariantName,
    };
}
exports.masterRemittancePosition = masterRemittancePosition;

exports.deliveryReadiness = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const pool = await getPool();
        const r = await pool.request().input('id', sql.Int, id).query(`
            SELECT BookingID, Status, AllocatedVehicleID, NegotiatedPrice, AmountPaidToDate,
                   AllowPartialDelivery, PartialDeliveryApprovedByGM, PartialDeliveryApprovedByFinance
            FROM dms_SalesBookings WHERE BookingID=@id`);
        if (!r.recordset.length) return res.status(404).json({ error: 'Booking not found' });
        const b = r.recordset[0];

        const paidPct = b.NegotiatedPrice > 0 ? Number(b.AmountPaidToDate) / Number(b.NegotiatedPrice) * 100 : 0;
        const fullyPaid = paidPct >= 100;
        const reasons = [];
        if (!b.AllocatedVehicleID) reasons.push('Vehicle not allocated');
        if (b.AllocatedVehicleID) {
            const gate = await deliveryDocumentGate(pool, id, b.AllocatedVehicleID);
            if (gate.message) reasons.push(gate.message);
        }
        // Master Invoice is NOT a prerequisite for delivery (owner ask
        // 2026-08-07) — in the agency model the dealer never owns the
        // vehicle, so Master Invoice only affects the Master incentive
        // accrual, not the customer-facing delivery. Matches the set
        // issueGatePass itself has always accepted; this preflight check
        // was stricter than the actual action for no real reason.
        if (!['Allocated', 'MasterInvoicePosted', 'ReadyForDelivery'].includes(b.Status)) {
            reasons.push(`Status must be Allocated / MasterInvoicePosted / ReadyForDelivery (currently ${b.Status})`);
        }

        if (!fullyPaid) {
            if (!b.AllowPartialDelivery) reasons.push('Not fully paid AND AllowPartialDelivery flag is off');
            else {
                if (paidPct < 50) reasons.push(`Paid only ${paidPct.toFixed(1)}% — below the 50% partial-delivery floor`);
                if (!b.PartialDeliveryApprovedByGM) reasons.push('Partial delivery needs GM Sales approval');
                if (!b.PartialDeliveryApprovedByFinance) reasons.push('Partial delivery needs Finance Head approval');
            }
        }
        // Master must have the full defined rate before the chassis leaves.
        const mr = await masterRemittancePosition(pool, id);
        if (mr && mr.enforceable && mr.shortfall > 0) {
            reasons.push(
                `PKR ${mr.shortfall.toLocaleString('en-PK')} still to be remitted to Master — ` +
                `defined rate PKR ${mr.definedRate.toLocaleString('en-PK')}, sent so far PKR ${mr.remitted.toLocaleString('en-PK')}. ` +
                `Use "Pay Master Motors" first.`);
        }

        res.json({
            ready: reasons.length === 0,
            blockingReasons: reasons,
            paidPercentage: +paidPct.toFixed(2),
            fullyPaid,
            partialDeliveryEnabled: !!b.AllowPartialDelivery,
            gmApproved: !!b.PartialDeliveryApprovedByGM,
            financeApproved: !!b.PartialDeliveryApprovedByFinance,
            masterRemittance: mr,
        });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// POST /api/sales/bookings/:id/enable-partial-delivery  { Reason } — GM Sales action
exports.enablePartialDelivery = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const reason = req.body?.Reason?.trim();
        if (!reason) return res.status(400).json({ error: 'Reason is required.' });
        const pool = await getPool();
        await pool.request()
            .input('id', sql.Int, id)
            .input('reason', sql.NVarChar(sql.MAX), reason)
            .input('emp', sql.Int, req.user?.employeeId || null)
            .query(`UPDATE dms_SalesBookings
                    SET AllowPartialDelivery=1,
                        PartialDeliveryReason=@reason,
                        PartialDeliveryApprovedByGM=@emp,
                        UpdatedAt=GETDATE()
                    WHERE BookingID=@id`);
        res.json({ message: 'Partial delivery enabled — Finance Head co-sign still required.' });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// POST /api/sales/bookings/:id/finance-cosign  — Finance Head action
exports.financeCoSignPartial = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const pool = await getPool();
        const r = await pool.request().input('id', sql.Int, id).query(
            `SELECT AllowPartialDelivery, PartialDeliveryApprovedByGM FROM dms_SalesBookings WHERE BookingID=@id`);
        if (!r.recordset.length) return res.status(404).json({ error: 'Booking not found' });
        if (!r.recordset[0].AllowPartialDelivery || !r.recordset[0].PartialDeliveryApprovedByGM) {
            return res.status(409).json({ error: 'GM Sales must approve partial delivery first.' });
        }
        await pool.request()
            .input('id', sql.Int, id)
            .input('emp', sql.Int, req.user?.employeeId || null)
            .query(`UPDATE dms_SalesBookings
                    SET PartialDeliveryApprovedByFinance=@emp,
                        PartialDeliveryApprovedAt=GETDATE(),
                        UpdatedAt=GETDATE()
                    WHERE BookingID=@id`);
        res.json({ message: 'Finance Head co-signed' });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// Auto-creates a placeholder recovery plan when delivery proceeds without
// full payment. The plan holds a single installment due in 30 days; the
// recovery officer adjusts the schedule afterward. Shared between the
// immediate-close path here (GL not configured) and the deferred-close path
// in salesVoucherPostHookService.js (GL configured — waits for Finalize).
async function createRecoveryPlanIfNeeded(tx, bookingId, b, fullyPaid, user) {
    if (fullyPaid) return null;
    const remainder = Number(b.NegotiatedPrice) - Number(b.AmountPaidToDate);
    if (remainder <= 0.01) return null;
    const planIns = await new sql.Request(tx)
        .input('bid',   sql.Int,             bookingId)
        .input('rem',   sql.Decimal(18,2),   remainder)
        .input('json',  sql.NVarChar(sql.MAX),
               JSON.stringify([{ DueDate: addDaysISO(30), AmountDue: remainder, Notes: 'Auto-created at gate pass — adjust schedule.' }]))
        .input('cby',   sql.Int,             user?.employeeId || null)
        .input('cbyN',  sql.NVarChar(100),   user?.userName || null)
        .query(`DECLARE @triggerOutput TABLE ([RecoveryPlanID] INT);
INSERT INTO dms_SalesRecoveryPlans
                    (BookingID, TotalRemainingAtDelivery, InstallmentsJSON,
                     Status, CreatedByEmployeeID, CreatedByName)
                OUTPUT INSERTED.RecoveryPlanID INTO @triggerOutput
                VALUES (@bid, @rem, @json, 'Active', @cby, @cbyN);
SELECT [RecoveryPlanID] FROM @triggerOutput;`);
    const planId = planIns.recordset[0].RecoveryPlanID;
    await new sql.Request(tx)
        .input('pid', sql.Int,           planId)
        .input('bid', sql.Int,           bookingId)
        .input('due', sql.Date,          addDaysISO(30))
        .input('amt', sql.Decimal(18,2), remainder)
        .query(`INSERT INTO dms_SalesRecoveryInstallments
                    (RecoveryPlanID, BookingID, SeqNo, DueDate, AmountDue, Notes)
                VALUES (@pid, @bid, 1, @due, @amt, 'Auto-created at gate pass — adjust schedule.')`);
    return planId;
}

// POST /api/sales/bookings/:id/issue-gate-pass — final step, moves to Closed
// body: { GatePassNumber?, Notes? }
exports.issueGatePass = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const pool = await getPool();
        const bk = await pool.request().input('id', sql.Int, id).query(`
            SELECT BookingID, Status, AllocatedVehicleID, NegotiatedPrice, AmountPaidToDate,
                   AllowPartialDelivery, PartialDeliveryApprovedByGM, PartialDeliveryApprovedByFinance
            FROM dms_SalesBookings WHERE BookingID=@id`);
        if (!bk.recordset.length) return res.status(404).json({ error: 'Booking not found' });
        const b = bk.recordset[0];

        // Re-run readiness gate inside the request (UI may be stale)
        const paidPct = b.NegotiatedPrice > 0 ? Number(b.AmountPaidToDate) / Number(b.NegotiatedPrice) * 100 : 0;
        const fullyPaid = paidPct >= 100;
        if (!b.AllocatedVehicleID) return res.status(409).json({ error: 'Vehicle not allocated' });
        if (!['Allocated', 'MasterInvoicePosted', 'ReadyForDelivery'].includes(b.Status)) {
            return res.status(409).json({ error: `Status must be Allocated / MasterInvoicePosted / ReadyForDelivery (got ${b.Status})` });
        }
        const documentGate = await deliveryDocumentGate(pool, id, b.AllocatedVehicleID);
        if (documentGate.message) return res.status(412).json({ error: documentGate.message, missingDocuments: documentGate.missing });
        if (!fullyPaid) {
            if (!b.AllowPartialDelivery) return res.status(409).json({ error: 'Not fully paid and partial delivery not authorized.' });
            if (paidPct < 50) return res.status(409).json({ error: `Paid only ${paidPct.toFixed(1)}% — below floor.` });
            if (!b.PartialDeliveryApprovedByGM || !b.PartialDeliveryApprovedByFinance) {
                return res.status(409).json({ error: 'Partial delivery needs both GM Sales and Finance Head co-sign.' });
            }
        }

        // Owner decision 2026-09-11: the vehicle cannot leave until Master has
        // the full defined rate for the variant.
        //
        // BK-2026-0002 is why. The customer paid 8,617,980 in total — 50,000
        // into our bank and 8,567,980 straight to Master by pay order — but
        // only the pay order had reached Master. The gate pass checked the
        // CUSTOMER had paid, never that MASTER had been paid, so the car went
        // out while we still held 50,000. The delivery voucher settles what was
        // actually remitted, so that 50,000 stranded on the customer's account
        // with nothing to clear it against.
        //
        // Enforced here as well as in deliveryReadiness because the UI can be
        // stale, and this is the request that actually releases the vehicle.
        const mrGate = await masterRemittancePosition(pool, id);
        if (mrGate && mrGate.enforceable && mrGate.shortfall > 0) {
            return res.status(412).json({
                error: `PKR ${mrGate.shortfall.toLocaleString('en-PK')} has not been remitted to Master yet. `
                     + `The defined rate for ${mrGate.VariantCode || 'this variant'} is PKR ${mrGate.definedRate.toLocaleString('en-PK')} `
                     + `and PKR ${mrGate.remitted.toLocaleString('en-PK')} has been sent`
                     + (mrGate.ChasisNo ? ` against chassis ${mrGate.ChasisNo}` : '')
                     + `. Pay Master the balance before issuing the gate pass, otherwise the difference is left stranded on the customer's account.`,
                MasterShortfall: mrGate.shortfall,
                DefinedRate: mrGate.definedRate,
                RemittedToMaster: mrGate.remitted,
            });
        }

        // Resolve roles for delivery voucher posting (gated)
        const required = ['BOOKING_ADVANCE', 'BOOKING_RECEIVABLE', 'VEHICLE_SALES_REVENUE',
                          'VEHICLE_INVENTORY', 'COGS_VEHICLES', 'PREMIUM_INCOME'];
        const { resolved, missing } = await resolveRolesBatch(pool, required);
        const glPostingEnabled = missing.length === 0;

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            // Approval changes serialize with delivery; recheck under the booking lock.
            const lockedBooking = await new sql.Request(tx).input('bid',sql.Int,id)
                .query('SELECT BookingID,Status,NegotiatedPrice,AllocatedVehicleID FROM dms_SalesBookings WITH (UPDLOCK,HOLDLOCK) WHERE BookingID=@bid');
            const currentBooking = lockedBooking.recordset[0];
            if (!currentBooking || currentBooking.Status !== b.Status || Number(currentBooking.NegotiatedPrice) !== Number(b.NegotiatedPrice)
                || currentBooking.AllocatedVehicleID !== b.AllocatedVehicleID) {
                throw new Error('The booking price or status changed. Refresh before issuing the gate pass.');
            }
            const lockedDocuments = await deliveryDocumentGate(tx, id, currentBooking.AllocatedVehicleID);
            if (lockedDocuments.message) throw Object.assign(new Error(lockedDocuments.message), { statusCode: 412 });
            const lockedMaster = await masterRemittancePosition(tx,id);
            if (lockedMaster?.enforceable && lockedMaster.shortfall>0)
                throw new Error('Master payment approval or remittance changed. Refresh before issuing the gate pass.');
            const historicalApprovedRelease = lockedMaster?.approvedAmount>0 && lockedMaster.ledgerRemitted<lockedMaster.definedRate-0.01;
            // GL post FIRST — revenue recognition + COGS + premium (if any).
            // The service joins to dms_VehicleVariant to pull WholesalePrice
            // for the COGS leg. Voucher is created as Draft, not auto-posted
            // (owner ask 2026-08-07) — and for Gate Pass specifically, the
            // booking close still waits for voucher review + Finalize. The
            // issued gate pass now marks and locks the vehicle immediately.
            let deliveryVoucherId = null;
            if (glPostingEnabled) {
                try {
                    const { postDeliveryVoucher } = require('../services/salesDeliveryPostingService');
                    deliveryVoucherId = await postDeliveryVoucher(id, req.user, tx);
                } catch (glErr) {
                    if (glErr.code !== 'SYSTEM_ACCOUNT_NOT_CONFIGURED') throw glErr;
                    console.warn(`[sales] Delivery GL posting SKIPPED — ${glErr.message}`);
                }
            }

            let responseMessage;
            let bookingClosedNow = false;

            if (deliveryVoucherId) {
                // Vehicle delivery is immediate; accounting closure waits for finalization.
                await new sql.Request(tx)
                    .input('id', sql.Int, id)
                    .input('by', sql.Int, req.user?.employeeId || null)
                    .input('byN', sql.NVarChar(100), req.user?.userName || null)
                    .query(`UPDATE dms_SalesBookings
                            SET Status='GatePassIssued',GatePassIssuedAt=GETDATE(),DeliveredAt=COALESCE(DeliveredAt,GETDATE()),
                                UpdatedAt=GETDATE(), UpdatedByEmployeeID=@by, UpdatedByName=@byN
                            WHERE BookingID=@id`);
                await logTransition(tx, id, b.Status, 'GatePassIssued', req.user,
                    `Gate pass issued; vehicle delivered and locked. Delivery voucher #${deliveryVoucherId} is Draft; booking close waits for Finalize. ${fullyPaid ? 'Fully paid.' : `Partial delivery (${paidPct.toFixed(1)}% paid; remainder reclassified to receivable once closed).`}`);
                responseMessage = `Gate pass issued. Vehicle delivered and locked. Delivery voucher #${deliveryVoucherId} awaits review and Finalize before the booking closes.`;
            } else {
                // Nothing to wait for (GL not configured yet) — proceed
                // immediately, same as before this change.
                bookingClosedNow = true;
                await new sql.Request(tx)
                    .input('id', sql.Int, id)
                    .input('by', sql.Int, req.user?.employeeId || null)
                    .input('byN', sql.NVarChar(100), req.user?.userName || null)
                    .query(`UPDATE dms_SalesBookings
                            SET Status='Closed',
                                GatePassIssuedAt=GETDATE(),
                                DeliveredAt=COALESCE(DeliveredAt, GETDATE()),
                                ClosedAt=GETDATE(),
                                UpdatedAt=GETDATE(), UpdatedByEmployeeID=@by, UpdatedByName=@byN
                            WHERE BookingID=@id`);
                await logTransition(tx, id, b.Status, 'Closed', req.user,
                    `Gate pass issued. ${fullyPaid ? 'Fully paid.' : `Partial delivery (${paidPct.toFixed(1)}% paid; remainder reclassified to receivable).`} ${historicalApprovedRelease ? 'Historical Master payment approved without voucher matching; ledger entries unchanged.' : `GL posting SKIPPED — unmapped roles: ${missing.join(', ')}.`}`);

                await createRecoveryPlanIfNeeded(tx, id, b, fullyPaid, req.user);
            }

            // Write the actual gate pass (owner ask 2026-09-11: "issue gate
            // pass should be a print"). This flow closed the booking and marked
            // the vehicle Sold but never created a dms_GatePasses row — so
            // there was nothing to print, and vehicle deliveries never appeared
            // on the Gate Pass screen, which lists that table. Inside the same
            // transaction, so a pass can never exist for a delivery that rolled
            // back.
            const gpRes = await new sql.Request(tx)
                .query('SELECT NEXT VALUE FOR dbo.seq_GatePassNo AS n');
            const gatePassNo = 'GP-' + String(gpRes.recordset[0].n).padStart(5, '0');

            // A new vehicle has no registration number yet — it is chassis and
            // engine that identify it at the gate, so that is what goes on the
            // pass. dms_Vehicle carries no registration column at all.
            const veh = await new sql.Request(tx)
                .input('vid', sql.Int, b.AllocatedVehicleID)
                .query(`SELECT ChasisNo, EngineNo, Color FROM dms_Vehicle WHERE VehicleID=@vid`);
            const party = await new sql.Request(tx)
                .input('id', sql.Int, id)
                .query(`SELECT TOP 1 p.PartyName
                        FROM dms_SalesBookings bk
                        LEFT JOIN gen_PartiesInfo p ON p.PartyID = bk.PartyID
                        WHERE bk.BookingID=@id`);

            const gpIns = await new sql.Request(tx)
                .input('no',    sql.NVarChar(50),  gatePassNo)
                .input('dt',    sql.NVarChar(20),  'BOOKING')
                .input('did',   sql.Int,           id)
                .input('cust',  sql.NVarChar(200), party.recordset[0]?.PartyName || null)
                .input('reg',   sql.NVarChar(50),  veh.recordset[0]?.EngineNo || null)
                .input('ch',    sql.NVarChar(100), veh.recordset[0]?.ChasisNo || null)
                .input('reason',sql.NVarChar(40),  fullyPaid ? 'PAID_FULL' : 'CREDIT_PARTY')
                .input('inv',   sql.Decimal(18,2), Number(b.NegotiatedPrice) || 0)
                .input('rcv',   sql.Decimal(18,2), Number(b.AmountPaidToDate) || 0)
                .input('notes', sql.NVarChar(sql.MAX),
                       (req.body?.Notes || '') +
                       (fullyPaid ? '' : ` Partial delivery — ${paidPct.toFixed(1)}% paid.`))
                .input('by',    sql.Int,           req.user?.employeeId || req.user?.userId || 0)
                .input('byN',   sql.NVarChar(100), req.user?.userName || 'system')
                .query(`DECLARE @triggerOutput TABLE ([GatePassID] INT);
INSERT INTO dms_GatePasses
                            (GatePassNo, DocType, DocID, CustomerName, VehicleRegNo, VehicleChassis,
                             PassReason, AmountInvoiced, AmountReceived, Notes,
                             IssuedAt, IssuedBy, IssuedByName)
                        OUTPUT INSERTED.GatePassID INTO @triggerOutput
                        VALUES (@no, @dt, @did, @cust, @reg, @ch,
                                @reason, @inv, @rcv, @notes,
                                GETDATE(), @by, @byN);
SELECT [GatePassID] FROM @triggerOutput;`);

            await markVehicleDelivered(tx, { vehicleId: b.AllocatedVehicleID, bookingId: id, user: req.user });
            await tx.commit();
            res.json({
                message: responseMessage || (historicalApprovedRelease
                    ? 'Gate pass issued — historical Master payment approved; voucher matching optional.'
                    : 'Gate pass issued — booking closed'),
                BookingID: id,
                GatePassID: gpIns.recordset[0].GatePassID,
                GatePassNo: gatePassNo,
                // Returned in full so the caller can print immediately without a
                // second round trip to /gate-pass/:id — which lives behind
                // workshop_gatepass:view, a permission the sales managers who
                // issue these passes do not necessarily hold.
                GatePass: {
                    GatePassID:     gpIns.recordset[0].GatePassID,
                    GatePassNo:     gatePassNo,
                    DocType:        'BOOKING',
                    DocID:          id,
                    CustomerName:   party.recordset[0]?.PartyName || null,
                    VehicleRegNo:   veh.recordset[0]?.EngineNo || null,
                    VehicleChassis: veh.recordset[0]?.ChasisNo || null,
                    VehicleColour:  veh.recordset[0]?.Color || null,
                    PassReason:     fullyPaid ? 'PAID_FULL' : 'CREDIT_PARTY',
                    AmountInvoiced: Number(b.NegotiatedPrice) || 0,
                    AmountReceived: Number(b.AmountPaidToDate) || 0,
                    IssuedAt:       new Date().toISOString(),
                    IssuedByName:   req.user?.userName || 'system',
                },
                FullyPaid: fullyPaid,
                DeliveryVoucherID: deliveryVoucherId,
                BookingClosed: bookingClosedNow,
                PendingReview: !bookingClosedNow,
                PartialDeliveryRemainder: fullyPaid ? 0 : (Number(b.NegotiatedPrice) - Number(b.AmountPaidToDate)),
                GLPostingEnabled: glPostingEnabled,
                UnmappedRoles: missing,
            });
        } catch (err) { try { await tx.rollback(); } catch {} throw err; }
    } catch (err) {
        console.error('issueGatePass:', err);
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

// =========================================================================
// DRAFT VOUCHERS — sales-module vouchers awaiting review + Finalize
// =========================================================================
// Every SourceDocType a sales posting service can stamp on a voucher header.
// All five stop at Draft for review now (owner ask 2026-08-07).
const SALES_VOUCHER_SOURCE_TYPES = [
    'MASTER_INVOICE', 'MASTER_BOOKING_INC', 'SALES_PAYMENT', 'SALES_DELIVERY',
    'SALES_INCENTIVE_ACCRUAL', 'SALES_INCENTIVE_DISB',
];

// GET /api/sales/draft-vouchers — everything awaiting review before it hits the GL
exports.listDraftVouchers = async (req, res) => {
    try {
        const pool = await getPool();
        const placeholders = SALES_VOUCHER_SOURCE_TYPES.map((_, i) => `@t${i}`).join(',');
        const request = pool.request();
        SALES_VOUCHER_SOURCE_TYPES.forEach((t, i) => request.input(`t${i}`, sql.NVarChar(20), t));
        const r = await request.query(`
            SELECT v.VoucherID, v.VoucherNo, vt.Title AS VoucherType, v.VoucherDate, v.TotalAmount,
                   v.SourceDocType, v.SourceDocID AS BookingID, v.CreatedByName, v.EntryUserDateTime,
                   b.BookingNo, p.PartyName AS CustomerName, veh.ChasisNo
            FROM data_FinanceVoucherInfo v
            JOIN GLVoucherType vt ON v.VoucherTypeID = vt.Voucherid
            LEFT JOIN dms_SalesBookings b ON b.BookingID = v.SourceDocID
            LEFT JOIN gen_PartiesInfo p ON p.PartyID = b.PartyID
            LEFT JOIN dms_Vehicle veh ON veh.VehicleID = b.AllocatedVehicleID
            WHERE v.Status = 'Draft' AND v.SourceDocType IN (${placeholders})
            ORDER BY v.VoucherDate DESC, v.VoucherID DESC`);
        res.json(r.recordset);
    } catch (err) {
        console.error('listDraftVouchers:', err);
        res.status(500).json({ error: err.message });
    }
};

/**
 * POST /api/sales/bookings/:id/swap-vehicle   body: { VehicleID, Reason }
 *
 * Putting a booking on a different vehicle, at any stage.
 *
 * Owner ask 2026-10-02: an admin must be able to correct the allocated
 * vehicle even after the gate pass has been issued. The ordinary route cannot
 * do it -- allocate refuses a booking that already has a vehicle, and
 * unallocate only works from Allocated -- so once a booking reached
 * GatePassIssued the vehicle was fixed.
 *
 * Unlike allocate, this does NOT move the booking's stage. A booking that had
 * its gate pass issued still has it; only the vehicle underneath changes.
 * Sending it back to Allocated would undo a delivery that really happened.
 *
 * What it will not do:
 *   - put the booking on a vehicle of a different variant. The price was
 *     negotiated for the variant, and quietly swapping it changes what the
 *     customer owes.
 *   - take a vehicle that belongs to another booking.
 *
 * What it cannot do, and says so: documents already posted or printed -- the
 * master invoice, the delivery voucher, the gate pass -- carry the OLD
 * chassis number. Changing the allocation does not rewrite them. They are
 * listed back so the admin knows what still has to be corrected by hand.
 */
exports.swapAllocatedVehicle = async (req, res) => {
    const bookingId = parseInt(req.params.id);
    const vehicleId = parseInt(req.body?.VehicleID);
    const reason = String(req.body?.Reason || '').trim();

    if (!Number.isInteger(bookingId) || !Number.isInteger(vehicleId)) {
        return res.status(400).json({ error: 'Which booking, and which vehicle?' });
    }
    if (reason.length < 5) {
        return res.status(400).json({ error: 'Say why the vehicle is being changed — it goes on the record.' });
    }

    try {
        const pool = await getPool();

        const booking = (await pool.request().input('id', sql.Int, bookingId).query(`
            SELECT b.BookingID, b.BookingNo, b.Status, b.AllocatedVehicleID, b.VehicleVariantID,
                   v.ChasisNo AS CurrentChasisNo
            FROM   dms_SalesBookings b
            LEFT   JOIN dms_Vehicle v ON v.VehicleID = b.AllocatedVehicleID
            WHERE  b.BookingID = @id`)).recordset[0];
        if (!booking) return res.status(404).json({ error: 'Booking not found.' });
        const locked = await pool.request().input('v', sql.Int, booking.AllocatedVehicleID)
            .query(`SELECT v.VehicleID FROM dms_Vehicle v WHERE v.VehicleID=@v AND ${vehicleDeliveryLockedSql('v')}`);
        if (locked.recordset.length) return res.status(423).json({ error: DELIVERY_LOCK_MESSAGE });
        if (!booking.AllocatedVehicleID) {
            return res.status(409).json({
                error: 'This booking has no vehicle allocated yet. Allocate one the normal way.' });
        }
        if (booking.AllocatedVehicleID === vehicleId) {
            return res.status(409).json({ error: 'That is already the vehicle on this booking.' });
        }

        const vehicle = (await pool.request().input('v', sql.Int, vehicleId).query(`
            SELECT v.VehicleID,v.VariantID,v.Status,v.CurrentBookingID,v.ChasisNo,
                   CASE WHEN ${vehicleDeliveryLockedSql('v')} THEN 1 ELSE 0 END AS IsDeliveryLocked
            FROM dms_Vehicle v WHERE v.VehicleID = @v`)).recordset[0];
        if (!vehicle) return res.status(404).json({ error: 'That vehicle does not exist.' });
        if (vehicle.IsDeliveryLocked) return res.status(423).json({ error: DELIVERY_LOCK_MESSAGE });
        if (vehicle.VariantID !== booking.VehicleVariantID) {
            return res.status(409).json({
                error: 'That vehicle is a different variant from the one booked. '
                     + 'The price was agreed for the booked variant, so the booking would no longer match '
                     + 'what the customer owes.' });
        }
        if (vehicle.CurrentBookingID && vehicle.CurrentBookingID !== bookingId) {
            return res.status(409).json({
                error: `That vehicle is already on booking #${vehicle.CurrentBookingID}.` });
        }

        // Everything that already names the old chassis and will not change.
        const stale = (await pool.request().input('id', sql.Int, bookingId).query(`
            SELECT v.VoucherNo AS Ref, v.SourceDocType AS Kind
            FROM   data_FinanceVoucherInfo v
            WHERE  v.Status = 'Posted' AND v.ReversesVoucherID IS NULL
              AND  v.SourceDocID = @id
              AND  v.SourceDocType IN ('MASTER_INVOICE', 'SALES_DELIVERY')
            UNION ALL
            SELECT g.GatePassNo, 'GATE_PASS'
            FROM   dms_GatePasses g
            WHERE  g.DocType = 'BOOKING' AND g.DocID = @id AND g.RevokedAt IS NULL`)).recordset;

        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            // The old vehicle goes back on the yard.
            await new sql.Request(tx).input('v', sql.Int, booking.AllocatedVehicleID)
                .input('actor',sql.NVarChar(100),req.user?.userName || 'system').input('emp',sql.Int,req.user?.employeeId || null).query(`
                UPDATE dms_Vehicle SET CurrentBookingID = NULL, Status = ${allocatedStockPositionSql('dms_Vehicle')}, UpdatedAt = GETDATE(),UpdatedByName=@actor,UpdatedByEmployeeID=@emp
                WHERE  VehicleID = @v`);

            await new sql.Request(tx)
                .input('v', sql.Int, vehicleId)
                .input('b', sql.Int, bookingId)
                .input('actor',sql.NVarChar(100),req.user?.userName || 'system').input('emp',sql.Int,req.user?.employeeId || null)
                .query(`UPDATE dms_Vehicle SET CurrentBookingID = @b, Status = 'Allocated', UpdatedAt = GETDATE(),UpdatedByName=@actor,UpdatedByEmployeeID=@emp
                        WHERE VehicleID = @v`);

            // The booking keeps its stage; only the vehicle moves.
            await new sql.Request(tx)
                .input('b', sql.Int, bookingId)
                .input('v', sql.Int, vehicleId)
                .query(`UPDATE dms_SalesBookings SET AllocatedVehicleID = @v, UpdatedAt = GETDATE()
                        WHERE BookingID = @b`);

            await logAudit(tx, {
                bookingId, entityType: 'Booking', entityId: bookingId,
                action: 'SwapVehicle',
                oldValue: { VehicleID: booking.AllocatedVehicleID, ChasisNo: booking.CurrentChasisNo },
                newValue: { VehicleID: vehicleId, ChasisNo: vehicle.ChasisNo },
                actor: req.user, notes: reason,
            });
            await tx.commit();
        } catch (err) {
            try { await tx.rollback(); } catch { /* already gone */ }
            throw err;
        }

        res.json({
            message: `${booking.BookingNo} is now on ${vehicle.ChasisNo}.`,
            PreviousChasisNo: booking.CurrentChasisNo || null,
            ChasisNo: vehicle.ChasisNo,
            // Named, not hidden: these still carry the old chassis.
            stillNamingOldVehicle: stale.map(s => `${s.Ref} (${s.Kind})`),
        });
    } catch (err) {
        console.error('swapAllocatedVehicle:', err);
        res.status(err.number === 51061 ? 423 : 500).json({ error: err.message });
    }
};
