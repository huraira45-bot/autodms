-- Returning an issued delivery to its recorded arrival is not a new freight receipt.
-- Permit only the existing exact, audited delivery-reversal transaction.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DECLARE @body nvarchar(max)=OBJECT_DEFINITION(OBJECT_ID('dbo.trg_VehicleFreightArrivalGate'));
IF @body IS NULL THROW 51066,'Freight arrival protection must be installed first.',1;
IF CHARINDEX(N'Audited delivery return: 184',@body)=0
BEGIN
 DECLARE @anchor nvarchar(max)=N'AND NOT EXISTS(SELECT 1 FROM dbo.dms_VehicleFreightSlips f WITH(HOLDLOCK)';
 IF CHARINDEX(@anchor,@body)=0 OR CHARINDEX(@anchor,@body,CHARINDEX(@anchor,@body)+LEN(@anchor))>0
  THROW 51066,'Unexpected freight trigger definition. No changes applied.',1;
 DECLARE @exception nvarchar(max)=N'-- Audited delivery return: 184. Preserve the original arrival and all chassis details.
   AND NOT (d.Status IN (''Delivered'',''Sold'') AND i.Status=''AtDealer''
    AND i.CurrentBookingID IS NULL AND i.SoldDeliveredAt IS NULL
    AND EXISTS(SELECT 1 FROM dbo.dms_BookingDeliveryReopens reopening
      JOIN dbo.dms_SalesBookings booking ON booking.BookingID=reopening.BookingID
      JOIN dbo.dms_GatePasses pass ON pass.GatePassID=reopening.GatePassID
      JOIN dbo.data_FinanceVoucherInfo original ON original.VoucherID=reopening.DeliveryVoucherID
      JOIN dbo.data_FinanceVoucherInfo mirror ON mirror.VoucherID=reopening.ReversalVoucherID
      WHERE reopening.CompletedAtUtc IS NULL AND reopening.VehicleID=d.VehicleID
       AND reopening.BookingID=d.CurrentBookingID AND booking.Status=''PendingPayment''
       AND booking.AllocatedVehicleID IS NULL AND booking.GatePassIssuedAt IS NULL
       AND booking.DeliveredAt IS NULL AND booking.ClosedAt IS NULL AND booking.DeliveryVoucherID IS NULL
       AND pass.DocType=''BOOKING'' AND pass.DocID=booking.BookingID AND pass.VehicleChassis=d.ChasisNo AND pass.RevokedAt IS NOT NULL
       AND original.Status=''Reversed'' AND original.SourceDocType=''SALES_DELIVERY'' AND original.SourceDocID=booking.BookingID
       AND mirror.Status=''Posted'' AND mirror.ReversesVoucherID=original.VoucherID)
    AND NOT EXISTS(SELECT 1 FROM dbo.dms_GatePasses activePass WHERE activePass.DocType=''BOOKING''
      AND activePass.VehicleChassis=d.ChasisNo AND activePass.RevokedAt IS NULL)
    AND NOT EXISTS(SELECT d.VariantID,CONVERT(varbinary(max),d.ChasisNo),CONVERT(varbinary(max),d.EngineNo),CONVERT(varbinary(max),d.Color),d.ManufactureYear,
      CONVERT(varbinary(max),d.AllocationType),CONVERT(varbinary(max),d.Location),d.ReceivedAt,d.ReceivedByEmployeeID,d.CreatedAt,d.CreatedByEmployeeID,CONVERT(varbinary(max),d.CreatedByName),d.MasterInvoiceVoucherID,d.ReceiptStage,d.InTransitAt
      EXCEPT SELECT i.VariantID,CONVERT(varbinary(max),i.ChasisNo),CONVERT(varbinary(max),i.EngineNo),CONVERT(varbinary(max),i.Color),i.ManufactureYear,
      CONVERT(varbinary(max),i.AllocationType),CONVERT(varbinary(max),i.Location),i.ReceivedAt,i.ReceivedByEmployeeID,i.CreatedAt,i.CreatedByEmployeeID,CONVERT(varbinary(max),i.CreatedByName),i.MasterInvoiceVoucherID,i.ReceiptStage,i.InTransitAt))
   ';
 SET @body=REPLACE(@body,@anchor,@exception+@anchor);
 DECLARE @createAt int=CHARINDEX(N'CREATE',UPPER(@body));
 IF @createAt>0 SET @body=STUFF(@body,@createAt,LEN(N'CREATE'),N'ALTER');
 ELSE IF CHARINDEX(N'ALTER',UPPER(@body))=0 THROW 51066,'Unexpected trigger declaration.',1;
 EXEC sys.sp_executesql @body;
END;
COMMIT TRANSACTION;
