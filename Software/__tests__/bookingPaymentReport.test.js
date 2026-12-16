jest.mock('../config/db', () => ({ getPool: jest.fn(), sql: { Int: 'int', Date: 'date', NVarChar: () => 'nvarchar' } }));
jest.mock('../controllers/systemAccountsController', () => ({ resolveRole: jest.fn() }));
const { getPool } = require('../config/db');
const { resolveRole } = require('../controllers/systemAccountsController');
const controller = require('../controllers/bookingPaymentReportController');
const { masterPositionSql } = require('../services/masterPaymentPositionService');
const { bookingPaymentReportQuery } = require('../services/bookingPaymentReportQuery');
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } });
const base = { BookingID: 1, BookingNo: 'BK-1', BookingDate: new Date('2026-10-01T00:00Z'), Status: 'Allocated',
    IsHistorical: false, NegotiatedPrice: 100, AmountPaidToDate: 100, WholesalePrice: 100, MasterLedgerRemitted: 100 };
function database(rows, recordsets) {
    const values = {}, query = jest.fn(async () => ({ recordset: rows, recordsets }));
    getPool.mockResolvedValue({ request: () => ({ input(key, type, value) { values[key] = value; return this; }, query }) });
    return { query, values };
}
async function report(rows, filters = {}) {
    const db = database(rows), res = response();
    await controller.report({ query: filters }, res);
    expect(res.code).toBe(200);
    return { ...db, ...res.body };
}
beforeEach(() => { jest.clearAllMocks(); resolveRole.mockResolvedValue(999); });

test.each([
    [100, 100, 'complete', 0, 0], [100, 40, 'partial', 60, 0], [100, 0, 'unpaid', 100, 0],
    [100, 120, 'complete', 0, 20], [100, -20, 'unpaid', 120, 0], [0, 0, 'unpriced', 0, 0],
    [100, 99.99, 'partial', 0.01, 0], [100.01, 100.01, 'complete', 0, 0],
])('customer due %s / received %s correctly distinguishes full, partial, unpaid and excess', async (price, paid, status, remaining, overpaid) => {
    const { rows } = await report([{ ...base, NegotiatedPrice: price, AmountPaidToDate: paid }]);
    expect(rows[0]).toMatchObject({ VehiclePrice: price, VehiclePaid: paid, CustomerPaymentStatus: status, CustomerRemaining: remaining, CustomerOverpaid: overpaid });
});

test('customer and Master filters combine independently with AND, including remaining balances', async () => {
    const fixtures = [base, { ...base, BookingID: 2, MasterLedgerRemitted: 30 },
        { ...base, BookingID: 3, AmountPaidToDate: 20, MasterLedgerRemitted: 0 }, { ...base, BookingID: 4, MasterLedgerRemitted: 0 }];
    expect((await report(fixtures, { customerPayment: 'complete', masterPayment: 'partial' })).rows.map(r => r.BookingID)).toEqual([2]);
    expect((await report(fixtures, { customerPayment: 'complete', masterPayment: 'remaining' })).rows.map(r => r.BookingID)).toEqual([2, 4]);
    expect((await report(fixtures, { customerPayment: 'partial', masterPayment: 'unpaid' })).rows.map(r => r.BookingID)).toEqual([3]);
    expect((await report(fixtures, { masterPayment: 'complete' })).rows.map(r => r.BookingID)).toEqual([1]);
});

test('discounted customer price does not reduce Master due without an accepted Master agreement', async () => {
    const { rows } = await report([{ ...base, NegotiatedPrice: 80, AmountPaidToDate: 80, MasterLedgerRemitted: 80 },
        { ...base, BookingID: 2, NegotiatedPrice: 80, AmountPaidToDate: 80, MasterLedgerRemitted: 80, MasterAgreedAmount: 80 }]);
    expect(rows[0]).toMatchObject({ CustomerPaymentStatus: 'complete', MasterDue: 100, MasterRemaining: 20, MasterPaymentStatus: 'partial' });
    expect(rows[1]).toMatchObject({ MasterDue: 80, MasterRemaining: 0, MasterPaymentStatus: 'complete' });
});

