const mockQueries = [];
let mockVehicle, mockBooking, mockFailAudit, mockFreightAvailable;
const mockTx = { begin: jest.fn(), commit: jest.fn(), rollback: jest.fn() };
jest.mock('../config/db', () => ({
  getPool: jest.fn(async () => ({})),
  sql: {
    Transaction: jest.fn(() => mockTx),
    Int: 'int',
    DateTime2: 'date',
    NVarChar: () => 'text',
    Request: class {
      constructor() {
        this.values = {};
      }
      input(k, t, v) {
        this.values[k] = v;
        return this;
      }
      async query(query) {
        mockQueries.push({ query, values: this.values });
        if (query.includes('SELECT v.*')) return { recordset: mockVehicle ? [mockVehicle] : [] };
        if (query.includes('SELECT BookingID,AllocatedVehicleID'))
          return { recordset: mockBooking ? [mockBooking] : [] };
        if (query.includes('FROM dms_VehicleFreightSlips'))
          return { recordset: mockFreightAvailable ? [{ FreightSlipID: 5 }] : [] };
        if (query.includes('FROM @updated')) return { recordset: [{ VehicleID: 90 }] };
        if (query.includes('INSERT dms_VehicleReceiptEvents') && mockFailAudit)
          throw Error('Audit failed');
        return { recordset: [] };
      }
    },
  },
}));
const {
  planReceipt,
  parseActualDate,
  updateVehicleReceipt,
} = require('../services/vehicleReceiptWorkflowService');
const catalog = require('../controllers/salesCatalogController');
const now = new Date('2026-11-30T12:00:00Z');
const atMaster = () => ({
  VehicleID: 90,
  Status: 'AtMaster',
  RecordedStockPosition: 'AtMaster',
  AllocationType: 'Booked',
  CurrentBookingID: 8,
  IsDeliveryLocked: false,
});
beforeEach(() => {
  jest.clearAllMocks();
  mockQueries.length = 0;
  mockVehicle = atMaster();
  mockBooking = { BookingID: 8, AllocatedVehicleID: 90, Status: 'Allocated' };
  mockFailAudit = false;
  mockFreightAvailable = true;
});
const movement = () => ({ Status: 'InTransit', ActualMovementAt: '2026-11-28T10:30' });
test('booked chassis requires allocation before transit', () => {
  expect(() => planReceipt({ ...atMaster(), CurrentBookingID: null }, movement(), now)).toThrow(
    'Allocate',
  );
});
test('open allocation skips the booking requirement only', () => {
  expect(
    planReceipt(
      { ...atMaster(), CurrentBookingID: null, AllocationType: 'OpenAllocation' },
      movement(),
      now,
    ),
  ).toMatchObject({ target: 'InTransit' });
  expect(() =>
    planReceipt(
      { ...atMaster(), CurrentBookingID: null, AllocationType: 'OpenAllocation' },
      { Status: 'AtDealer', ActualMovementAt: '2026-11-29T10:30' },
      now,
    ),
  ).toThrow('Follow');
});
test('allocated At Master chassis can enter transit without losing its assignment', () => {
  expect(
    planReceipt({ ...atMaster(), Status: 'Allocated', ReceiptStage: 'AtMaster' }, movement(), now),
  ).toMatchObject({
    from: 'AtMaster',
    target: 'InTransit',
    actualAt: new Date('2026-11-28T10:30:00Z'),
  });
});
test.each(['AtDealer', 'Delivered', 'Sold', 'Allocated', 'Returned'])(
  'At Master cannot jump to %s',
  (Status) => {
    expect(() =>
      planReceipt(atMaster(), { Status, ActualMovementAt: '2026-11-28T10:30' }, now),
    ).toThrow('Follow');
  },
);
test.each([
  '',
  '2026-02-30T12:00',
  '2026-13-01T12:00',
  '2026-11-28',
  '2026-11-28T25:00',
  '2026-11-28T10:00Z',
])('rejects missing or invalid date %s', (date) => {
  expect(() => parseActualDate(date, 'movement', now)).toThrow();
});
test('rejects future Pakistan wall-clock time, not valid earlier time', () => {
  expect(() => parseActualDate('2026-11-30T17:01', 'movement', now)).toThrow('future');
  expect(parseActualDate('2026-11-30T17:00', 'movement', now).toISOString()).toBe(
    '2026-11-30T17:00:00.000Z',
  );
});
test('arrival requires a saved or explicitly provided earlier transit date', () => {
  const v = { ...atMaster(), Status: 'InTransit', RecordedStockPosition: 'InTransit' };
  expect(() =>
    planReceipt(v, { Status: 'AtDealer', ActualMovementAt: '2026-11-29T10:00' }, now),
  ).toThrow('earlier in-transit');
  expect(
    planReceipt(
      v,
      { Status: 'AtDealer', ActualMovementAt: '2026-11-29T10:00', InTransitAt: '2026-11-28T09:00' },
      now,
    ).transitAt.toISOString(),
  ).toBe('2026-11-28T09:00:00.000Z');
});
test('arrival cannot predate dispatch or reset an arrived vehicle to transit', () => {
  const v = {
    ...atMaster(),
    Status: 'InTransit',
    RecordedStockPosition: 'InTransit',
    InTransitAt: '2026-11-28T10:30:00Z',
  };
  expect(() =>
    planReceipt(v, { Status: 'AtDealer', ActualMovementAt: '2026-11-28T09:00' }, now),
  ).toThrow('earlier');
  expect(() =>
    planReceipt({ ...v, Status: 'AtDealer', RecordedStockPosition: 'AtDealer' }, movement(), now),
  ).toThrow('Follow');
});
test.each(['ReceivedAt', 'ReceiptStage', 'CurrentBookingID', 'SoldDeliveredAt'])(
  'rejects direct %s bypass',
  (field) => {
    expect(() => planReceipt(atMaster(), { [field]: '2026-11-28' }, now)).toThrow('workflow');
  },
);
test('lock also applies to metadata-only changes', () => {
  expect(() =>
    planReceipt({ ...atMaster(), IsDeliveryLocked: true }, { Color: 'Red' }, now),
  ).toThrow('delivered');
});
test('date cannot be changed without recording a new stage', () => {
  expect(() =>
    planReceipt(atMaster(), { Status: 'AtMaster', ActualMovementAt: '2026-11-28T09:00' }, now),
  ).toThrow('new receipt stage');
});
test('transaction stores actual dispatch time and its audit together', async () => {
  await updateVehicleReceipt(90, movement(), { userId: 1, userName: 'Admin' });
  expect(mockTx.commit).toHaveBeenCalledTimes(1);
  expect(mockTx.rollback).not.toHaveBeenCalled();
  const update = mockQueries.find((q) => q.query.includes('UPDATE v SET'));
  expect(update.values.transit.toISOString()).toBe('2026-11-28T10:30:00.000Z');
  expect(update.query).not.toContain('CurrentBookingID=');
  expect(mockQueries.some((q) => q.query.includes('INSERT dms_VehicleReceiptEvents'))).toBe(true);
});
test('changed booking link rolls back before stock update', async () => {
  mockBooking.AllocatedVehicleID = 91;
  await expect(updateVehicleReceipt(90, movement(), {})).rejects.toThrow('linked booking');
  expect(mockTx.rollback).toHaveBeenCalledTimes(1);
  expect(mockQueries.some((q) => q.query.includes('UPDATE v SET'))).toBe(false);
});
test('failed movement audit rolls back the stage update', async () => {
  mockFailAudit = true;
  await expect(updateVehicleReceipt(90, movement(), {})).rejects.toThrow('Audit failed');
  expect(mockTx.commit).not.toHaveBeenCalled();
  expect(mockTx.rollback).toHaveBeenCalledTimes(1);
});
test('open arrival updates the memo arrival using the entered time', async () => {
  mockVehicle = {
    ...atMaster(),
    CurrentBookingID: null,
    AllocationType: 'OpenAllocation',
    Status: 'InTransit',
    RecordedStockPosition: 'InTransit',
    InTransitAt: '2026-11-28T10:30:00Z',
  };
  await updateVehicleReceipt(90, { Status: 'AtDealer', ActualMovementAt: '2026-11-29T12:00' }, {});
  expect(
    mockQueries
      .find((q) => q.query.includes('UPDATE dms_OpenAllocationLedger'))
      .values.date.toISOString(),
  ).toBe('2026-11-29T12:00:00.000Z');
});
test.each(['AtMaster', 'AtDealer', 'Allocated', 'Delivered', 'Returned'])(
  'creation refuses %s before any database write',
  async (Status) => {
    const res = {
      code: 200,
      status(n) {
        this.code = n;
        return this;
      },
      json(data) {
        this.data = data;
      },
    };
    await catalog.createVehicle(
      { body: { VariantID: 1, ChasisNo: 'A', EngineNo: 'B', Status } },
      res,
    );
    expect(res.code).toBe(400);
    expect(mockQueries).toHaveLength(0);
  },
);

