SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.dms_ServiceCampaigns','RestrictChassis') IS NULL
 ALTER TABLE dbo.dms_ServiceCampaigns ADD RestrictChassis bit NOT NULL
  CONSTRAINT DF_ServiceCampaigns_RestrictChassis DEFAULT(0) WITH VALUES;
IF OBJECT_ID('dbo.dms_ServiceCampaignEligibleChassis','U') IS NULL
 CREATE TABLE dbo.dms_ServiceCampaignEligibleChassis(
  CampaignID int NOT NULL REFERENCES dbo.dms_ServiceCampaigns(CampaignID),
  ChassisNo nvarchar(50) NOT NULL,
  CONSTRAINT PK_ServiceCampaignEligibleChassis PRIMARY KEY(CampaignID,ChassisNo),
  CONSTRAINT CK_ServiceCampaignChassis_Normalized CHECK(
   LEN(ChassisNo) BETWEEN 10 AND 50 AND ChassisNo COLLATE Latin1_General_100_BIN2 NOT LIKE '%[^A-Z0-9]%')
 );
COMMIT;
GO
CREATE OR ALTER TRIGGER dbo.trg_ServiceCampaignChassisApplication
ON dbo.dms_ServiceCampaignApplications AFTER INSERT,UPDATE
AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS(SELECT 1 FROM inserted a JOIN dbo.dms_ServiceCampaigns c ON c.CampaignID=a.CampaignID
   LEFT JOIN dbo.Addata_JobCardInfo j ON j.JobCardId=a.JobCardId
   WHERE a.Status='Active' AND c.RestrictChassis=1 AND
    (a.SaleID IS NOT NULL OR a.JobCardId IS NULL OR NOT EXISTS(
     SELECT 1 FROM dbo.dms_ServiceCampaignEligibleChassis e WITH(HOLDLOCK)
     WHERE e.CampaignID=a.CampaignID AND e.ChassisNo=UPPER(LTRIM(RTRIM(j.ChasisNo))))))
  THROW 51067,'This vehicle chassis is not eligible for this campaign.',1;
END;
GO
CREATE OR ALTER TRIGGER dbo.trg_JobCardCampaignChassisGate
ON dbo.Addata_JobCardInfo AFTER UPDATE
AS
BEGIN
 SET NOCOUNT ON;
 IF NOT UPDATE(ChasisNo) RETURN;
 IF EXISTS(SELECT 1 FROM inserted j JOIN deleted old ON old.JobCardId=j.JobCardId
   JOIN dbo.dms_ServiceCampaignApplications a ON a.JobCardId=j.JobCardId AND a.Status='Active'
   JOIN dbo.dms_ServiceCampaigns c ON c.CampaignID=a.CampaignID AND c.RestrictChassis=1
   WHERE ISNULL(UPPER(LTRIM(RTRIM(j.ChasisNo))),'')<>ISNULL(UPPER(LTRIM(RTRIM(old.ChasisNo))),'')
    AND NOT EXISTS(SELECT 1 FROM dbo.dms_ServiceCampaignEligibleChassis e WITH(HOLDLOCK)
     WHERE e.CampaignID=a.CampaignID AND e.ChassisNo=UPPER(LTRIM(RTRIM(j.ChasisNo)))))
  THROW 51067,'Reverse the chassis-restricted campaign before changing to an ineligible vehicle.',1;
END;
GO
