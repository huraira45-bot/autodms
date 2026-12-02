# Vehicle deliveries: daily and monthly

Open **Sale Module Reports > Vehicle Deliveries - Daily & Monthly** (`/reports/sales/vehicle-deliveries`). Select a day or month to view delivered-car totals, daily totals including zero-delivery days, model/variant counts and individual booking/customer/chassis/gate-pass details. Click a day to drill into its vehicles. Search by booking, DMS booking number, customer, CNIC or chassis. Printing and CSV include all matching details, independent of pagination.

**All booking types count together.** There is no historical/regular exclusion, and old cached `history` parameters are ignored. A vehicle is delivered when its valid vehicle-sales gate pass is issued. Delivery date is the gate-pass issue date, not the booking date, allocation date or a separately entered historical delivery date.

Count each booking once, using its first active `BOOKING` gate pass. Printing again does not add a delivery or move it to another day. Revoked passes and passes invalidated by a completed delivery reopen are excluded. A new valid gate pass after reopening counts on its new issue date. A cancelled booking with a retained valid gate pass remains counted. Delivery/header status without an actual issued gate-pass record does not fabricate a delivery.

This report is read-only and uses existing `sales_reports` or `report:booking_register` access. No migration, booking, inventory or accounting changes are required.

Verification: 16 focused tests cover date boundaries, leap years, totals, safe search, gate-pass evidence and ignored legacy history filters. Read-only live SQL independently reconciled 1 December 2026 to five distinct active gate passes, including the two historical bookings previously excluded. A regular-only legacy request also returns all five. Browser checks verify daily/monthly drill-down, pagination and full A4 printing.
