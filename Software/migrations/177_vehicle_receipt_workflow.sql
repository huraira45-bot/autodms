SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.dms_Vehicle','ReceiptStage') IS NULL
 ALTER TABLE dbo.dms_Vehicle ADD ReceiptStage NVARCHAR(20) NULL;
IF COL_LENGTH('dbo.dms_Vehicle','InTransitAt') IS NULL
 ALTER TABLE dbo.dms_Vehicle ADD InTransitAt DATETIME2(0) NULL;
IF OBJECT_ID('dbo.dms_VehicleReceiptEvents','U') IS NULL
BEGIN
 CREATE TABLE dbo.dms_VehicleReceiptEvents(
  ReceiptEventID INT IDENTITY PRIMARY KEY,
  VehicleID INT NOT NULL,
  BookingID INT NULL,
  FromStage NVARCHAR(20) NOT NULL,
  ToStage NVARCHAR(20) NOT NULL,
  ActualAt DATETIME2(0) NOT NULL,
  RecordedAtUtc DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  ActorUserID INT NULL,ActorName NVARCHAR(100) NULL,
  CONSTRAINT CK_VehicleReceiptStages CHECK(ToStage IN('InTransit','AtDealer'))
 );
 CREATE INDEX IX_VehicleReceiptEvents_Vehicle ON dbo.dms_VehicleReceiptEvents(VehicleID,ReceiptEventID);
END;
COMMIT TRANSACTION;
-- Existing stages and dates are retained; missing historical dates are not invented.
