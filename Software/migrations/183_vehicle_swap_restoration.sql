-- Undo an accidental swap with an attributed reason; quantities only, no GL.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.dms_VehicleSwaps','U') IS NULL THROW 51068,'Apply vehicle swaps migration 182 first.',1;
IF COL_LENGTH('dbo.dms_VehicleSwaps','RestoredAtUtc') IS NULL
 ALTER TABLE dbo.dms_VehicleSwaps ADD RestoredAtUtc datetime2 NULL,RestoreReason nvarchar(1000) NULL,
  RestoredByUserID int NULL,RestoredByName nvarchar(100) NULL;
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_VehicleSwap_Restoration')
 EXEC(N'ALTER TABLE dbo.dms_VehicleSwaps WITH CHECK ADD CONSTRAINT CK_VehicleSwap_Restoration CHECK(
  (RestoredAtUtc IS NULL AND RestoreReason IS NULL AND RestoredByUserID IS NULL AND RestoredByName IS NULL)
  OR (RestoredAtUtc IS NOT NULL AND RestoreReason IS NOT NULL AND LEN(LTRIM(RTRIM(RestoreReason)))>0
      AND RestoredByName IS NOT NULL AND LEN(LTRIM(RTRIM(RestoredByName)))>0))');
-- Keep every swap cycle, but permit only one active swap for each chassis.
DECLARE @unique sysname;
SELECT @unique=kc.name FROM sys.key_constraints kc
 WHERE kc.parent_object_id=OBJECT_ID('dbo.dms_VehicleSwaps') AND kc.type='UQ'
 AND (SELECT COUNT(*) FROM sys.index_columns ic WHERE ic.object_id=kc.parent_object_id AND ic.index_id=kc.unique_index_id AND ic.key_ordinal>0)=1
 AND EXISTS(SELECT 1 FROM sys.index_columns ic JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id
  WHERE ic.object_id=kc.parent_object_id AND ic.index_id=kc.unique_index_id AND c.name='VehicleID');
IF @unique IS NOT NULL
BEGIN
 DECLARE @drop nvarchar(max)=N'ALTER TABLE dbo.dms_VehicleSwaps DROP CONSTRAINT '+QUOTENAME(@unique);
 EXEC sys.sp_executesql @drop;
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.dms_VehicleSwaps') AND name='UX_VehicleSwaps_Active')
 EXEC(N'CREATE UNIQUE INDEX UX_VehicleSwaps_Active ON dbo.dms_VehicleSwaps(VehicleID) WHERE RestoredAtUtc IS NULL');
DECLARE @body nvarchar(max)=OBJECT_DEFINITION(OBJECT_ID('dbo.trg_VehicleInventoryLedger'));
IF @body IS NULL THROW 51068,'Vehicle inventory quantity trigger is required.',1;
IF CHARINDEX(N'WHEN d.Status=''Returned'' THEN ''Restored''',@body)>0
BEGIN
 SET @body=REPLACE(@body,N'WHEN d.Status=''Returned'' THEN ''Restored''',N'WHEN d.Status IN (''Returned'',''Swapped'') THEN ''Restored''');
 SET @body=REPLACE(@body,N'CREATE TRIGGER',N'ALTER TRIGGER');
 EXEC sys.sp_executesql @body;
END
ELSE IF CHARINDEX(N'WHEN d.Status IN (''Returned'',''Swapped'') THEN ''Restored''',@body)=0
 THROW 51068,'Unexpected vehicle quantity trigger. No restoration changes applied.',1;
