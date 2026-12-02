# CRO appointments

Open **CRM / CRO > CRO Appointments** to schedule a workshop visit. The separate **Appointment Arrivals & Revenue** screen is available in the same module and through CRO Reports.

Search existing workshop customers by customer name or vehicle registration. Results include saved workshop vehicles and registrations from previous job cards. Selecting a customer preserves their existing customer details. For a new customer, enter their name, vehicle model/name and registration; phone is optional. Saving creates the workshop customer and vehicle together with the appointment in one transaction.

Select the required workshop Business Unit/department, appointment date and expected arrival time, and enter remarks/purpose. For campaign visits, select an active service campaign valid on the appointment date. Campaign selection records the purpose of the visit; it does not apply discounts automatically or bypass campaign eligibility checks.

## Matching a job card

A newly created desk or tablet job card automatically claims a Scheduled appointment when all four match:

- Workshop customer ID.
- Vehicle registration (case, spaces and hyphens ignored).
- Job card ReceiptDate calendar date.
- Workshop Business Unit/department.

The appointment becomes Arrived and stores the JobCardID. Claiming runs inside the job-card save transaction with database locking; one appointment cannot credit two job cards. Only one Scheduled appointment can exist for the same customer, registration, department and day. Cancelled/no-show appointments are excluded from matching. A linked job card cannot silently change its customer, registration, department or visit date. Existing job cards are not backfilled merely because someone schedules a later appointment.

The desk form shows a matching appointment before saving. Appointment identification appears on job-card/work-order prints, tablet estimate prints, credit invoices, GST and PST invoices, depreciation invoices, QC checksheets and workshop gate passes. The tablet job-card screen also shows the appointment. Unsigned tablet estimates show the appointment matching their creation date; after signing, the persisted job-card link is used.

## Reports

The arrival report defaults to today in Asia/Karachi. Filter an appointment date range, department, status and customer/registration/phone text. It lists expected arrival time, customer and vehicle, purpose, campaign, status and linked job card. The same result can be printed on A4 landscape or exported to CSV.

Revenue is net labour plus parts plus sublet after discounts, excluding tax, from finalized linked job cards. Draft jobs contribute zero revenue. Each job card is attributed once. This is workshop business generated, not profit or cash collected. Dates filter the appointment date, rather than invoice finalization date.

Scheduled appointments may be cancelled with a reason or marked NoShow. A no-show can be restored if there is no conflicting Scheduled appointment. Linked Arrived appointments cannot be cancelled through this screen.

## Access and deployment

`cro_appointments` is available in Admin Rights. CRO Workspace and CRO Admin permissions also permit scheduling; CRO Reports grants read-only access. Workshop job-card permissions permit the matching preview. Every endpoint enforces its permission on the server; Administrator bypass follows existing middleware.

Apply only `179_cro_appointments.sql` before restarting the updated backend. The migration is additive/idempotent and adds the appointment table, constraints, lookup indexes and Administrator's appointment permission. No historical appointments are fabricated, and no financial records are changed.

## Verification

30 focused tests cover payload validation, invalid calendar dates/times, matching identities, idempotence, cancellation restrictions, campaign validity and revenue. The complete backend suite passed (64 suites, 1,247 tests). A local SQL integration transaction verified creating a customer/vehicle/appointment, matching a visit once, excluding a wrong date, finalized revenue and protected identity changes; all fixtures and DDL were rolled back and finance checksums stayed unchanged. An isolated browser check exercised the built React entry screen and report using mock data, and generated a multipage A4 PDF. No production test appointments were inserted.

New appointment files pass ESLint. The repository lint gate still reports the pre-existing BookingPaymentReport.jsx option-loading effect issue; that report and the lint baseline were not changed.
