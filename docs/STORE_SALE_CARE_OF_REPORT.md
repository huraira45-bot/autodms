# Store Sale Care Of report

Open Reports > Sales Analytics > Store Sale Care Of (`/reports/store-sale-care-of`). The screen starts with the current year to date. Select invoice dates and optionally search a Care Of, customer or invoice. View sales restricts the report to one Care Of; Show all Care Of clears that selection. View invoice opens read-only parts, charges and invoice totals. Print uses A4 landscape; Excel includes both Care Of summaries and individual invoices, including all filtered rows rather than only the visible page.

Only finalized Store Sales with an active Posted invoice voucher are counted. Dates are the Store Sale invoice dates, not voucher posting dates. Business is saved NetPayable, including GST and delivery freight; net parts sales, GST and freight appear separately. Returns are not deducted, so this is invoiced business rather than profit or cash collection. Multiple voucher/detail rows cannot multiply an invoice. Care Of is free text: outer/repeated whitespace and case are ignored for grouping; other spelling differences remain separate. Blank entries are grouped as Not specified.

Both report and invoice detail endpoints require `report:store_sale_care_off`. Admin can grant it through Admin Rights; migration 178 adds only the Administrator grant. Invoice detail does not grant Store Sale editing, printing or accounting permissions. No Store Sale, stock, receipt or accounting data is changed.

Apply migration 178_store_sale_care_off_report.sql, rebuild the frontend and restart the backend. No application tables are added. Regression checks cover money totals, normalization, filters, invoice eligibility, injection-safe parameters, date boundaries and permissions.
