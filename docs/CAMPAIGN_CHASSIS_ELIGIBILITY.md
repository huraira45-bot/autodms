# Campaign chassis eligibility

Service Campaigns supports an optional exact chassis allowlist. Administrators select
**Only the listed chassis qualify** and paste one chassis per line. Empty restricted
lists are rejected. Letters are normalized to uppercase; surrounding spaces are removed.
Other campaigns retain their current eligibility rules.

The saved job card chassis controls both the available campaigns and application validation.
Restricted campaigns cannot be applied to Store Sales. Eligible labour/parts codes still
control which lines receive the benefit; chassis eligibility never makes unrelated labour free.
A database guard rejects an ineligible application and a chassis change that would invalidate
an active application. Reverse the application before changing to an ineligible vehicle.
Existing clients that omit the new fields preserve the saved restriction.

Deploy migration `185_campaign_chassis_eligibility.sql` before restarting the updated app.
No customer, vehicle or accounting data is created by the schema migration. Chassis lists
from customer spreadsheets are private operational data and are not committed to Git.

Validation: 11 campaign-specific tests, rolled-back native SQL application/chassis-change
checks, a browser edit/save check, and a production frontend build passed. The full
backend run passed 69 suites and exposed an existing `bookingDate.test.js` expectation
that main Administrator also needs an explicit date right; the unchanged Sales access
policy grants main Administrator access. This unrelated failure is not suppressed.
