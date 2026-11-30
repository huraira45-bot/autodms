# Chassis receipt workflow

New chassis are registered At Master. For Booked stock, allocate the chassis from the booking before recording In Transit. Open Allocation stock can progress without a customer booking. Both types must pass through In Transit before At Dealer.

In Vehicle Inventory, edit the chassis, select its next stage, and enter the actual Pakistan date and time. Dates are required, future times are rejected and arrival cannot predate dispatch. A legacy In Transit chassis without a saved dispatch date requires its actual earlier dispatch date when recording arrival. Existing dates and statuses are not rewritten by migration.

The booking assignment remains linked while the physical stage changes. Releasing or swapping a booking preserves the old chassis's physical location. Allocation screens include At Master vehicles. Assignment reports count linked vehicles independently of their physical stage.

A booking gate pass requires the allocated vehicle to have reached At Dealer. The gate-pass transaction marks that exact chassis Delivered, sets its delivery timestamp and locks editing, deletion and reallocation, even while its delivery voucher awaits finalization. Existing authorized delivery-correction/reopen workflows remain separate.

Migration 177_vehicle_receipt_workflow.sql adds nullable ReceiptStage/InTransitAt columns and a receipt-events table. It does not invent dates or rewrite legacy data. Receipt events retain both the entered actual time and server-recorded UTC time. Receiving a chassis does not post accounting vouchers.

Apply migration 177 before starting the updated server, rebuild the frontend and restart PM2. Do not bulk-update existing inventory stages. Regression tests cover skipped stages, actual dates, ownership, locks, transaction rollback, open-allocation arrival and gate-pass delivery.

SQL validation passed on the isolated local development SQL Server with rollback: open allocation transit/arrival dates, booked allocation requirement, arrival-before-gate-pass guard, delivery lock, unchanged original vehicle rows and finance-voucher count. Production was not used for test fixtures.
