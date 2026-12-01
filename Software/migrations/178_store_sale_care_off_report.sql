-- Read-only Care Of report. No operational or accounting records are modified.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF NOT EXISTS(SELECT 1 FROM dms_ModulePermissions WHERE GroupID=1 AND PermissionKey='report:store_sale_care_off')
    INSERT dms_ModulePermissions(GroupID,PermissionKey) VALUES(1,'report:store_sale_care_off');
COMMIT TRANSACTION;
