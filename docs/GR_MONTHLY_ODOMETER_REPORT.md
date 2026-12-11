# GR Monthly Odometer Report

Path: Reports > Workshop > GR Monthly Odometer Report, also available under Workshop.
Independent Role Permissions key: `report:gr_odometer`; main Administrator can access it.

Choose a month/year, not a date range. The month uses the saved job-card date. By default
only finalized General Repair (`gen_JobCardType.CardCode = GR`) job cards are shown.
An explicit All option includes drafts, which remain labelled. Other workshop units are excluded.

Both inclusive odometer bands are selected initially: 12,500-17,500 km and 22,500-27,500 km.
Choose a band to narrow the report. Missing odometers, the gap and outside readings are excluded.
Each job card is a separate visit, even when the same vehicle visits more than once.
The report includes customer/contact, registration, model, chassis, engine, RO/DMS number,
labour descriptions, sublet descriptions, issued parts and separately labelled job-card notes.

The monthly job selection is materialized once in a temporary table; work and parts queries
join only those job cards. No per-job queries, data changes, migrations or accounting entries.
Print uses A4 landscape, repeated table headings and all matching rows. Excel exports all rows
as CSV and escapes formula-like text. A customer/registration/chassis/RO/DMS search is available.
