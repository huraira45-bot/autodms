# Vehicle delivery and arrival documents; GR/GI reports

## Required booking certificate

In **Vehicle Sales > Bookings > booking > Documents**, choose **Vehicle Delivery Acceptance Certificate** when uploading or classifying scanned paperwork. It is required before issuing a new vehicle gate pass, for both Booked and Open Allocation stock. Existing CNIC requirements remain; PBO is still required only for Booked stock.

Delivery readiness and the gate-pass submission both check the certificate, with a final check inside the delivery transaction. Only an active uploaded certificate with a nonblank file path and positive file size qualifies. Missing paperwork gives a specific upload instruction. A database insert backstop also prevents alternate write paths from creating a new booking gate pass without a certificate. Workshop/store-sale gate passes are unaffected.

## Required freight slip

In **Vehicle Sales > Vehicle Inventory**, edit a chassis and use **Freight slip** to upload a PDF/image (10 MB maximum). Uploading stores the paperwork and leaves the vehicle status unchanged. Select the next **At Dealer** stage and enter its actual arrival date/time, then Save. The Save button stays disabled until a slip is available, and the server rechecks the same chassis's evidence inside the stock transaction.

A slip from another chassis is refused. The receipt event stores the slip ID used for that arrival. A database backstop rejects a new At Dealer transition without an uploaded freight slip. Existing transit, booking-allocation, arrival chronology and delivered-vehicle locking rules remain in force. Files can be downloaded from the vehicle editor. Paperwork history is retained if an unallocated, unlocked chassis is deleted through the existing admin workflow.

## Reports

Both are in **Sale Module Reports > Inventory & Master Motors**, with date-range and booking/DMS/customer/chassis search, full-result printing and CSV export:

| Report | Definition | Date basis | Route |
| --- | --- | --- | --- |
| GR Report | Vehicles currently At Dealership, including allocated/booked and open-allocation stock | Actual recorded arrival date | `/reports/sales/gr-report` |
| GI Report | Vehicles with a valid issued booking gate pass, all booking types | Gate-pass issue date | `/reports/sales/gi-report` |

GI includes gate-pass numbers and acceptance-certificate links. GR includes freight-slip downloads and the recorded arrival user where available. Delivered vehicles are excluded from GR. Reprints do not duplicate GI deliveries. Existing records without these newly required documents remain visible and are labelled missing; old statuses and gate passes are not changed. Vehicles without a recorded arrival date cannot match a GR date range.

Existing Sale Module Reports access grants both reports. Individual `report:vehicle_gr` and `report:vehicle_gi` permissions can be assigned separately through Admin Rights. GR-only report access also permits its linked freight-slip download; it does not grant receipt-edit/upload rights.

## Deployment and checks

Apply only `181_vehicle_receipt_delivery_documents.sql`. It adds the certificate type, freight paperwork and receipt links, the two report permissions for Administrator, and atomic database backstops. The migration makes no accounting postings and does not change existing movements, bookings or gate passes. Future gate passes continue the existing accounting workflow once their document requirements are met.

67 backend test suites / 1,306 tests passed. Local SQL rollback tests cover missing documents, wrong-chassis slips, successful receipt/delivery, GR/GI filters and unchanged original records; separate direct-DML checks verify each database backstop. Real local multipart tests cover upload/download, cross-vehicle download rejection and missing/empty/invalid files, with all media removed afterward. Browser checks exercise freight-required Save behavior, certificate upload/classification and both report screens. A4 landscape print checks included all 62 sample rows in each five-page report without clipping. No production test records or fabricated uploads are used.

## Audited delivery returns

Migration `184_audited_delivery_return_freight.sql` permits the existing Administrator delivery-reopen workflow to return a delivered chassis to its original At Dealership arrival without inventing a new freight slip. The exception requires the exact delivery-reopen audit record, revoked matching gate pass, reversed original delivery voucher and posted linked reversal, no other active booking gate pass, and unchanged chassis/arrival fields. It does not waive freight documents for new arrivals or allow manual restocking of delivered vehicles. Customer receipts and payments to Master are preserved by the delivery-reopen service.
