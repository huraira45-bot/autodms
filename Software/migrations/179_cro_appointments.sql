-- CRO appointments: operational visit records only; no ledger postings.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.dms_CRO_Appointments','U') IS NULL
BEGIN
 CREATE TABLE dbo.dms_CRO_Appointments (
  AppointmentID int IDENTITY(1,1) NOT NULL PRIMARY KEY,
  CustomerProfileID int NOT NULL REFERENCES dbo.addata_CustomerInfo(ProfileID),
  CustomerName nvarchar(150) NOT NULL,
  PhoneNo nvarchar(150) NULL,
  VehicleRegNo nvarchar(150) NOT NULL,
  RegistrationKey AS UPPER(REPLACE(REPLACE(LTRIM(RTRIM(VehicleRegNo)),' ',''),'-','')) PERSISTED,
  VehicleModel nvarchar(150) NOT NULL,
  JobTypeID int NOT NULL REFERENCES dbo.gen_JobCardType(JobCardTypeId),
  AppointmentDate date NOT NULL,
  ArrivalTime char(5) NOT NULL,
  Purpose nvarchar(1000) NOT NULL,
  CampaignID int NULL REFERENCES dbo.dms_ServiceCampaigns(CampaignID),
  Status varchar(12) NOT NULL CONSTRAINT DF_CRO_AppointmentStatus DEFAULT 'Scheduled',
  JobCardID int NULL REFERENCES dbo.Addata_JobCardInfo(JobCardId),
  CreatedAt datetime2 NOT NULL CONSTRAINT DF_CRO_AppointmentCreated DEFAULT SYSUTCDATETIME(),
  CreatedBy int NULL,
  CreatedByName nvarchar(100) NULL,
  UpdatedAt datetime2 NULL,
  UpdatedByName nvarchar(100) NULL,
  CancellationReason nvarchar(500) NULL,
  CONSTRAINT CK_CRO_AppointmentStatus CHECK(Status IN ('Scheduled','Arrived','Cancelled','NoShow')),
  CONSTRAINT CK_CRO_AppointmentLink CHECK((Status='Arrived' AND JobCardID IS NOT NULL) OR (Status<>'Arrived' AND JobCardID IS NULL))
 );
 CREATE UNIQUE INDEX UX_CRO_AppointmentScheduled ON dbo.dms_CRO_Appointments
  (AppointmentDate,CustomerProfileID,RegistrationKey,JobTypeID) WHERE Status='Scheduled';
 CREATE UNIQUE INDEX UX_CRO_AppointmentJobCard ON dbo.dms_CRO_Appointments(JobCardID) WHERE JobCardID IS NOT NULL;
 CREATE INDEX IX_CRO_AppointmentDate ON dbo.dms_CRO_Appointments(AppointmentDate,JobTypeID,Status);
END;
IF NOT EXISTS(SELECT 1 FROM dbo.dms_ModulePermissions WHERE GroupID=1 AND PermissionKey='cro_appointments')
 INSERT dbo.dms_ModulePermissions(GroupID,PermissionKey) VALUES(1,'cro_appointments');
COMMIT TRANSACTION;
