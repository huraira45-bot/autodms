SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.dms_BookingTrackerInstallations','U') IS NULL
 CREATE TABLE dbo.dms_BookingTrackerInstallations(
  BookingID int NOT NULL PRIMARY KEY REFERENCES dbo.dms_SalesBookings(BookingID),
  TrackerCompany nvarchar(200) NOT NULL,InstallerName nvarchar(200) NOT NULL,
  InstalledOn date NOT NULL,MobileNumber nvarchar(40) NOT NULL,
  Version int NOT NULL DEFAULT(1),IsDeleted bit NOT NULL DEFAULT(0),
  CreatedAt datetime2 NOT NULL DEFAULT(SYSUTCDATETIME()),CreatedBy int NULL,CreatedByName nvarchar(100) NULL,
  UpdatedAt datetime2 NOT NULL DEFAULT(SYSUTCDATETIME()),UpdatedBy int NULL,UpdatedByName nvarchar(100) NULL);
IF OBJECT_ID('dbo.dms_TrackerInstallationChanges','U') IS NULL
 CREATE TABLE dbo.dms_TrackerInstallationChanges(
  ChangeID bigint IDENTITY PRIMARY KEY,BookingID int NOT NULL REFERENCES dbo.dms_SalesBookings(BookingID),
  Action varchar(20) NOT NULL CHECK(Action IN ('Created','Updated','Removed')),
  BeforeJSON nvarchar(max) NULL,AfterJSON nvarchar(max) NOT NULL,
  Reason nvarchar(500) NULL,ChangedAt datetime2 NOT NULL DEFAULT(SYSUTCDATETIME()),
  ActorUserID int NOT NULL,ActorName nvarchar(100) NOT NULL,
  CONSTRAINT CK_TrackerChanges_JSON CHECK((BeforeJSON IS NULL OR ISJSON(BeforeJSON)=1) AND ISJSON(AfterJSON)=1));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.dms_TrackerInstallationChanges') AND name='IX_TrackerChanges_Booking')
 CREATE INDEX IX_TrackerChanges_Booking ON dbo.dms_TrackerInstallationChanges(BookingID,ChangeID DESC);
COMMIT;
