-- Required paperwork for new vehicle arrivals and gate passes; no financial postings.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SalesDocuments_DocType')
 ALTER TABLE dbo.dms_SalesDocuments DROP CONSTRAINT CK_SalesDocuments_DocType;
ALTER TABLE dbo.dms_SalesDocuments WITH CHECK ADD CONSTRAINT CK_SalesDocuments_DocType CHECK(DocType IN(
 N'ProofOfPayment',N'PBO',N'CNIC',N'AuthorityLetter',N'MasterIncentivePolicyLetter',N'Other',N'MasterInvoice',N'VehicleDeliveryAcceptance'));
IF OBJECT_ID('dbo.dms_VehicleFreightSlips','U') IS NULL
BEGIN
 -- Preserve paperwork history if unallocated stock is later deleted through the existing admin workflow.
 CREATE TABLE dbo.dms_VehicleFreightSlips(
  FreightSlipID int IDENTITY PRIMARY KEY,VehicleID int NOT NULL,
  FilePath nvarchar(500) NOT NULL,OriginalFileName nvarchar(255) NOT NULL,MimeType nvarchar(100) NOT NULL,
  SizeBytes bigint NOT NULL CHECK(SizeBytes>0),UploadedAt datetime2 NOT NULL DEFAULT GETDATE(),
  UploadedByUserID int NULL,UploadedByName nvarchar(100) NULL
 );
 CREATE INDEX IX_VehicleFreightSlips_Vehicle ON dbo.dms_VehicleFreightSlips(VehicleID,FreightSlipID);
END;
IF COL_LENGTH('dbo.dms_VehicleReceiptEvents','FreightSlipID') IS NULL
 ALTER TABLE dbo.dms_VehicleReceiptEvents ADD FreightSlipID int NULL;
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_VehicleReceiptFreightSlip')
 EXEC('ALTER TABLE dbo.dms_VehicleReceiptEvents ADD CONSTRAINT FK_VehicleReceiptFreightSlip FOREIGN KEY(FreightSlipID) REFERENCES dbo.dms_VehicleFreightSlips(FreightSlipID)');
IF NOT EXISTS(SELECT 1 FROM dbo.dms_ModulePermissions WHERE GroupID=1 AND PermissionKey='report:vehicle_gr')
 INSERT dbo.dms_ModulePermissions(GroupID,PermissionKey) VALUES(1,'report:vehicle_gr');
IF NOT EXISTS(SELECT 1 FROM dbo.dms_ModulePermissions WHERE GroupID=1 AND PermissionKey='report:vehicle_gi')
 INSERT dbo.dms_ModulePermissions(GroupID,PermissionKey) VALUES(1,'report:vehicle_gi');
-- Backstops for alternate write paths. Existing statuses/pass records are untouched.
EXEC('CREATE OR ALTER TRIGGER dbo.trg_VehicleFreightArrivalGate ON dbo.dms_Vehicle AFTER INSERT,UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i LEFT JOIN deleted d ON d.VehicleID=i.VehicleID
   WHERE (i.Status=''AtDealer'' OR (i.Status=''Allocated'' AND i.ReceiptStage=''AtDealer''))
   AND NOT (ISNULL(d.Status,'''')=''AtDealer'' OR (ISNULL(d.Status,'''')=''Allocated'' AND ISNULL(d.ReceiptStage,'''')=''AtDealer''))
   AND NOT EXISTS(SELECT 1 FROM dbo.dms_VehicleFreightSlips f WITH(HOLDLOCK)
       WHERE f.VehicleID=i.VehicleID AND NULLIF(LTRIM(RTRIM(f.FilePath)),'''') IS NOT NULL AND f.SizeBytes>0))
  THROW 51066,''Upload a freight slip before marking the vehicle At Dealership.'',1;
END');
EXEC('CREATE OR ALTER TRIGGER dbo.trg_SalesGatePassAcceptance ON dbo.dms_GatePasses AFTER INSERT AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i WHERE i.DocType=''BOOKING'' AND NOT EXISTS(
    SELECT 1 FROM dbo.dms_SalesDocuments d WITH(HOLDLOCK) WHERE d.BookingID=i.DocID
     AND d.DocType=''VehicleDeliveryAcceptance'' AND d.DeletedAt IS NULL
     AND NULLIF(LTRIM(RTRIM(d.FilePath)),'''') IS NOT NULL AND d.SizeBytes>0))
  THROW 51067,''Upload the Vehicle Delivery Acceptance Certificate before issuing the gate pass.'',1;
END');

COMMIT TRANSACTION;
