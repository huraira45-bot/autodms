SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.dms_ServiceVendors','U') IS NULL
CREATE TABLE dbo.dms_ServiceVendors(
 VendorID int IDENTITY PRIMARY KEY, VendorName nvarchar(200) NOT NULL,
 ServiceType varchar(20) NOT NULL CHECK(ServiceType IN ('All','Insurance','Tracker','Registration')),
 Contact nvarchar(200) NULL, IsActive bit NOT NULL DEFAULT(1),
 CreatedAt datetime2 NOT NULL DEFAULT(SYSUTCDATETIME()), CreatedByName nvarchar(100) NULL,
 UpdatedAt datetime2 NULL, UpdatedByName nvarchar(100) NULL);
IF OBJECT_ID('dbo.dms_BookingServices','U') IS NULL
CREATE TABLE dbo.dms_BookingServices(
 ServiceID int IDENTITY PRIMARY KEY, RequestID uniqueidentifier NOT NULL UNIQUE,
 BookingID int NOT NULL REFERENCES dbo.dms_SalesBookings(BookingID),
 ServiceType varchar(20) NOT NULL CHECK(ServiceType IN ('Insurance','Tracker','Registration')),
 SalespersonID int NOT NULL REFERENCES dbo.gen_EmployeeInfo(EmployeeID),
 SaleDate date NOT NULL, AmountReceived decimal(18,2) NOT NULL CHECK(AmountReceived>0),
 CustomerGLCAID int NOT NULL REFERENCES dbo.GLChartOFAccount(GLCAID),
 ReceiptBankID int NOT NULL REFERENCES dbo.GLChartOFAccount(GLCAID),
 ReceiptReference nvarchar(150) NOT NULL,
 ProofPath nvarchar(500) NOT NULL, ProofName nvarchar(255) NOT NULL,
 VendorID int NULL REFERENCES dbo.dms_ServiceVendors(VendorID),
 BillNo nvarchar(100) NULL, BillDate date NULL, BillAmount decimal(18,2) NULL,
 BillProofPath nvarchar(500) NULL, BillProofName nvarchar(255) NULL,
 EmployeeShare decimal(18,2) NULL, CompanyShare decimal(18,2) NULL,
 SettlementDate date NULL, SettlementBankID int NULL REFERENCES dbo.GLChartOFAccount(GLCAID),
 ReceiptVoucherID int NULL REFERENCES dbo.data_FinanceVoucherInfo(VoucherID),
 AllocationVoucherID int NULL REFERENCES dbo.data_FinanceVoucherInfo(VoucherID),
 PaymentVoucherID int NULL REFERENCES dbo.data_FinanceVoucherInfo(VoucherID),
 Notes nvarchar(1000) NULL, CreatedAt datetime2 NOT NULL DEFAULT(SYSUTCDATETIME()),
 CreatedByName nvarchar(100) NULL, UpdatedAt datetime2 NULL, UpdatedByName nvarchar(100) NULL,
 CONSTRAINT CK_BookingService_Bill CHECK(BillAmount IS NULL OR (BillAmount>0 AND BillAmount<=AmountReceived)),
 CONSTRAINT CK_BookingService_Split CHECK(EmployeeShare IS NULL OR
  (EmployeeShare>=0 AND CompanyShare>=0 AND EmployeeShare+CompanyShare+BillAmount=AmountReceived)));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.dms_BookingServices') AND name='IX_BookingServices_Booking')
 CREATE INDEX IX_BookingServices_Booking ON dbo.dms_BookingServices(BookingID,SaleDate) INCLUDE(VendorID,SalespersonID);
IF OBJECT_ID('dbo.dms_BookingServiceVoucherLines','U') IS NULL
CREATE TABLE dbo.dms_BookingServiceVoucherLines(
 VoucherID int NOT NULL REFERENCES dbo.data_FinanceVoucherInfo(VoucherID),
 ServiceID int NOT NULL REFERENCES dbo.dms_BookingServices(ServiceID),
 Kind varchar(10) NOT NULL CHECK(Kind IN ('Receipt','Allocation','Payment')),
 LineOrdinal int NOT NULL,GLCAID int NOT NULL,Debit decimal(18,2) NOT NULL,Credit decimal(18,2) NOT NULL,
 PartyID int NULL,BookingID int NOT NULL,
 CONSTRAINT PK_BookingServiceVoucherLines PRIMARY KEY(VoucherID,LineOrdinal));
