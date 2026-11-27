# Owner-confirmed historical balances in Booking Payment Status

Explicit, audited historical settlement confirmations can clear customer and Master report balances without generating accounting vouchers. The report now reads the latest OwnerConfirmedHistoricalSettlement audit event per booking where Mode is HistoricalNoLedger and the recorded BookingDate exactly matches the booking effective date (BookingDate, falling back to CreatedAt).

CustomerSettledAmount and MasterSettledAmount are confirmed totals, not additional receipts. The report uses the greater of existing paid figures and the confirmed total. Without a valid confirmation, existing payment and reversal calculations are unchanged, including negative positions. A later price increase can create a remaining balance above the earlier confirmed amount; a changed booking date does not inherit its old confirmation.

Rows using confirmation amounts are labelled Historical settlement. CSV/Excel export includes actual recorded customer receipts, posted Master remittances, settlement totals, confirming actor and confirmation date separately. Existing customer/vehicle booking data, actual payments, vouchers, GL/party ledger, documents, stock and workflow status are not modified by the report feature. This does not create accounting receipts or change operational gate-pass/payment validation.

Writing confirmations is an owner-authorized maintenance operation, not a new user-accessible API. The audit event retains the original report position, confirmed amounts, period, batch identifier, actor and reason. Date boundaries and exclusions are validated before recording any batch. Individual confirmations do not affect bookings without such an event.

Validation: 71 tests passed across bookingPaymentReport, bookingBalanceSettlement and historicalMasterApproval; frontend production build passed. A live transaction validated the candidate report code in memory, checked both pending filters and compared hashes of booking, payment, voucher, party-ledger, document, vehicle, gate-pass, incentive and month-control records before and after. Private operation snapshots are excluded from Git.

Deployment is a normal Git pull, frontend build and PM2 restart. No schema migration is needed. Confirmation records already saved to the database are displayed only after the report source update is deployed.
