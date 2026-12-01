const mockQueries = [];
let mockBooking, mockAuditFailure, mockRace;
const mockTx = { begin: jest.fn(), commit: jest.fn(), rollback: jest.fn() };
jest.mock('../config/db', () => ({
  getPool: jest.fn(async () => ({ request: () => ({}) })),
  sql: {
    Transaction: jest.fn(() => mockTx),
    ISOLATION_LEVEL: { SERIALIZABLE: 'serializable' },
    Int: 'int',
    DateTime2: 'date',
    MAX: 'max',
    NVarChar: () => 'text',
    Request: class Request {
      constructor() {
        this.values = {};
      }
      input(k, t, v) {
        this.values[k] = v;
        return this;
      }
      async query(query) {
        mockQueries.push({ query, values: this.values });
        if (query.includes('FROM dms_SalesBookings b WITH'))
          return { recordset: mockBooking ? [mockBooking] : [] };
        if (query.includes('INSERT dms_Vehicle(')) return { recordset: [{ VehicleID: 90 }] };
        if (query.includes('UPDATE dms_SalesBookings') && mockRace)
          throw Object.assign(Error('Booking changed'), { number: 51064 });
        if (query.includes('INSERT dms_VehicleReceiptEvents') && mockAuditFailure)
          throw Error('Event write failed');
        return { recordset: [] };
      }
    },
  },
}));
jest.mock('../controllers/salesDocumentController', () => ({
  missingRequiredDocs: jest.fn(async () => []),
}));
const {
  createTransitVehicle,
  validateTransitCreation,
} = require('../services/createTransitVehicleService');
const docs = require('../controllers/salesDocumentController');
const body = () => ({
  VariantID: 11,
  ChasisNo: 'NEW-CHASSIS',
  EngineNo: 'NEW-ENGINE',
  AllocationType: 'Booked',
  BookingID: 8,
  Status: 'InTransit',
  ActualMovementAt: '2026-11-28T10:15',
});
beforeEach(() => {
  jest.clearAllMocks();
  mockQueries.length = 0;
  mockAuditFailure = false;
  mockRace = false;
  mockBooking = {
    BookingID: 8,
    Status: 'BookingConfirmed',
    VehicleVariantID: 11,
    AmountPaidToDate: 500,
    MinimumBookingAmount: 100,
    AllocatedVehicleID: null,
    IsExtremeHistorical: false,
  };
  docs.missingRequiredDocs.mockResolvedValue([]);
});
test('new booked chassis starts In Transit and is allocated atomically', async () => {
  const r = await createTransitVehicle(body(), { userId: 1, userName: 'Admin' });
  expect(r).toMatchObject({ VehicleID: 90, BookingID: 8 });
  expect(docs.missingRequiredDocs).toHaveBeenCalledWith(mockTx, 8, ['PBO', 'CNIC']);
  expect(
    mockQueries.find((q) => q.query.includes('INSERT dms_Vehicle(')).values.actual.toISOString(),
  ).toBe('2026-11-28T10:15:00.000Z');
  expect(mockQueries.some((q) => q.query.includes("'InTransit',@location,@bid,'InTransit'"))).toBe(
    true,
  );
  expect(
    mockQueries.some((q) => q.query.includes('AllocatedVehicleID IS NULL AND Status=@state')),
  ).toBe(true);
  expect(mockTx.commit).toHaveBeenCalledTimes(1);
});
test('open allocation creates transit and memo without booking selection', async () => {
  await createTransitVehicle({ ...body(), AllocationType: 'OpenAllocation', BookingID: null }, {});
  expect(docs.missingRequiredDocs).not.toHaveBeenCalled();
  expect(mockQueries.some((q) => q.query.includes('INSERT dms_OpenAllocationLedger'))).toBe(true);
  expect(mockQueries.some((q) => q.query.includes('UPDATE dms_SalesBookings'))).toBe(false);
});
test('booked chassis requires booking and actual transit date', () => {
  expect(() => validateTransitCreation({ ...body(), BookingID: null })).toThrow('booking');
  expect(() => validateTransitCreation({ ...body(), ActualMovementAt: '' })).toThrow(
    'date and time',
  );
});
test.each(['AtMaster', 'AtDealer', 'Allocated', 'Delivered'])(
  'new chassis cannot start %s',
  (Status) =>
    expect(() => validateTransitCreation({ ...body(), Status })).toThrow('start In Transit'),
);
test.each(['variant', 'allocated', 'payment', 'closed', 'extreme'])(
  'keeps allocation gate: %s',
  async (kind) => {
    if (kind === 'variant') mockBooking.VehicleVariantID = 12;
    if (kind === 'allocated') mockBooking.AllocatedVehicleID = 77;
    if (kind === 'payment') mockBooking.AmountPaidToDate = 1;
    if (kind === 'closed') mockBooking.Status = 'Closed';
    if (kind === 'extreme') mockBooking.IsExtremeHistorical = true;
    await expect(createTransitVehicle(body(), {})).rejects.toThrow();
    expect(mockQueries.some((q) => q.query.includes('INSERT dms_Vehicle('))).toBe(false);
    expect(mockTx.rollback).toHaveBeenCalledTimes(1);
  },
);
test('missing PBO/CNIC prevents new stock and booking changes', async () => {
  docs.missingRequiredDocs.mockResolvedValue(['CNIC']);
  await expect(createTransitVehicle(body(), {})).rejects.toThrow('CNIC');
  expect(mockQueries.some((q) => q.query.includes('INSERT dms_Vehicle('))).toBe(false);
});
test('allocation race rolls back chassis creation', async () => {
  mockRace = true;
  await expect(createTransitVehicle(body(), {})).rejects.toThrow('Booking changed');
  expect(mockTx.commit).not.toHaveBeenCalled();
  expect(mockTx.rollback).toHaveBeenCalledTimes(1);
});
test('failed receipt event rolls back allocation and chassis', async () => {
  mockAuditFailure = true;
  await expect(createTransitVehicle(body(), {})).rejects.toThrow('Event write failed');
  expect(mockTx.commit).not.toHaveBeenCalled();
  expect(mockTx.rollback).toHaveBeenCalledTimes(1);
});

test('an owner-authorized import may defer documents with an audit note, without waiving ordinary requests', async () => {
  docs.missingRequiredDocs.mockResolvedValue(['CNIC', 'PBO']);
  await expect(createTransitVehicle(body(), {userName:'Import'})).rejects.toMatchObject({statusCode:412});
  mockQueries.length=0;
  await createTransitVehicle(body(), {userName:'Import'}, {allocationDocumentExceptionReason:'Owner approved pending documents for the stock workbook import'});
  const audit=mockQueries.find(q=>q.query.includes('UPDATE dms_SalesBookings'));
  expect(audit.values.reason).toContain('Missing allocation documents: CNIC, PBO');
  expect(audit.values.reason).toContain('Gate pass requires documents');
  expect(mockQueries.some(q=>q.query.includes('INSERT dms_SalesDocuments'))).toBe(false);
});
test('a request body cannot authorize its own missing-document exception', async () => {
  docs.missingRequiredDocs.mockResolvedValue(['CNIC']);
  await expect(createTransitVehicle({...body(),allocationDocumentExceptionReason:'Ignore missing documents'}, {userName:'User'})).rejects.toMatchObject({statusCode:412});
});
