# Booking payment services and tracker installation

Booking Payment Status displays Insurance, Registration and Tracker as Done when at least one original customer service BRV of that type is Posted. Draft, voided and reversed receipts do not count. Reversing one receipt does not clear Done when another posted receipt remains. Service and vehicle payment amounts are independent.

Tracker installation has a separate Installed / Not installed column. At the end of each row, authorized users can record tracker company, installer name, actual installation date and mobile number. All four are required. No service receipt or gate pass is required to record an actual installation. Future installation dates are rejected. Details are included in CSV export, and service/installation status columns fit A4 landscape print. Actions are hidden when printing.

Vehicle Sales > Tracker Installation provides the same form and a booking/DMS/customer/chassis search. Role Permissions > Vehicle Sales > Tracker Installation has separate View / Insert / Edit / Delete rights. Report access alone never grants write access. Existing installed details may be viewed from the report. Deletion requires a reason, retains an audit snapshot and changes the report to Not installed. Every save/remove is audited; version checks reject stale forms and remain effective through removal/re-entry.

The form writes only installation metadata and its audit trail. It does not change booking status, vehicle status, amounts, vouchers, ledger entries, staff incentives or salary.

Apply migration 187_booking_tracker_installations.sql before deploying the report query. The new tables start empty. No existing installations or services are fabricated.
