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