EXEC(N'CREATE OR ALTER TRIGGER dbo.trg_VehicleSwapGate ON dbo.dms_Vehicle AFTER INSERT,UPDATE,DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.VehicleID=d.VehicleID WHERE d.Status=''Swapped''
  AND (i.VehicleID IS NULL OR i.Status<>''AtDealer'' OR i.AllocationType<>''OpenAllocation'' OR i.CurrentBookingID IS NOT NULL
   OR EXISTS(SELECT 1 FROM dbo.dms_SalesBookings b WHERE b.AllocatedVehicleID=d.VehicleID)
   OR NOT EXISTS(SELECT 1 FROM dbo.dms_VehicleSwaps s WHERE s.VehicleID=d.VehicleID AND s.RestoredAtUtc IS NOT NULL
       AND LEN(LTRIM(RTRIM(s.RestoreReason)))>0 AND s.SwapID=(SELECT MAX(s2.SwapID) FROM dbo.dms_VehicleSwaps s2 WHERE s2.VehicleID=d.VehicleID))
   OR EXISTS(SELECT d.VariantID,CONVERT(varbinary(max),d.ChasisNo),CONVERT(varbinary(max),d.EngineNo),CONVERT(varbinary(max),d.Color),d.ManufactureYear,
     CONVERT(varbinary(max),d.AllocationType),CONVERT(varbinary(max),d.Location),d.CurrentBookingID,d.ReceiptStage,d.InTransitAt,d.ReceivedAt,d.SoldDeliveredAt,
     d.ReceivedByEmployeeID,d.MasterInvoiceVoucherID,d.CreatedAt,d.CreatedByEmployeeID,CONVERT(varbinary(max),d.CreatedByName)
     EXCEPT SELECT i.VariantID,CONVERT(varbinary(max),i.ChasisNo),CONVERT(varbinary(max),i.EngineNo),CONVERT(varbinary(max),i.Color),i.ManufactureYear,
     CONVERT(varbinary(max),i.AllocationType),CONVERT(varbinary(max),i.Location),i.CurrentBookingID,i.ReceiptStage,i.InTransitAt,i.ReceivedAt,i.SoldDeliveredAt,
     i.ReceivedByEmployeeID,i.MasterInvoiceVoucherID,i.CreatedAt,i.CreatedByEmployeeID,CONVERT(varbinary(max),i.CreatedByName))))
  THROW 51068,''Use Restore to Stock with a reason. Other swapped-vehicle changes are not allowed.'',1;
 IF EXISTS(SELECT 1 FROM inserted i LEFT JOIN deleted d ON d.VehicleID=i.VehicleID
  WHERE i.Status=''Swapped'' AND (d.VehicleID IS NULL OR d.Status<>''AtDealer'' OR d.AllocationType<>''OpenAllocation''
   OR i.AllocationType<>''OpenAllocation'' OR i.CurrentBookingID IS NOT NULL OR d.CurrentBookingID IS NOT NULL
   OR EXISTS(SELECT 1 FROM dbo.dms_SalesBookings b WHERE b.AllocatedVehicleID=i.VehicleID)
   OR NOT EXISTS(SELECT 1 FROM dbo.dms_VehicleSwaps s JOIN dbo.dms_VehicleSwapDocuments doc ON doc.SwapID=s.SwapID
      WHERE s.VehicleID=i.VehicleID AND s.RestoredAtUtc IS NULL AND NULLIF(LTRIM(RTRIM(doc.FilePath)),'''') IS NOT NULL AND doc.SizeBytes>0
        AND (d.ReceivedAt IS NULL OR s.SwappedAt>=d.ReceivedAt))))
  THROW 51068,''Only unassigned Open Allocation stock At Dealership with supporting documents can be swapped.'',1;
END');
-- Restore an already-recorded arrival; do not fabricate a new arrival or freight slip.
EXEC(N'CREATE OR ALTER TRIGGER dbo.trg_VehicleFreightArrivalGate ON dbo.dms_Vehicle AFTER INSERT,UPDATE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted i LEFT JOIN deleted d ON d.VehicleID=i.VehicleID
   WHERE (i.Status=''AtDealer'' OR (i.Status=''Allocated'' AND i.ReceiptStage=''AtDealer''))
   AND NOT (ISNULL(d.Status,'''')=''AtDealer'' OR (ISNULL(d.Status,'''')=''Allocated'' AND ISNULL(d.ReceiptStage,'''')=''AtDealer''))
   AND NOT (d.Status=''Swapped'' AND EXISTS(SELECT 1 FROM dbo.dms_VehicleSwaps s WHERE s.VehicleID=i.VehicleID
     AND s.RestoredAtUtc IS NOT NULL AND LEN(LTRIM(RTRIM(s.RestoreReason)))>0
     AND s.SwapID=(SELECT MAX(s2.SwapID) FROM dbo.dms_VehicleSwaps s2 WHERE s2.VehicleID=i.VehicleID)))
   AND NOT EXISTS(SELECT 1 FROM dbo.dms_VehicleFreightSlips f WITH(HOLDLOCK)
       WHERE f.VehicleID=i.VehicleID AND NULLIF(LTRIM(RTRIM(f.FilePath)),'''') IS NOT NULL AND f.SizeBytes>0))
  THROW 51066,''Upload a freight slip before marking the vehicle At Dealership.'',1;
END');
COMMIT TRANSACTION;
