-- Open Allocation stock swaps: paperwork and stock quantities only, never GL.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.dms_VehicleSwaps','U') IS NULL
BEGIN
 CREATE TABLE dbo.dms_VehicleSwaps(
  SwapID int IDENTITY PRIMARY KEY,VehicleID int NOT NULL UNIQUE REFERENCES dbo.dms_Vehicle(VehicleID),
  SwappedAt datetime2 NOT NULL,Remarks nvarchar(1000) NULL,
  RecordedAtUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),ActorUserID int NULL,ActorName nvarchar(100) NULL
 );
 CREATE INDEX IX_VehicleSwaps_Date ON dbo.dms_VehicleSwaps(SwappedAt,SwapID);
 CREATE TABLE dbo.dms_VehicleSwapDocuments(
  DocumentID int IDENTITY PRIMARY KEY,SwapID int NOT NULL REFERENCES dbo.dms_VehicleSwaps(SwapID),
  FilePath nvarchar(500) NOT NULL,OriginalFileName nvarchar(255) NOT NULL,MimeType nvarchar(100) NOT NULL,
  SizeBytes bigint NOT NULL CHECK(SizeBytes>0)
 );
 CREATE INDEX IX_VehicleSwapDocuments_Swap ON dbo.dms_VehicleSwapDocuments(SwapID,DocumentID);
END;
ALTER TABLE dbo.dms_Vehicle DROP CONSTRAINT CK_Vehicle_Status;
ALTER TABLE dbo.dms_Vehicle WITH CHECK ADD CONSTRAINT CK_Vehicle_Status CHECK(Status IN(
 N'AtMaster',N'InTransit',N'AtDealer',N'Allocated',N'Delivered',N'Returned',N'Sold',N'Swapped'));
ALTER TABLE dbo.dms_OpenAllocationLedger DROP CONSTRAINT CK_OpenAlloc_Status;
ALTER TABLE dbo.dms_OpenAllocationLedger WITH CHECK ADD CONSTRAINT CK_OpenAlloc_Status CHECK(Status IN(N'AtDealer',N'Sold',N'ReturnedToMaster',N'Swapped'));
-- Preserve all current delivery-lock exceptions and movement logic. Treat swapped as stock out.
DECLARE @body nvarchar(max)=OBJECT_DEFINITION(OBJECT_ID('dbo.trg_VehicleInventoryLedger'));
IF @body IS NULL THROW 51068,'Vehicle inventory ledger trigger is required.',1;
IF CHARINDEX('Swapped',@body)=0
BEGIN
 IF CHARINDEX(N'''Delivered'',''Sold'',''Returned''',@body)=0 OR CHARINDEX(N'WHEN i.Status=''Returned'' THEN ''Returned''',@body)=0
  THROW 51068,'Unexpected vehicle ledger trigger. No swap changes applied.',1;
 SET @body=REPLACE(@body,N'''Delivered'',''Sold'',''Returned''',N'''Delivered'',''Sold'',''Returned'',''Swapped''');
 SET @body=REPLACE(@body,N'WHEN i.Status=''Returned'' THEN ''Returned''',N'WHEN i.Status=''Swapped'' THEN ''Swapped'' WHEN i.Status=''Returned'' THEN ''Returned''');
 SET @body=REPLACE(@body,N'CREATE TRIGGER',N'ALTER TRIGGER');
 EXEC sys.sp_executesql @body;
END;
-- Alternative writes cannot swap booked/transit stock or omit the supporting documents.
EXEC(N'CREATE OR ALTER TRIGGER dbo.trg_VehicleSwapGate ON dbo.dms_Vehicle AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted WHERE Status=''Swapped'')
  THROW 51068,''Swapped vehicle records are retained and cannot be edited, deleted or restocked.'',1;
 IF EXISTS(SELECT 1 FROM inserted i LEFT JOIN deleted d ON d.VehicleID=i.VehicleID
  WHERE i.Status=''Swapped'' AND (d.VehicleID IS NULL OR d.Status<>''AtDealer'' OR d.AllocationType<>''OpenAllocation''
   OR i.AllocationType<>''OpenAllocation'' OR i.CurrentBookingID IS NOT NULL OR d.CurrentBookingID IS NOT NULL
   OR EXISTS(SELECT 1 FROM dbo.dms_SalesBookings b WHERE b.AllocatedVehicleID=i.VehicleID)
   OR NOT EXISTS(SELECT 1 FROM dbo.dms_VehicleSwaps s JOIN dbo.dms_VehicleSwapDocuments doc ON doc.SwapID=s.SwapID
      WHERE s.VehicleID=i.VehicleID AND NULLIF(LTRIM(RTRIM(doc.FilePath)),'''') IS NOT NULL AND doc.SizeBytes>0
        AND (d.ReceivedAt IS NULL OR s.SwappedAt>=d.ReceivedAt))))
  THROW 51068,''Only unassigned Open Allocation stock At Dealership with supporting documents can be swapped.'',1;
END');
IF NOT EXISTS(SELECT 1 FROM dbo.dms_ModulePermissions WHERE GroupID=1 AND PermissionKey='report:vehicle_swaps')
 INSERT dbo.dms_ModulePermissions(GroupID,PermissionKey) VALUES(1,'report:vehicle_swaps');
COMMIT TRANSACTION;
