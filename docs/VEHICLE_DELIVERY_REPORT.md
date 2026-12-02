# Vehicle deliveries: daily and monthly

Open **Sale Module Reports > Vehicle Deliveries - Daily & Monthly** (`/reports/sales/vehicle-deliveries`). Select a particular day or month. A month shows its delivered-car count, daily totals including zero-delivery days, a model/variant breakdown and individual booking/customer/chassis details. Click a day to drill into its vehicles. Search by booking number, DMS booking number, customer name, CNIC or chassis. Print and CSV export include the full matching detail list rather than only the current page.

The default is actual deliveries from regular bookings. Historical records are available separately or together through the Records filter; their counts remain distinguishable.

Counting uses the recorded booking DeliveredAt, then GatePassIssuedAt, then the latest active booking gate pass. If those dates are absent, the linked vehicle's recorded SoldDeliveredAt can supply the date only when it is Delivered/Sold and still belongs to that booking. Booking or allocation dates alone never count. Dates are literal SQL wall-clock calendar dates, with an inclusive start and exclusive next-day/next-month boundary. Multiple gate passes do not duplicate a booking. Completed delivery reopens exclude the old delivery; re-delivery becomes countable with its new date. A cancellation that retains physical delivery history remains counted.

This report is read-only. Existing `sales_reports` or `report:booking_register` permissions grant access; no migration or extra permission grant is required. No booking, inventory or accounting records are changed.

Validation: 16 focused tests cover date boundaries/leap years, validation, summary totals, historical/reopened exclusions and parameterized search. Read-only live SQL verified unique booking rows and reconciled daily/detail totals for November, December and a single day. Isolated browser checks covered month/day switching, daily drill-down, pagination and all 62 detail rows in a seven-page A4 landscape PDF with no clipped words. New files pass ESLint; frontend build, migration integrity and source security checks pass.
