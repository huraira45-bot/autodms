jest.mock('../config/db', () => ({ sql: {}, getPool: jest.fn() }));
const S = require('../services/trackerInstallationService');
const data = () => ({
  TrackerCompany: 'Tracker Company',
  InstallerName: 'Installer',
  InstalledOn: '2026-01-01',
  MobileNumber: '03001234567',
  ExpectedVersion: 0,
});
test('requires all installation details before marking installed', () => {
  expect(S.validate(data())).toEqual(data());
  for (const field of ['TrackerCompany', 'InstallerName', 'InstalledOn', 'MobileNumber'])
    expect(() => S.validate({ ...data(), [field]: '' })).toThrow();
});
test.each(['2026-02-30', 'bad', '2099-12-31'])(
  'rejects invalid/future installation date %s',
  (InstalledOn) => expect(() => S.validate({ ...data(), InstalledOn })).toThrow(),
);
test.each(['abc', '123', '1234567890123456'])('rejects invalid mobile %s', (MobileNumber) =>
  expect(() => S.validate({ ...data(), MobileNumber })).toThrow(),
);
test('rejects hidden booking/financial fields and missing version', () => {
  expect(() => S.validate({ ...data(), AmountPaid: 1000 })).toThrow(/Only tracker/);
  expect(() => S.validate({ ...data(), ExpectedVersion: undefined })).toThrow(/Reload/);
});
describe('tracker permissions', () => {
  const router = require('../routes/trackerInstallationRoutes');
  function guard(method, permission) {
    const layer = router.stack.find((l) => l.route?.methods[method] && l.route.path === '/:id');
    const next = jest.fn(),
      res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    layer.route.stack[0].handle({ user: { groupId: 2, permissions: [permission] } }, res, next);
    return { next, res };
  }
  test.each([
    ['post', 'insert'],
    ['put', 'edit'],
    ['delete', 'delete'],
  ])('%s needs separate %s authority', (method, action) => {
    expect(guard(method, 'sales_form_tracker_installations:' + action).next).toHaveBeenCalled();
    const denied = guard(method, 'report:booking_payments');
    expect(denied.next).not.toHaveBeenCalled();
    expect(denied.res.status).toHaveBeenCalledWith(403);
  });
});