-- Extend the existing whitelist without dropping any previously supported source.
DECLARE @def nvarchar(max)=(SELECT definition FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('dbo.data_FinanceVoucherInfo') AND name='CK_VoucherInfo_SourceDocType');
IF @def IS NOT NULL AND @def NOT LIKE '%BOOKING_SERVICE_RECEIPT%'
BEGIN
 ALTER TABLE dbo.data_FinanceVoucherInfo DROP CONSTRAINT CK_VoucherInfo_SourceDocType;
 EXEC('ALTER TABLE dbo.data_FinanceVoucherInfo WITH CHECK ADD CONSTRAINT CK_VoucherInfo_SourceDocType CHECK(('+@def+') OR SourceDocType IN (''BOOKING_SERVICE_RECEIPT'',''BOOKING_SERVICE_ALLOCATION'',''BOOKING_SERVICE_PAYMENT''))');
END;
DECLARE @roles nvarchar(max)=(SELECT definition FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('dbo.dms_SystemAccounts') AND name='CK_SystemAccounts_RoleKey');
IF @roles IS NOT NULL AND @roles NOT LIKE '%BOOKING_SERVICE_VENDOR_CLEARING%'
BEGIN
 ALTER TABLE dbo.dms_SystemAccounts DROP CONSTRAINT CK_SystemAccounts_RoleKey;
 EXEC('ALTER TABLE dbo.dms_SystemAccounts WITH CHECK ADD CONSTRAINT CK_SystemAccounts_RoleKey CHECK(('+@roles+') OR RoleKey IN (''BOOKING_SERVICE_VENDOR_CLEARING'',''BOOKING_SERVICE_SURPLUS''))');