test('missing freight slip blocks arrival and rolls back before changing stock', async () => {
  mockVehicle = {
    ...atMaster(),
    CurrentBookingID: null,
    AllocationType: 'OpenAllocation',
    Status: 'InTransit',
    RecordedStockPosition: 'InTransit',
    InTransitAt: '2026-11-28T10:30:00Z',
  };
  mockFreightAvailable = false;
  await expect(
    updateVehicleReceipt(90, { Status: 'AtDealer', ActualMovementAt: '2026-11-29T12:00' }, {}),
  ).rejects.toMatchObject({ statusCode: 412 });
  expect(mockTx.rollback).toHaveBeenCalled();
  expect(mockTx.commit).not.toHaveBeenCalled();
  expect(mockQueries.some((q) => q.query.includes('UPDATE v SET'))).toBe(false);
});
test('arrival evidence is scoped to this vehicle and recorded with the receipt event', async () => {
  mockVehicle = {
    ...atMaster(),
    CurrentBookingID: null,
    AllocationType: 'OpenAllocation',
    Status: 'InTransit',
    RecordedStockPosition: 'InTransit',
    InTransitAt: '2026-11-28T10:30:00Z',
  };
  await updateVehicleReceipt(
    90,
    { Status: 'AtDealer', ActualMovementAt: '2026-11-29T12:00', FreightSlipID: 5 },
    {},
  );
  const query = mockQueries.find((q) => q.query.includes('FROM dms_VehicleFreightSlips'));
  expect(query.values).toMatchObject({ vehicle: 90, slip: 5 });
  expect(query.query).toContain('VehicleID=@vehicle');
  expect(
    mockQueries.find((q) => q.query.includes('INSERT dms_VehicleReceiptEvents')).values.freight,
  ).toBe(5);
});
