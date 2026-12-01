# Chassis receipt workflow

New chassis start In Transit. For Booked stock, search by booking number, DMS number or customer in Receive Chassis and select the relevant booking. Creation, allocation and the actual transit date are saved in one transaction. Open Allocation stock can be created without a booking. Neither type can be created directly At Dealer. Existing At Master records can still move forward using the legacy transition.

In Vehicle Inventory, edit the chassis, select its next stage, and enter the actual Pakistan date and time. Dates are required, future times are rejected and arrival cannot predate dispatch. A legacy In Transit chassis without a saved dispatch date requires its actual earlier dispatch date when recording arrival. Existing dates and statuses are not rewritten by migration.

The booking assignment remains linked while the physical stage changes. Releasing or swapping a booking preserves the old chassis's physical location. The separate booking allocation screen still supports legacy At Master vehicles. Assignment reports count linked vehicles independently of their physical stage.

A booking gate pass requires the allocated vehicle to have reached At Dealer. The gate-pass transaction marks that exact chassis Delivered, sets its delivery timestamp and locks editing, deletion and reallocation, even while its delivery voucher awaits finalization. Existing authorized delivery-correction/reopen workflows remain separate.

Migration 177_vehicle_receipt_workflow.sql adds nullable ReceiptStage/InTransitAt columns and a receipt-events table. It does not invent dates or rewrite legacy data. Receipt events retain both the entered actual time and server-recorded UTC time. Receiving a chassis does not post accounting vouchers.

Apply migration 177 before starting the updated server, rebuild the frontend and restart PM2. Do not bulk-update existing inventory stages. Regression tests cover skipped stages, actual dates, ownership, locks, transaction rollback, open-allocation arrival and gate-pass delivery.

SQL validation passed on the isolated local development SQL Server with rollback: open allocation transit/arrival dates, booked allocation requirement, arrival-before-gate-pass guard, delivery lock, unchanged original vehicle rows and finance-voucher count. Production was not used for test fixtures.

Vehicle Inventory shows the recorded In Transit (InTransitAt), At Dealer (ReceivedAt), and Delivered (SoldDeliveredAt) dates in the table, printout and Excel export. Missing dates stay blank in exports and appear as a dash on screen; creation dates are never substituted. Clear In stock only to include delivered vehicles.

An owner-authorized workbook import may defer missing allocation documents using a trusted internal service option; HTTP request fields cannot enable it. The allocation audit names the missing documents and reason. Gate-pass readiness and issuance require active CNIC documents and, for Booked stock, PBO documents. Issuance rechecks under transaction locks before any delivery voucher or gate pass is created.

Vehicle Inventory Days in Stock counts calendar days from InTransitAt to today in Pakistan time, starting at zero on the dispatch date. ReceivedAt does not reset the age. Missing transit dates produce a dash on screen and blank export values.

Average Aging is the arithmetic mean of Days in Stock for all vehicles matching the report filters, not just the current display page. Zero-day vehicles count; vehicles missing transit dates are excluded. With no known ages, the summary displays a dash.