END;
COMMIT;
GO
CREATE OR ALTER TRIGGER dbo.trg_BookingServiceVoucherGate
ON dbo.data_FinanceVoucherInfo AFTER UPDATE
AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted v JOIN deleted d ON d.VoucherID=v.VoucherID
  WHERE v.Status='Posted' AND d.Status<>'Posted' AND v.ReversesVoucherID IS NULL
  AND v.SourceDocType IN ('BOOKING_SERVICE_RECEIPT','BOOKING_SERVICE_ALLOCATION','BOOKING_SERVICE_PAYMENT')
  AND NOT EXISTS(SELECT 1 FROM dbo.dms_BookingServiceVoucherLines x JOIN dbo.dms_BookingServices s ON s.ServiceID=x.ServiceID
   WHERE x.VoucherID=v.VoucherID AND s.ServiceID=v.SourceDocID AND v.VoucherID=CASE x.Kind
    WHEN 'Receipt' THEN s.ReceiptVoucherID WHEN 'Allocation' THEN s.AllocationVoucherID ELSE s.PaymentVoucherID END))
  THROW 51075,'Create service vouchers through Booking Services.',1;
 IF EXISTS(SELECT 1 FROM inserted v JOIN deleted d ON d.VoucherID=v.VoucherID
  JOIN dbo.dms_BookingServiceVoucherLines x ON x.VoucherID=v.VoucherID
  JOIN dbo.dms_BookingServices s ON s.ServiceID=x.ServiceID
  JOIN dbo.GLVoucherType vt ON vt.Voucherid=v.VoucherTypeID
  WHERE v.Status='Posted' AND d.Status<>'Posted' AND
   (vt.Title<>CASE x.Kind WHEN 'Receipt' THEN 'BRV' WHEN 'Payment' THEN 'BPV' ELSE 'JV' END
    OR CAST(v.VoucherDate AS date)<>CASE x.Kind WHEN 'Receipt' THEN s.SaleDate ELSE s.SettlementDate END
    OR v.TotalAmount<>(SELECT SUM(z.Debit) FROM dbo.dms_BookingServiceVoucherLines z WHERE z.VoucherID=v.VoucherID)))
  THROW 51076,'Restore the original service voucher date, type and total before finalizing.',1;
 -- A source voucher cannot be detached from its service through generic editing.
 IF EXISTS(SELECT 1 FROM inserted v JOIN dbo.dms_BookingServiceVoucherLines x ON x.VoucherID=v.VoucherID
  WHERE ISNULL(v.SourceDocID,-1)<>x.ServiceID OR ISNULL(v.SourceDocType,'')<>
   CASE x.Kind WHEN 'Receipt' THEN 'BOOKING_SERVICE_RECEIPT' WHEN 'Allocation' THEN 'BOOKING_SERVICE_ALLOCATION' ELSE 'BOOKING_SERVICE_PAYMENT' END)
  THROW 51070,'Booking service voucher source cannot be changed.',1;
 IF EXISTS(SELECT 1 FROM inserted v JOIN deleted d ON d.VoucherID=v.VoucherID
  JOIN dbo.dms_BookingServiceVoucherLines x ON x.VoucherID=v.VoucherID
  JOIN dbo.dms_BookingServices s ON s.ServiceID=x.ServiceID
  LEFT JOIN dbo.data_FinanceVoucherInfo r ON r.VoucherID=s.ReceiptVoucherID
  LEFT JOIN dbo.data_FinanceVoucherInfo p ON p.VoucherID=s.PaymentVoucherID
  WHERE v.Status='Posted' AND d.Status<>'Posted' AND
   ((x.Kind<>'Receipt' AND ISNULL(r.Status,'')<>'Posted') OR
    (x.Kind='Allocation' AND ISNULL(p.Status,'')<>'Posted')))
  THROW 51071,'Finalize the service receipt first, then vendor BPV, then allocation JV.',1;
 IF EXISTS(SELECT 1 FROM inserted v JOIN deleted d ON d.VoucherID=v.VoucherID
  JOIN dbo.dms_BookingServiceVoucherLines x ON x.VoucherID=v.VoucherID
  JOIN dbo.dms_BookingServices s ON s.ServiceID=x.ServiceID
  LEFT JOIN dbo.data_FinanceVoucherInfo a ON a.VoucherID=s.AllocationVoucherID
  LEFT JOIN dbo.data_FinanceVoucherInfo p ON p.VoucherID=s.PaymentVoucherID
  WHERE d.Status='Posted' AND v.Status<>'Posted' AND
   ((x.Kind='Receipt' AND (a.Status='Posted' OR p.Status='Posted')) OR (x.Kind='Payment' AND a.Status='Posted')))
  THROW 51072,'Reverse the allocation JV first, then vendor BPV, then service receipt.',1;
 -- Reject edited values before they reach the ledger, including zeroed/missing lines.
 IF EXISTS(SELECT 1 FROM inserted v JOIN deleted d ON d.VoucherID=v.VoucherID
  WHERE v.Status='Posted' AND d.Status<>'Posted'
  AND EXISTS(SELECT 1 FROM dbo.dms_BookingServiceVoucherLines WHERE VoucherID=v.VoucherID)
  AND (EXISTS(SELECT GLCAID,Debit,Credit,ISNULL(PartyID,0),BookingID FROM dbo.dms_BookingServiceVoucherLines WHERE VoucherID=v.VoucherID
   EXCEPT SELECT GLCAID,Debit,Credit,ISNULL(PartyID,0),BookingID FROM dbo.data_FinanceVoucherDetail WHERE VoucherID=v.VoucherID)
   OR EXISTS(SELECT GLCAID,Debit,Credit,ISNULL(PartyID,0),BookingID FROM dbo.data_FinanceVoucherDetail WHERE VoucherID=v.VoucherID
   EXCEPT SELECT GLCAID,Debit,Credit,ISNULL(PartyID,0),BookingID FROM dbo.dms_BookingServiceVoucherLines WHERE VoucherID=v.VoucherID)
   OR (SELECT COUNT(*) FROM dbo.dms_BookingServiceVoucherLines WHERE VoucherID=v.VoucherID)<>
      (SELECT COUNT(*) FROM dbo.data_FinanceVoucherDetail WHERE VoucherID=v.VoucherID)))
  THROW 51073,'Service voucher entries were changed. Restore the original service entries before finalizing.',1;
END;
GO
