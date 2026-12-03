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

const {
  restoreReason,
  validateRestoration,
  restoreVehicleSwap,
} = require('../services/vehicleSwapService');
const swapped = { ...vehicle, Status: 'Swapped' };
const swap = { SwapID: 5, VehicleID: 1, RestoredAtUtc: null };
test.each([undefined, null, '', '   ', 'a'.repeat(1001), {}])(
  'restoration requires a nonempty reason: %p',
  (value) => expect(() => restoreReason(value)).toThrow('reason'),
);
test('restoration reason is trimmed', () =>
  expect(restoreReason('  Accidentally selected Swapped  ')).toBe('Accidentally selected Swapped'));
test('an unassigned swapped unit can be restored', () =>
  expect(() => validateRestoration(swapped, swap)).not.toThrow());
test.each([
  [{ ...swapped, IsDeliveryLocked: true }, swap, 'delivered'],
  [{ ...swapped, CurrentBookingID: 3 }, swap, 'assigned'],
  [{ ...swapped, HasBooking: true }, swap, 'assigned'],
  [{ ...swapped, Status: 'AtDealer' }, swap, 'currently swapped'],
  [{ ...swapped, AllocationType: 'Booked' }, swap, 'Open Allocation'],
  [swapped, { ...swap, RestoredAtUtc: '2026-12-03T10:00:00' }, 'already been restored'],
  [swapped, { ...swap, VehicleID: 2 }, 'has changed'],
  [null, swap, 'not found'],
  [swapped, null, 'not found'],
])('restoration rejects stale, booked or delivered stock: %p', (v, s, message) =>
  expect(() => validateRestoration(v, s)).toThrow(message),
);
test('a missing reason or invalid ID does not open the database', async () => {
  getPool.mockClear();
  await expect(restoreVehicleSwap(1, { Reason: '  ' }, {})).rejects.toMatchObject({
    statusCode: 400,
  });
  await expect(restoreVehicleSwap(0, { Reason: 'Mistake' }, {})).rejects.toMatchObject({
    statusCode: 400,
  });
  expect(getPool).not.toHaveBeenCalled();
});

test('report-only users cannot restore stock; inventory managers and Admin can', () => {
  const router = require('../routes/salesRoutes');
  const guard = router.stack.find((l) => l.route?.path === '/vehicle-swaps/:swapId/restore').route
    .stack[0].handle;
  const response = () => ({
    status(n) {
      this.code = n;
      return this;
    },
    json(body) {
      this.body = body;
    },
  });
  const denied = response(),
    next = jest.fn();
  guard({ user: { groupId: 2, modules: [], permissions: ['report:vehicle_swaps'] } }, denied, next);
  expect(denied.code).toBe(403);
  expect(next).not.toHaveBeenCalled();
  for (const user of [
    { groupId: 1 },
    { groupId: 2, permissions: ['sales_master_settlement'] },
    { groupId: 2, permissions: ['sales_admin_settings'] },
  ]) {
    const allowed = jest.fn();
    guard({ user }, response(), allowed);
    expect(allowed).toHaveBeenCalled();
  }
});
