// Explicit owner confirmations are separate from recorded receipts and ledger remittances.
const ACTION='OwnerConfirmedHistoricalSettlement';
function settlementJoinSql(alias='b') {
 return `OUTER APPLY (
   SELECT TOP(1)
     TRY_CONVERT(DECIMAL(18,2),JSON_VALUE(doc.Value,'$.CustomerSettledAmount')) CustomerSettledAmount,
     TRY_CONVERT(DECIMAL(18,2),JSON_VALUE(doc.Value,'$.MasterSettledAmount')) MasterSettledAmount,
     a.At SettlementConfirmedAt,a.ActorName SettlementConfirmedBy
   FROM dms_SalesAuditLog a
   CROSS APPLY(VALUES(CASE WHEN ISJSON(a.NewValue)=1 THEN a.NewValue ELSE N'{}' END)) doc(Value)
   WHERE a.BookingID=${alias}.BookingID AND a.Action='${ACTION}'
     AND JSON_VALUE(doc.Value,'$.Mode')='HistoricalNoLedger'
     AND TRY_CONVERT(DATE,JSON_VALUE(doc.Value,'$.BookingDate'),23)=CONVERT(DATE,COALESCE(${alias}.BookingDate,${alias}.CreatedAt))
   ORDER BY a.AuditID DESC
 ) settlement`;
}
function settledPaymentPosition(row,recordedMasterPaid) {
 const safe=x=>Number.isFinite(Number(x))?Math.max(0,Number(x)):0;
 const customerRecorded=Number(row.AmountPaidToDate)||0,masterRecorded=Number(recordedMasterPaid)||0;
 const customerApproved=safe(row.CustomerSettledAmount),masterApproved=safe(row.MasterSettledAmount);
 return {customerPaid:customerApproved>0?Math.max(customerRecorded,customerApproved):customerRecorded,masterPaid:masterApproved>0?Math.max(masterRecorded,masterApproved):masterRecorded,
  customerRecorded,customerApproved,masterApproved,customerUsed:customerApproved>0&&customerApproved>customerRecorded,masterUsed:masterApproved>0&&masterApproved>masterRecorded};
}
module.exports={ACTION,settlementJoinSql,settledPaymentPosition};