test.each([
    [{ IsHistorical: true, HistoricalMasterApprovedAmount: 100, MasterLedgerRemitted: 40 }, 100, true],
    [{ IsHistorical: true, HistoricalMasterApprovedAmount: 60, MasterLedgerRemitted: 100 }, 100, false],
    [{ IsHistorical: false, HistoricalMasterApprovedAmount: 100, MasterLedgerRemitted: 40 }, 40, false],
])('historical approval counts once, using the greater of approval and remittance', async (fields, paid, used) => {
    const { rows } = await report([{ ...base, ...fields }]);
    expect(rows[0]).toMatchObject({ MasterPaid: paid, MasterApprovalUsed: used, MasterLedgerRemitted: fields.MasterLedgerRemitted });
});

test('all primary filters are bound, and closed bookings remain included while cancelled ones are excluded', async () => {
    const { query, values, rows } = await report([{ ...base, Status: 'Closed' }], {
        modelId: '5', variantId: '7', salespersonId: '9', from: '2026-10-01', to: '2026-10-24', search: "O'Brien",
    });
    expect(values).toMatchObject({ gl: 999, modelId: 5, variantId: 7, salespersonId: 9, search: "%O'Brien%" });
    expect(values.from.toISOString()).toBe('2026-10-01T00:00:00.000Z');
    const statement = query.mock.calls[0][0];
    expect(statement).toContain('b.VehicleModelID=@modelId'); expect(statement).toContain('b.VehicleVariantID=@variantId');
    expect(statement).toContain('b.CreatedBy_SalesExecutiveID=@salespersonId');
    expect(statement).toContain("b.Status<>'Cancelled'"); expect(statement).not.toContain("'Closed'");
    expect(statement).toContain('CAST(COALESCE(b.BookingDate,b.CreatedAt) AS DATE)<=@to');
    expect(statement).not.toContain("O'Brien"); expect(rows[0].Status).toBe('Closed');
});

test('remittance query preserves reversals and direct pay orders but excludes delivery settlement and its reversal', () => {
    const regular = masterPositionSql('b.BookingID', '@gl');
    const remitted = masterPositionSql('b.BookingID', '@gl', { excludeDelivery: true });
    expect(regular).not.toContain("AND ISNULL(v.SourceDocType,'')<>'SALES_DELIVERY'");
    expect(remitted).toContain("AND ISNULL(v.SourceDocType,'')<>'SALES_DELIVERY'");
    expect(remitted).toContain("ISNULL(original.SourceDocType,'')<>'SALES_DELIVERY'");
    expect(remitted).toContain("v.Status IN ('Posted','Reversed')");
    expect(remitted).toContain("p.PaymentMode='PayOrder'");
    expect(remitted).toContain('dms_HistoricalMasterAllocations');
});

test('report computes global historical eligibility once and aggregates ledger movements for the filtered scope', () => {
    const query = bookingPaymentReportQuery(["b.Status<>'Cancelled'", 'b.VehicleModelID=@modelId']);
    expect(query.match(/AS Requested/g)).toHaveLength(1);
    expect(query).toContain('INTO #BookingPaymentOrders');
    expect(query).toContain('INTO #BookingPaymentRows');
    expect(query).toContain('WHERE b.Status<>\'Cancelled\' AND b.VehicleModelID=@modelId');
    expect(query.indexOf('WHERE candidate.Requested<=candidate.Available')).toBeLessThan(query.indexOf('MasterLines AS'));
    expect(query).toContain('FROM MasterMovements GROUP BY BookingID');
    expect(query).not.toContain('SUM(mp.Net)');
    expect(query).toContain("UNION SELECT line.SourceDocID WHERE line.SourceDocType='PAY_MASTER'");
    expect(query).toContain("UNION SELECT line.OriginalSourceDocID WHERE line.OriginalSourceDocType='PAY_MASTER'");
    expect(query).toContain("ISNULL(original.SourceDocType,'')<>'SALES_DELIVERY'");
    expect(query).toContain('OPTION (MAXDOP 1)');
});

test('totals use only matching rows and keep overpayments separate from balances owed on other bookings', async () => {
    const fixtures = [{ ...base, AmountPaidToDate: 120 }, { ...base, BookingID: 2, AmountPaidToDate: 40, MasterLedgerRemitted: 20 }];
    const { totals } = await report(fixtures);
    expect(totals).toMatchObject({ count: 2, VehiclePrice: 200, VehiclePaid: 160, CustomerRemaining: 60, CustomerOverpaid: 20, MasterDue: 200, MasterPaid: 120, MasterRemaining: 80 });
    expect((await report(fixtures, { customerPayment: 'partial' })).totals).toMatchObject({ count: 1, VehiclePrice: 100, VehiclePaid: 40 });
});

