# CRO appointments and reports

## Appointment entry

Open **CRM / CRO > CRO Appointments**. Search existing workshop customers by name or vehicle registration, or type the customer's name, phone, vehicle name/model and registration directly. Select workshop department, appointment date/time and purpose. Select a service campaign if relevant and valid on that appointment date.

**Appointment entry never creates or edits workshop customers or workshop vehicles.** A selected existing customer is an optional reference only. Staff create workshop customer/vehicle data separately when the customer arrives.

Job cards match an appointment by **normalized vehicle registration and visit date**, independent of customer ID or job-card department. Spaces, hyphens and letter case are ignored. One Scheduled appointment is allowed per vehicle/date, preventing ambiguous automatic attribution. The appointment becomes Arrived and links to one job card; desk/tablet creation and desk saves claim the visit transactionally. Subsequent customer/department corrections are allowed, but changing the linked vehicle or visit date is refused. Existing appointment customers created under the previous behavior are retained; this update does not delete historical workshop records.

Appointment identification appears on workshop/tablet job-card screens and related work-order, estimate, credit, GST/PST, depreciation, QC and workshop gate-pass prints. Campaign selection records visit purpose; existing eligibility checks still determine discounts when applying a campaign to the job card.

## No-show rescheduling

Mark a Scheduled appointment **No-show**, then select **Reschedule**. Enter the next appointment date and time and choose a campaign valid on the new date, or No campaign. The next visit must be later than the missed visit.

The original appointment stays NoShow with its original date/time. A new Scheduled appointment links back to it, preserving attendance history. The old row shows its next appointment number/date/time; the next row identifies the original no-show. A no-show can have only one next appointment. If that next visit is also missed, it can be marked NoShow and rescheduled in turn. Duplicate or already-arrived visits cannot be rescheduled.

## Separate reports and permissions

Both reports are under **Reports > Customer Relations (CRO)**, with independent controls in **Admin Rights > REPORTS - CUSTOMER RELATIONS (CRO)**:

| Report | Route | Permission |
| --- | --- | --- |
| Appointment Arrivals | `/reports/cro/appointment-arrivals` | `report:cro_appointment_arrivals` |
| Appointment Revenue | `/reports/cro/appointment-revenue` | `report:cro_appointment_revenue` |

Grant either report or both. CRO Appointments, CRO Workspace, CRO Admin and legacy CRO Reports permissions do not implicitly grant these new report permissions. Administrator retains the normal role bypass. Migration 180 initially grants both report keys only to Administrator.

Arrivals shows customers expected by date/time, department, campaign, purpose, visit status and follow-up details. **It does not query financial lines or return revenue values**, even if a caller supplies a revenue flag. The appointment management screen likewise contains no revenue fields.

Revenue shows finalized linked job-card net labour, parts and sublet business after discounts, excluding tax. Draft jobs contribute zero. This measures invoiced workshop business, not cash collection or profit. Appointment dates control the date filters. Both reports support date range, department/status and customer/registration/phone search, CSV and A4 landscape printing. Neither report contains the appointment creation form. The old combined-report URL redirects to Arrivals and enforces the new permission.

## Deployment and verification

Apply only `180_cro_appointment_rescheduling.sql` before restarting this version. It makes appointment customer references optional, replaces the Scheduled vehicle/day unique key, adds follow-up links, and grants the two report permissions to Administrator. It makes no accounting postings and does not write workshop customer or vehicle records. Conflicting existing Scheduled vehicle/day duplicates must be reviewed before migration.

Unit tests cover separate route-level permissions, absence of financial data in arrivals, no workshop customer/vehicle creation, vehicle/date matching, rescheduling guards, campaign validity and duplicate rollback. A local SQL rollback integration verifies nullable-customer appointment entry, unchanged workshop checksums, matching an independently selected workshop customer by registration, no-show history preservation, next-visit linking and unchanged accounting. Isolated browser checks cover the rescheduling dialog, saved next date/time and arrivals-only versus revenue-only users. No production test appointments are created.
