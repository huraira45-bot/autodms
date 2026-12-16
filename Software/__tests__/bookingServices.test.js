jest.mock('../config/db', () => ({ sql: {} }));
const S = require('../services/bookingServiceService');
describe('booking service money and settlement rules', () => {
  test('splits only positive surplus in paise without changing the vendor cost', () => {
    expect(S.split('10000', '8000')).toEqual({ bill: 8000, employee: 1000, company: 1000 });
    expect(S.split('100.01', '100')).toEqual({ bill: 100, employee: 0, company: 0.01 });
    expect(S.split(100, 100)).toEqual({ bill: 100, employee: 0, company: 0 });
  });
  test.each(['', '-1', '0', '1.001', '1e3', 'Infinity', 'NaN', '9999999999999'])(
    'rejects invalid receipt/bill amount %s',
    (v) => expect(() => S.money(v)).toThrow(),
  );
  test('does not invent a loss account for a vendor bill above the customer receipt', () =>
    expect(() => S.split(100, 101)).toThrow(/loss/));
  test.each(['2026-02-30', '2026-13-01', 'bad'])('rejects invalid dates %s', (v) =>
    expect(() => S.date(v)).toThrow(),
  );
  test('accepts proper calendar date', () => expect(S.date('2026-12-15')).toBe('2026-12-15'));
  test('payment proof is mandatory before database writes', async () =>
    await expect(S.createSale({}, {}, null, {})).rejects.toThrow(/proof/));
});
describe('each service screen and report has its own permission', () => {
  const catalog = require('../shared/salesAccess.json');
  test.each(['booking_services', 'service_vendors', 'service_bills'])(
    '%s exposes separate CRUD rights',
    (id) => {
      const f = catalog.forms.find((f) => f.id === id);
      expect(f.key).toBe('sales_form_' + id);
      expect(Object.keys(f.legacy).sort()).toEqual(['delete', 'edit', 'insert', 'view']);
    },
  );
  test.each(['vendor', 'salesperson', 'incentives'])('%s report is independently grantable', (id) =>
    expect(catalog.reports.find((r) => r.key === 'report:booking_service_' + id)).toBeDefined(),
  );
});

describe('booking service API access boundaries', () => {
  const router = require('../routes/bookingServiceRoutes');
  function guard(path, method, permissions) {
    const route = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() },
      next = jest.fn();
    route.route.stack[0].handle({ user: { groupId: 2, permissions } }, res, next);
    return { res, next };
  }
  test.each([
    ['/sales', 'post', 'sales_form_booking_services:insert'],
    ['/sales/:id/bill', 'put', 'sales_form_service_bills:edit'],
    ['/sales/:id/settle', 'post', 'sales_form_service_bills:edit'],
    ['/vendors', 'post', 'sales_form_service_vendors:insert'],
    ['/reports/vendors', 'get', 'report:booking_service_vendor'],
    ['/reports/salespeople', 'get', 'report:booking_service_salesperson'],
    ['/reports/incentives', 'get', 'report:booking_service_incentives'],
  ])('%s requires its own action before any upload or SQL work', (path, method, key) => {
    expect(guard(path, method, [key]).next).toHaveBeenCalled();
    const denied = guard(path, method, ['sales_form_bookings:view']);
    expect(denied.next).not.toHaveBeenCalled();
    expect(denied.res.status).toHaveBeenCalledWith(403);
  });
  test('report access cannot record or settle services', () => {
    expect(
      guard('/sales', 'post', ['report:booking_service_vendor']).res.status,
    ).toHaveBeenCalledWith(403);
    expect(
      guard('/sales/:id/settle', 'post', ['report:booking_service_incentives']).res.status,
    ).toHaveBeenCalledWith(403);
  });
});