test.each([
    { from: '2026-02-30' }, { from: '24/10/2026' }, { from: '2026-10-24', to: '2026-10-01' },
    { modelId: '0' }, { variantId: '1;DROP' }, { salespersonId: '-1' }, { modelId: ['1'] }, { variantId: '2147483648' },
    { customerPayment: 'yes' }, { masterPayment: 'Complete' }, { customerPayment: ['complete'] },
])('invalid filters return 400 before querying: %j', async query => {
    const res = response(); await controller.report({ query }, res);
    expect(res.code).toBe(400); expect(getPool).not.toHaveBeenCalled();
});

test('missing Master account configuration is surfaced instead of reporting every Master payment as zero', async () => {
    database([]); resolveRole.mockRejectedValue(Object.assign(new Error('Configure Master account'), { code: 'SYSTEM_ACCOUNT_NOT_CONFIGURED' }));
    const res = response(); await controller.report({ query: {} }, res);
    expect(res.code).toBe(409); expect(res.body.error).toBe('Configure Master account');
});

test('lookup options include booked legacy entries without depending on sales-management permissions', async () => {
    const lists = [[{ ModelID: 4, ModelName: 'Old model' }], [{ VariantID: 8, ModelID: 4 }], [{ SalespersonID: 3 }]];
    const { query } = database([], lists), res = response(); await controller.options({}, res);
    expect(res.body).toEqual({ models: lists[0], variants: lists[1], salespeople: lists[2] });
    expect(query.mock.calls[0][0]).not.toContain('IsActive'); expect(query.mock.calls[0][0]).toContain("b.Status<>'Cancelled'");
});

test.each(['2026-11', '2024-02', '2026-12'])('promised month %s is bound before payment aggregation and combines with other filters', async promisedMonth => {
    const { query, values, totals } = await report([{ ...base, AmountPaidToDate: 40 }], {
        promisedMonth, modelId: '5', customerPayment: 'partial', masterPayment: 'complete',
    });
    expect(values.promisedMonth.toISOString()).toBe(`${promisedMonth}-01T00:00:00.000Z`);
    expect(values.modelId).toBe(5);
    const statement = query.mock.calls[0][0];
    expect(statement).toContain('b.PromisedDeliveryMonth>=@promisedMonth AND b.PromisedDeliveryMonth<=EOMONTH(@promisedMonth)');
    expect(statement.indexOf('b.PromisedDeliveryMonth>=@promisedMonth')).toBeLessThan(statement.indexOf('MasterLines AS'));
    expect(statement).toContain('AND b.VehicleModelID=@modelId');
    expect(statement).not.toContain(promisedMonth);
    expect(totals).toMatchObject({ count: 1, VehiclePaid: 40, CustomerRemaining: 60 });
});

test.each([undefined, ''])('blank promised month retains bookings with and without a promised date: %p', async promisedMonth => {
    const { query, values, rows } = await report([base, { ...base, BookingID: 2, PromisedDeliveryMonth: new Date('2026-11-01T00:00:00Z') }], { promisedMonth });
    expect(values.promisedMonth).toBeUndefined();
    expect(query.mock.calls[0][0]).not.toContain('b.PromisedDeliveryMonth>=@promisedMonth');
    expect(rows.map(row => row.PromisedDeliveryMonth)).toEqual([null, '2026-11']);
});

test.each(['2026-00', '2026-13', '2026-1', '2026-11-01', '0000-01', ['2026-11'], "2026-11';DROP TABLE x;--"])(
    'invalid promised month %p is rejected before database access', async promisedMonth => {
        const res = response(); await controller.report({ query: { promisedMonth } }, res);
        expect(res.code).toBe(400); expect(getPool).not.toHaveBeenCalled();
    });
test('DMS booking number is searchable and returned alongside the internal booking number', async () => {
    const { query, values, rows } = await report([{ ...base, DMSBookingNumber: 'DMS-2026-0482' }], { search: ' DMS-2026-0482 ', promisedMonth: '2026-11' });
    expect(values.search).toBe('%DMS-2026-0482%');
    expect(query.mock.calls[0][0]).toContain('b.DMSBookingNumber LIKE @search');
    expect(query.mock.calls[0][0]).toContain('b.BookingNo,b.DMSBookingNumber');
    expect(query.mock.calls[0][0]).not.toContain('DMS-2026-0482');
    expect(rows[0]).toMatchObject({ BookingNo: 'BK-1', DMSBookingNumber: 'DMS-2026-0482' });
});

