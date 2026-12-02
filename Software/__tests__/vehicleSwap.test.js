jest.mock('../config/db', () => ({ sql: {}, getPool: jest.fn() }));
const { validateSwap, swapVehicle } = require('../services/vehicleSwapService');
const { getPool } = require('../config/db');
const { planReceipt } = require('../services/vehicleReceiptWorkflowService');
const vehicle = {
  VehicleID: 1,
  Status: 'AtDealer',
  RecordedStockPosition: 'AtDealer',
  AllocationType: 'OpenAllocation',
  ReceivedAt: '2026-11-20T10:00:00Z',
};
const body = { ActualMovementAt: '2026-12-01T11:30', Remarks: '  Returned for swap  ' };
const files = [
  {
    path: 'uploads/sales/proof.pdf',
    size: 100,
    originalname: 'proof.pdf',
    mimetype: 'application/pdf',
  },
];
const now = new Date('2026-12-02T10:00:00Z');
test('valid swap records the real date and trims remarks', () => {
  const p = validateSwap(vehicle, body, files, now);
  expect(p.actualAt.toISOString()).toBe('2026-12-01T11:30:00.000Z');
  expect(p.remarks).toBe('Returned for swap');
});
test.each([
  [{ ...vehicle, Status: 'Swapped' }, 'already been swapped'],
  [{ ...vehicle, IsDeliveryLocked: true }, 'delivered'],
  [{ ...vehicle, AllocationType: 'Booked' }, 'Only Open Allocation'],
  [{ ...vehicle, RecordedStockPosition: 'InTransit' }, 'Only Open Allocation'],
  [{ ...vehicle, CurrentBookingID: 100 }, 'assigned'],
  [{ ...vehicle, HasBooking: true }, 'assigned'],
  [null, 'not found'],
])('swap rejects ineligible vehicles before any writes: %p', (v, msg) =>
  expect(() => validateSwap(v, body, files, now)).toThrow(msg),
);
test.each([[], null, [{ ...files[0], size: 0 }], [{ size: 100 }], Array(11).fill(files[0])])(
  'supporting documents are mandatory: %p',
  (f) => expect(() => validateSwap(vehicle, body, f, now)).toThrow('supporting document'),
);
test.each(['2026-02-30T10:00', '2026-11-19T10:00', '2026-12-10T10:00', '', null])(
  'invalid, pre-arrival or future swap date is refused: %p',
  (date) =>
    expect(() => validateSwap(vehicle, { ...body, ActualMovementAt: date }, files, now)).toThrow(),
);
test('oversized or malformed remarks are rejected', () => {
  for (const Remarks of ['a'.repeat(1001), {}])
    expect(() => validateSwap(vehicle, { ...body, Remarks }, files, now)).toThrow('Remarks');
});
test('generic inventory editor cannot restore or change a swapped chassis', () =>
  expect(() => planReceipt({ ...vehicle, Status: 'Swapped' }, { Color: 'White' })).toThrow(
    'cannot be edited or restocked',
  ));
test('invalid vehicle ID never opens the database', async () => {
  await expect(swapVehicle(0, body, files, {})).rejects.toMatchObject({ statusCode: 400 });
  expect(getPool).not.toHaveBeenCalled();
});
