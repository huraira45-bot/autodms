# Booking services: Insurance, Tracker and Registration

Create service vendors under Vehicle Sales > Service Vendors. No vendor account is selected. Vendors may cover one service or all three; deactivate vendors to preserve history.

At any stage of a non-cancelled booking, Insurance, Tracker and Registration buttons are available. Gate-pass issuance is not required. A service sale requires an active vendor for the selected service, any active employee (including employees outside the Sales Executive roster), receipt date, amount, receiving bank, reference and payment proof. Upload a file or use the existing scanner. Customer must have a linked accounting account; plain-name historical bookings need a customer/account link before financial service sales.

Receipt creates a **Draft BRV**: debit receiving bank; credit the booking customer. Vehicle payments, vehicle booking totals and Master remittances are not changed.

In Vehicle Sales > Service Vendor Bills & Settlement, record vendor, bill number/date and bill amount. Vendor bill scan is optional. A bill cannot exceed its receipt: losses require separately agreed accounting treatment. Each service receipt has one bill and one settlement. Multiple services may be sold against a delivered booking.

In Accounting Setup > System Accounts, configure:
- BOOKING_SERVICE_VENDOR_CLEARING: shared vendor clearing account.
- BOOKING_SERVICE_SURPLUS: dealership's 50% of positive surplus.
The salesperson must have an Employee Account configured in HR. No accounts are created automatically.

After Accounts finalizes the receipt, create the Draft vendor BPV and allocation JV. Finalize in this order:
1. BRV: debit bank / credit customer for the received amount.
2. BPV: debit shared vendor clearing / credit selected payment bank for vendor bill amount.
3. JV: debit customer for full receipt / credit vendor clearing for bill / credit employee account for 50% surplus / credit dealership surplus for remaining 50%.

Example: customer receipt 10,000, vendor bill 8,000: employee credit 1,000, dealership credit 1,000. Zero surplus creates no incentive lines. An indivisible one-paisa rounding remainder goes to dealership; employee share rounds down to a paisa.

Vouchers stay Draft until Accounts finalizes. SQL guards require the posting order, reject changed voucher entries, and prevent detaching vouchers from their service. Ordinary voucher reversal proceeds JV, then BPV, then BRV; report earned amounts track voucher statuses and disappear if settlement is reversed. Service records cannot be deleted or financially edited after settlement vouchers exist. Reversal does not automatically create replacement service receipts.

Three separately permissioned reports in Sale Module Reports: Service Vendor Report, Service Salesperson Report and Service Incentive Sheet. Each supports receipt date range, vendor, salesperson, service and booking/DMS/customer search, CSV export and A4 landscape print. Recorded receipts include drafts; posted receipts and earned incentive are separately labelled. Incentive becomes earned only when all three vouchers are Posted. Incentive sheet records entitlement; no automatic employee disbursement or salary changes occur.

Migration: 186_booking_services.sql. No accounts are preselected and no existing booking or voucher data is reconciled by deployment.

Service voucher header and line narrations include customer name, vehicle variant, allocated chassis (or "not allocated"), full BK booking number and service reference. An audited narration-only repair script is available: `node scripts/refresh-booking-service-narrations.js --voucher BRV-3605 --drafts` previews; add `--commit --report <new-json-path>` to save before/after records and commit. Amounts, accounts, posting dates and statuses are checked unchanged.