test('DMS search treats SQL wildcard characters literally and preserves customer search', async () => {
    const { values, query } = await report([base], { search: "DMS_[42]% O'Brien" });
    expect(values.search).toBe("%DMS[_][[]42][%] O'Brien%");
    expect(query.mock.calls[0][0]).toContain('p.PartyName LIKE @search');
    expect(query.mock.calls[0][0]).toContain('p.PhoneOne LIKE @search');
});
test('booking paid-to-Master total keeps the original remittance after delivery settlement',()=>{
 const {masterNetSql}=require('../services/masterPaymentPositionService');
 const remitted=masterNetSql('@id','@gl',{excludeDelivery:true});
 expect(remitted).toContain("AND ISNULL(v.SourceDocType,'')<>'SALES_DELIVERY'");
 expect(remitted).toContain("AND ISNULL(original.SourceDocType,'')<>'SALES_DELIVERY'");
 expect(masterNetSql('@id','@gl')).not.toContain("AND ISNULL(v.SourceDocType,'')<>'SALES_DELIVERY'");
});


test('owner-confirmed historical settlement clears customer and Master report balances without adding payments',async()=>{
 const{rows}=await report([{...base,AmountPaidToDate:25,MasterLedgerRemitted:40,CustomerSettledAmount:100,MasterSettledAmount:100,SettlementConfirmedBy:'Admin'}]);
 expect(rows[0]).toMatchObject({VehiclePaid:100,CustomerRecordedPaid:25,CustomerRemaining:0,CustomerPaymentStatus:'complete',MasterPaid:100,MasterLedgerRemitted:40,MasterRemaining:0,MasterPaymentStatus:'complete',CustomerSettlementUsed:true,MasterSettlementUsed:true});
});
test('confirmed totals do not double count actual receipts or Master remittances',async()=>{
 const{rows}=await report([{...base,AmountPaidToDate:110,MasterLedgerRemitted:120,CustomerSettledAmount:100,MasterSettledAmount:100}]);
 expect(rows[0]).toMatchObject({VehiclePaid:110,MasterPaid:120,CustomerSettlementUsed:false,MasterSettlementUsed:false,CustomerOverpaid:10,MasterOverpaid:20});
});
test('a later price increase remains payable above the confirmed settlement',async()=>{
 const{rows}=await report([{...base,NegotiatedPrice:150,WholesalePrice:200,AmountPaidToDate:0,MasterLedgerRemitted:0,CustomerSettledAmount:100,MasterSettledAmount:100}]);
 expect(rows[0]).toMatchObject({CustomerRemaining:50,MasterRemaining:100,CustomerPaymentStatus:'partial',MasterPaymentStatus:'partial'});
});
test('settled rows are excluded from both pending filters while unconfirmed rows remain',async()=>{
 const confirmed={...base,AmountPaidToDate:0,MasterLedgerRemitted:0,CustomerSettledAmount:100,MasterSettledAmount:100};
 const unsettled={...base,BookingID:2,AmountPaidToDate:0,MasterLedgerRemitted:0};
 expect((await report([confirmed,unsettled],{customerPayment:'remaining',masterPayment:'remaining'})).rows.map(r=>r.BookingID)).toEqual([2]);
});

test('service and installation details are independent of the vehicle payment position',async()=>{
 const {rows}=await report([{...base,InsuranceDone:1,RegistrationDone:0,TrackerDone:1,TrackerInstalled:1,TrackerCompany:'Company',TrackerInstallerName:'Installer',TrackerInstalledOn:new Date('2026-12-01T00:00:00Z'),TrackerMobileNumber:'03001234567',TrackerInstallationVersion:2}]);
 expect(rows[0]).toMatchObject({InsuranceDone:true,RegistrationDone:false,TrackerDone:true,TrackerInstalled:true,TrackerCompany:'Company',TrackerInstalledOn:'2026-12-01',TrackerInstallationVersion:2,CustomerPaymentStatus:'complete',MasterPaymentStatus:'complete'});
});
