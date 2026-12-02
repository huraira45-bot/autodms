-- Keep missed visits intact and link each next appointment to its no-show.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Registration and visit date identify the appointment, independent of customer records.
IF EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.dms_CRO_Appointments') AND name='UX_CRO_AppointmentScheduled')
 DROP INDEX UX_CRO_AppointmentScheduled ON dbo.dms_CRO_Appointments;
ALTER TABLE dbo.dms_CRO_Appointments ALTER COLUMN CustomerProfileID int NULL;
CREATE UNIQUE INDEX UX_CRO_AppointmentScheduled ON dbo.dms_CRO_Appointments(AppointmentDate,RegistrationKey) WHERE Status='Scheduled';

IF COL_LENGTH('dbo.dms_CRO_Appointments','PreviousAppointmentID') IS NULL
 ALTER TABLE dbo.dms_CRO_Appointments ADD PreviousAppointmentID int NULL;
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_CRO_AppointmentPrevious')
 ALTER TABLE dbo.dms_CRO_Appointments ADD CONSTRAINT FK_CRO_AppointmentPrevious
 FOREIGN KEY(PreviousAppointmentID) REFERENCES dbo.dms_CRO_Appointments(AppointmentID);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.dms_CRO_Appointments') AND name='UX_CRO_AppointmentPrevious')
 EXEC('CREATE UNIQUE INDEX UX_CRO_AppointmentPrevious ON dbo.dms_CRO_Appointments(PreviousAppointmentID) WHERE PreviousAppointmentID IS NOT NULL');
IF NOT EXISTS(SELECT 1 FROM dbo.dms_ModulePermissions WHERE GroupID=1 AND PermissionKey='report:cro_appointment_arrivals')
 INSERT dbo.dms_ModulePermissions(GroupID,PermissionKey) VALUES(1,'report:cro_appointment_arrivals');
IF NOT EXISTS(SELECT 1 FROM dbo.dms_ModulePermissions WHERE GroupID=1 AND PermissionKey='report:cro_appointment_revenue')
 INSERT dbo.dms_ModulePermissions(GroupID,PermissionKey) VALUES(1,'report:cro_appointment_revenue');
COMMIT TRANSACTION;
