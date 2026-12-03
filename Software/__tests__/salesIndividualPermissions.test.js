jest.mock('../config/db', () => ({ getPool: jest.fn(), sql: {} }));
const service = require('../services/salesPagePermissions');
const registry = require('../config/permissions');
const forms = require('../routes/salesRoutes');
const reports = require('../routes/salesReportsRoutes');
const { catalog } = service;
const response = () => ({
  code: 200,
  status(n) {
    this.code = n;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});
function check(router, path, method, permissions, extra = {}) {
  const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
  if (!layer) throw Error('Missing route ' + path);
  const res = response(),
    next = jest.fn();
  layer.route.stack[0].handle(
    { user: { groupId: 2, permissions: [catalog.marker, ...permissions], modules: [], ...extra } },
    res,
    next,
  );
  return { res, next };
}
test('every Sales form has four controls and every report has a distinct key', () => {
  const section = registry.SECTIONS.find(
    (s) => s.salesIndividual && s.items[0].kind === 'document',
  );
  expect(section.items.filter((i) => i.kind === 'document')).toHaveLength(catalog.forms.length);
  const keys = registry.expandAllPermissionKeys();
  for (const f of catalog.forms)
    for (const action of ['view', 'insert', 'edit', 'delete'])
      expect(keys).toContain(f.key + ':' + action);
  expect(new Set(catalog.reports.map((r) => r.key)).size).toBe(catalog.reports.length);
  expect(catalog.reports).toHaveLength(20);
});
test('legacy role expansion is reviewable and does not rewrite existing rights', () => {
  const original = ['sales_admin_settings', 'sales_reports'];
  const expanded = service.expandSalesPermissions(original);
  expect(original).toEqual(['sales_admin_settings', 'sales_reports']);
  expect(expanded).toContain(catalog.marker);
  expect(expanded).toContain('sales_form_inventory:edit');
  for (const r of catalog.reports) expect(expanded).toContain(r.key);
});
test('saved individual selections never re-expand broad legacy grants', () => {
  const keys = [catalog.marker, 'sales_reports', 'sales_admin_settings', 'sales_form_models:view'];
  expect(service.expandSalesPermissions(keys)).toEqual(keys);
  expect(check(forms, '/models', 'get', keys).next).toHaveBeenCalled();
  expect(check(forms, '/models', 'post', keys).res.code).toBe(403);
  expect(check(forms, '/variants', 'post', keys).res.code).toBe(403);
  expect(check(reports, '/booking-register', 'get', keys).res.code).toBe(403);
});
test.each(['models', 'variants', 'vehicles'])('%s CRUD permissions are independent', (path) => {
  const id = path === 'vehicles' ? 'inventory' : path;
  for (const [method, action] of [
    ['get', 'view'],
    ['post', 'insert'],
    ['put', 'edit'],
    ['delete', 'delete'],
  ]) {
    const route = '/' + path + (method === 'put' || method === 'delete' ? '/:id' : '');
    expect(check(forms, route, method, [`sales_form_${id}:${action}`]).next).toHaveBeenCalled();
    if (method !== 'get')
      expect(
        check(forms, route, method, [`sales_form_${id}:view`, 'sales_admin_settings'], {
          modules: ['sales_admin_settings'],
        }).res.code,
      ).toBe(403);
  }
});
test.each(reports.stack.filter((l) => l.route).map((l) => l.route.path))(
  '%s enforces only its individual report or explicit lookup dependencies',
  (path) => {
    const policy = service.reportPolicy(path);
    expect(policy.keys.length).toBeGreaterThan(0);
    expect(check(reports, path, 'get', [policy.keys[0]]).next).toHaveBeenCalled();
    const other = catalog.reports.find((r) => !policy.keys.includes(r.key));
    expect(check(reports, path, 'get', [other.key, 'sales_reports']).res.code).toBe(403);
  },
);
test('read-only Sales access cannot mutate documents or restore swapped stock', () => {
  const keys = [
    'sales_form_bookings:view',
    'sales_form_inventory:view',
    'report:vehicle_swaps',
    'sales_admin_settings',
  ];
  const extra = { modules: ['sales_admin_settings'] };
  for (const [path, method] of [
    ['/bookings/:id/documents', 'post'],
    ['/bookings/:id/documents/:docId', 'delete'],
    ['/vehicles/:id/swap', 'post'],
    ['/vehicle-swaps/:swapId/restore', 'post'],
  ])
    expect(check(forms, path, method, keys, extra).res.code).toBe(403);
});
test('read-only dependencies do not grant other forms or allow writes', () => {
  const keys = ['sales_form_bookings:insert'];
  expect(check(forms, '/models', 'get', keys).next).toHaveBeenCalled();
  expect(check(forms, '/executives', 'get', keys).next).toHaveBeenCalled();
  expect(check(forms, '/models', 'post', keys).res.code).toBe(403);
  expect(check(forms, '/executives/setup', 'get', keys).res.code).toBe(403);
});
test('existing financial authorities and main-Administrator restrictions remain required', () => {
  const keys = ['sales_form_bookings:edit', 'sales_form_bookings:delete'];
  expect(check(forms, '/bookings/:id/pay-master', 'post', keys).res.code).toBe(403);
  expect(
    check(forms, '/bookings/:id/pay-master', 'post', [...keys, 'sales_master_settlement'], {
      modules: ['sales_master_settlement'],
    }).next,
  ).toHaveBeenCalled();
  expect(check(forms, '/bookings/:id/date', 'patch', keys).res.code).toBe(403);
  expect(check(forms, '/bookings/:id/cancel-closed', 'post', keys).res.code).toBe(403);
});
test('all Sales routes are classified explicitly; unknown routes deny by default', () => {
  for (const layer of forms.stack) {
    if (!layer.route) continue;
    const p = service.classify(layer.route.path, Object.keys(layer.route.methods)[0]);
    expect(p.keys.length > 0 || p.legacyOnly).toBe(true);
  }
  expect(service.classify('/unknown-sensitive-endpoint', 'post').keys).toEqual([]);
});