describe('services before delivery and vendor selection', () => {
  test.each(['Draft', 'PendingPayment', 'Allocated', 'GatePassIssued', 'Closed'])(
    'allows %s bookings regardless of gate pass',
    (Status) => {
      const booking = { Status, PartyGLID: 123, GatePassIssuedAt: null };
      expect(S.validateBooking(booking)).toBe(booking);
    },
  );
  test('rejects cancelled bookings and missing customer accounts', () => {
    expect(() => S.validateBooking({ Status: 'Cancelled', PartyGLID: 123 })).toThrow(/cancelled/);
    expect(() => S.validateBooking({ Status: 'Draft' })).toThrow(/account/);
  });
  test('requires a vendor before writing a service sale', async () => {
    await expect(
      S.createSale({}, { ServiceType: 'Insurance' }, { filename: 'proof.pdf' }, {}),
    ).rejects.toThrow(/Vendor/);
  });
});

describe('vendor matches the service being sold', () => {
  const { sql } = require('../config/db');
  let Request;
  beforeEach(() => {
    Request = sql.Request;
  });
  afterEach(() => {
    sql.Request = Request;
  });
  function result(row) {
    sql.Request = jest.fn(() => ({
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockResolvedValue({ recordset: row ? [row] : [] }),
    }));
  }
  test('accepts a matching or universal active vendor', async () => {
    result({ ServiceType: 'Insurance' });
    await expect(S.requireVendor({}, 1, 'Insurance')).resolves.toBe(1);
    result({ ServiceType: 'All' });
    await expect(S.requireVendor({}, 2, 'Tracker')).resolves.toBe(2);
  });
  test('rejects a vendor for another service and inactive/missing vendors', async () => {
    result({ ServiceType: 'Registration' });
    await expect(S.requireVendor({}, 1, 'Tracker')).rejects.toThrow(/active vendor/);
    result(null);
    await expect(S.requireVendor({}, 1, 'Tracker')).rejects.toThrow(/active vendor/);
  });
});

describe('service employee selection', () => {
  const { sql } = require('../config/db');
  let original;
  beforeEach(() => {
    original = sql.Request;
  });
  afterEach(() => {
    sql.Request = original;
  });
  test('accepts an active HR employee without requiring a sales roster membership', async () => {
    const query = jest
      .fn()
      .mockResolvedValue({ recordset: [{ EmployeeID: 55, EmployeeName: 'Workshop Employee' }] });
    sql.Request = jest.fn(() => ({ input: jest.fn().mockReturnThis(), query }));
    await expect(S.requireActiveEmployee({}, 55)).resolves.toEqual({
      EmployeeID: 55,
      EmployeeName: 'Workshop Employee',
    });
    expect(query.mock.calls[0][0]).not.toMatch(/dms_SalesExecutives/);
  });
  test('rejects unavailable employees', async () => {
    sql.Request = jest.fn(() => ({
      input: jest.fn().mockReturnThis(),
      query: jest.fn().mockResolvedValue({ recordset: [] }),
    }));
    await expect(S.requireActiveEmployee({}, 55)).rejects.toThrow(/active employee/);
  });
});
describe('service voucher narration', () => {
  const { serviceNarration } = require('../services/bookingServiceNarrationService');
  test.each(['Receipt', 'Payment', 'Allocation'])(
    '%s includes customer chassis and full booking reference',
    (kind) => {
      const n = serviceNarration({ ServiceType: 'Registration', ServiceID: 1 }, kind, {
        CustomerName: 'MOHSIN KHURSHID A/C UBL',
        ChasisNo: 'NKMAAB3R3T1005899',
        BookingNo: 'BK-2026-0532',
        VariantName: 'KARVAN POWER PLUS 1.2L (UG)',
      });
      expect(n).toContain('MOHSIN KHURSHID A/C UBL');
      expect(n).toContain('NKMAAB3R3T1005899');
      expect(n).toContain('BK-2026-0532');
      expect(n).toContain('Variant: KARVAN POWER PLUS 1.2L (UG)');
    },
  );
  test('identifies unallocated chassis while allowing early service sales', () =>
    expect(
      serviceNarration({ ServiceType: 'Tracker', ServiceID: 2 }, 'Receipt', {
        CustomerName: 'Customer',
        BookingNo: 'BK-2026-0001',
      }),
    ).toContain('Chassis: not allocated'));
});
