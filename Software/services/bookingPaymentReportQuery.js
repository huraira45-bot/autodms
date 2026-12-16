const { settlementJoinSql } = require('./bookingBalanceSettlementService');
const { historicalPayOrderSql, masterAccountSql } = require('./masterPaymentPositionService');

// conditions contains only application-owned predicates with bound parameters.
// Materialize global historical PO eligibility once: its capacity window must
// include payments on bookings outside the user's report filters.
function bookingPaymentReportQuery(conditions) {
    return `SET NOCOUNT ON;
        IF OBJECT_ID('tempdb..#BookingPaymentRows') IS NOT NULL DROP TABLE #BookingPaymentRows;
        IF OBJECT_ID('tempdb..#BookingPaymentOrders') IS NOT NULL DROP TABLE #BookingPaymentOrders;

        SELECT b.BookingID,b.BookingNo,b.DMSBookingNumber,b.Status,b.IsHistorical,b.VehicleModelID,b.VehicleVariantID,
            b.CreatedBy_SalesExecutiveID AS SalespersonID,
            CAST(COALESCE(b.BookingDate,b.CreatedAt) AS DATE) AS BookingDate,b.PromisedDeliveryMonth,
            COALESCE(NULLIF(b.HistoricalCustomerName,''),p.PartyName) AS CustomerName,p.PhoneOne AS Phone,m.ModelName,v.VariantName,veh.ChasisNo,
            e.EmployeeName AS SalespersonName,b.NegotiatedPrice,b.AmountPaidToDate,
            b.MasterAgreedAmount,b.MasterPriceBeforeDiscount,v.WholesalePrice,b.HistoricalMasterApprovedAmount,
            settlement.CustomerSettledAmount,settlement.MasterSettledAmount,settlement.SettlementConfirmedAt,settlement.SettlementConfirmedBy
        INTO #BookingPaymentRows
        FROM dms_SalesBookings b
        LEFT JOIN gen_PartiesInfo p ON p.PartyID=b.PartyID
        LEFT JOIN dms_VehicleModel m ON m.ModelID=b.VehicleModelID
        LEFT JOIN dms_VehicleVariant v ON v.VariantID=b.VehicleVariantID
        LEFT JOIN dms_Vehicle veh ON veh.VehicleID=b.AllocatedVehicleID
        LEFT JOIN gen_EmployeeInfo e ON e.EmployeeID=b.CreatedBy_SalesExecutiveID
        ${settlementJoinSql('b')}
        WHERE ${conditions.join(' AND ')};
        CREATE UNIQUE CLUSTERED INDEX IX_BookingPaymentRows ON #BookingPaymentRows(BookingID);

        SELECT po.BookingID,po.GLCAID,po.Amount INTO #BookingPaymentOrders
        FROM (${historicalPayOrderSql('@gl')}) po
        OPTION (MAXDOP 1);

        WITH ${masterMovementCtes()}
        SELECT report.*,ISNULL(paid.MasterLedgerRemitted,0) AS MasterLedgerRemitted,
            ISNULL(services.InsuranceDone,0) InsuranceDone,ISNULL(services.RegistrationDone,0) RegistrationDone,ISNULL(services.TrackerDone,0) TrackerDone,
            CAST(CASE WHEN tracker.BookingID IS NOT NULL AND tracker.IsDeleted=0 THEN 1 ELSE 0 END AS bit) TrackerInstalled,
            CASE WHEN tracker.IsDeleted=0 THEN tracker.TrackerCompany END TrackerCompany,CASE WHEN tracker.IsDeleted=0 THEN tracker.InstallerName END TrackerInstallerName,
            CASE WHEN tracker.IsDeleted=0 THEN tracker.InstalledOn END TrackerInstalledOn,CASE WHEN tracker.IsDeleted=0 THEN tracker.MobileNumber END TrackerMobileNumber,
            ISNULL(tracker.Version,0) TrackerInstallationVersion
        FROM #BookingPaymentRows report
        LEFT JOIN (SELECT BookingID,SUM(Amount) AS MasterLedgerRemitted FROM MasterMovements GROUP BY BookingID) paid
            ON paid.BookingID=report.BookingID
        ${bookingServiceStatusJoins()}
        ORDER BY report.BookingDate DESC,report.BookingID DESC
        OPTION (MAXDOP 1);

        DROP TABLE #BookingPaymentOrders;
        DROP TABLE #BookingPaymentRows;`;
}
function bookingServiceStatusJoins() { return `        LEFT JOIN (
            SELECT s.BookingID,MAX(CASE WHEN s.ServiceType='Insurance' THEN 1 ELSE 0 END) InsuranceDone,
                MAX(CASE WHEN s.ServiceType='Registration' THEN 1 ELSE 0 END) RegistrationDone,
                MAX(CASE WHEN s.ServiceType='Tracker' THEN 1 ELSE 0 END) TrackerDone
            FROM dms_BookingServices s JOIN #BookingPaymentRows scope ON scope.BookingID=s.BookingID
            JOIN data_FinanceVoucherInfo receipt ON receipt.VoucherID=s.ReceiptVoucherID
                AND receipt.Status='Posted' AND receipt.ReversesVoucherID IS NULL
                AND receipt.SourceDocType='BOOKING_SERVICE_RECEIPT' AND receipt.SourceDocID=s.ServiceID
            GROUP BY s.BookingID
        ) services ON services.BookingID=report.BookingID
        LEFT JOIN dms_BookingTrackerInstallations tracker ON tracker.BookingID=report.BookingID
`; }
function masterMovementCtes(scope = '#BookingPaymentRows', orders = '#BookingPaymentOrders', { excludeDelivery = true } = {}) {
    return `        MasterLines AS (
            SELECT d.BookingID,d.Debit,d.Credit,v.SourceDocType,v.SourceDocID,
                original.SourceDocType AS OriginalSourceDocType,original.SourceDocID AS OriginalSourceDocID
            FROM data_FinanceVoucherDetail d
            JOIN data_FinanceVoucherInfo v ON v.VoucherID=d.VoucherID
            LEFT JOIN data_FinanceVoucherInfo original ON original.VoucherID=v.ReversesVoucherID
            WHERE v.Status IN ('Posted','Reversed') AND ${masterAccountSql('d', '@gl')}
                ${excludeDelivery ? "AND ISNULL(v.SourceDocType,'')<>'SALES_DELIVERY' AND ISNULL(original.SourceDocType,'')<>'SALES_DELIVERY'" : ''}
        ), MasterMovements AS (
            SELECT target.BookingID,ISNULL(line.Debit,0)-ISNULL(line.Credit,0) AS Amount,
                ISNULL(line.Debit,0) AS Debit,ISNULL(line.Credit,0) AS Credit
            FROM MasterLines line
            CROSS APPLY (
                SELECT line.BookingID
                UNION SELECT line.SourceDocID WHERE line.SourceDocType='PAY_MASTER'
                UNION SELECT line.OriginalSourceDocID WHERE line.OriginalSourceDocType='PAY_MASTER'
            ) target
            JOIN ${scope} scope ON scope.BookingID=target.BookingID
            UNION ALL
            SELECT a.BookingID,a.Amount,a.Amount,0 FROM dms_HistoricalMasterAllocations a
            JOIN data_FinanceVoucherInfo v ON v.VoucherID=a.VoucherID
            JOIN ${scope} scope ON scope.BookingID=a.BookingID
            WHERE v.Status='Posted' AND v.ReversesVoucherID IS NULL
            UNION ALL
            SELECT po.BookingID,po.Amount,po.Amount,0 FROM ${orders} po
            JOIN ${scope} scope ON scope.BookingID=po.BookingID
        )
`;
}
function bookingAccountReconciliationQuery() {
    return `SET NOCOUNT ON;
        IF OBJECT_ID('tempdb..#BookingReconciliationRows') IS NOT NULL DROP TABLE #BookingReconciliationRows;
        IF OBJECT_ID('tempdb..#BookingReconciliationOrders') IS NOT NULL DROP TABLE #BookingReconciliationOrders;
        SELECT b.BookingID,b.BookingNo,b.Status,veh.ChasisNo,COALESCE(NULLIF(b.HistoricalCustomerName,''),p.PartyName) AS PartyName
        INTO #BookingReconciliationRows
        FROM dms_SalesBookings b
        LEFT JOIN dms_Vehicle veh ON veh.VehicleID=b.AllocatedVehicleID
        LEFT JOIN gen_PartiesInfo p ON p.PartyID=b.PartyID
        WHERE b.Status NOT IN ('Closed','Cancelled','CancellationApproved');
        CREATE UNIQUE CLUSTERED INDEX IX_BookingReconciliationRows ON #BookingReconciliationRows(BookingID);
        SELECT po.BookingID,po.GLCAID,po.Amount INTO #BookingReconciliationOrders
        FROM (${historicalPayOrderSql('@gl')}) po OPTION (MAXDOP 1);
        WITH ${masterMovementCtes('#BookingReconciliationRows', '#BookingReconciliationOrders', { excludeDelivery: false })}
        SELECT report.*,ISNULL(paid.PaidToMaster,0) AS PaidToMaster,ISNULL(paid.SettledAtDelivery,0) AS SettledAtDelivery
        FROM #BookingReconciliationRows report
        LEFT JOIN (SELECT BookingID,SUM(Debit) AS PaidToMaster,SUM(Credit) AS SettledAtDelivery
                   FROM MasterMovements GROUP BY BookingID) paid ON paid.BookingID=report.BookingID
        ORDER BY report.BookingID DESC OPTION (MAXDOP 1);
        DROP TABLE #BookingReconciliationOrders;
        DROP TABLE #BookingReconciliationRows;`;
}
module.exports = { bookingServiceStatusJoins, bookingPaymentReportQuery, masterMovementCtes, bookingAccountReconciliationQuery };
