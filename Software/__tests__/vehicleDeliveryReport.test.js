jest.mock('../config/db', () => ({
  getPool: jest.fn(),
  sql: { Date: 'date', NVarChar: () => '' },
}));
const { getPool } = require('../config/db');
const service = require('../services/vehicleDeliveryReportService');
const controller = require('../controllers/vehicleDeliveryReportController');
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
const month = () => service.filters({ mode: 'month', month: '2026-12' });
test('month uses delivery-month boundaries rather than booking date', () => {
  const f = month();
  expect(f.from.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  expect(f.until.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  expect(f.history).toBe('regular');
});
test('single-day filter is inclusive of that day and exclusive of the next', () => {
  const f = service.filters({ mode: 'day', day: '2026-12-02' });
  expect(f.from.toISOString()).toBe('2026-12-02T00:00:00.000Z');
  expect(f.until.toISOString()).toBe('2026-12-03T00:00:00.000Z');
});
test('leap-year February has 29 daily rows including zero-delivery days', () => {
  const f = service.filters({ month: '2028-02' });
  const report = service.summarize([], f);
  expect(report.daily).toHaveLength(29);
  expect(report.through).toBe('2028-02-29');
  expect(report.total).toBe(0);
});
test.each([
  { mode: 'bad' },
  { mode: 'day', day: '2026-02-30' },
  { mode: 'day', day: '' },
  { month: '2026-13' },
  { month: '2026-12-01' },
  { history: 'x' },
  { month: '1000-01' },
  { search: 'x'.repeat(151) },
])('invalid filter rejected before SQL: %p', async (query) => {
  getPool.mockClear();
  const res = response();
  await controller.report({ query }, res);
  expect(res.code).toBe(400);
  expect(getPool).not.toHaveBeenCalled();
});
test('daily and variant totals reconcile with the delivered booking rows', () => {
  const report = service.summarize(
    [
      { BookingID: 1, DeliveryDate: '2026-12-02', ModelName: 'Karvan', VariantName: 'Plus' },
      {
        BookingID: 2,
        DeliveryDate: '2026-12-02',
        ModelName: 'Karvan',
        VariantName: 'Plus',
        IsHistorical: true,
      },
      {
        BookingID: 3,
        DeliveryDate: '2026-12-03',
        ModelName: 'Deepal',
        VariantName: 'S05',
        IsExtremeHistorical: true,
      },
    ],
    month(),
  );
  expect(report).toMatchObject({ total: 3, regular: 1, historical: 2 });
  expect(report.daily.find((d) => d.date === '2026-12-02').delivered).toBe(2);
  expect(report.variants[0]).toMatchObject({ VariantName: 'Plus', Delivered: 2 });
  expect(report.daily.reduce((s, d) => s + d.delivered, 0)).toBe(report.total);
  expect(report.variants.reduce((s, d) => s + d.Delivered, 0)).toBe(report.total);
});
test('query counts delivery evidence rather than allocation or booking date', () => {
  const q = service.reportQuery(month());
  expect(q).toContain('dates.DeliveryAt>=@from AND dates.DeliveryAt<@until');
  expect(q).toContain('COALESCE(b.DeliveredAt,b.GatePassIssuedAt,pass.IssuedAt');
  expect(q).toContain('SELECT TOP(1) gp.GatePassNo');
  expect(q).toContain('gp.RevokedAt IS NULL');
  expect(q).not.toContain('b.BookingDate');
  expect(q).not.toContain("b.Status<>'Cancelled'");
});
test('actual deliveries exclude both historical types and reopened deliveries', () => {
  const q = service.reportQuery(month());
  expect(q).toContain('AND NOT (ISNULL(b.IsHistorical,0)=1 OR ISNULL(b.IsExtremeHistorical,0)=1)');
  expect(q).toContain('reopened.CompletedAtUtc IS NOT NULL');
  expect(q).toContain('DATEADD(hour,5,reopened.CompletedAtUtc)');
});
test('historical and all-record filters are explicit', () => {
  const hist = service.reportQuery(service.filters({ month: '2026-12', history: 'historical' }));
  const all = service.reportQuery(service.filters({ month: '2026-12', history: 'all' }));
  expect(hist).toContain('AND (ISNULL(b.IsHistorical,0)=1 OR ISNULL(b.IsExtremeHistorical,0)=1)');
  expect(all).not.toContain('AND NOT (ISNULL(b.IsHistorical');
  expect(all).not.toContain('AND (ISNULL(b.IsHistorical');
});
test('search text is bound and LIKE wildcards are escaped', async () => {
  const parameters = {};
  let query;
  const pool = {
    request: () => ({
      input(k, t, v) {
        parameters[k] = v;
        return this;
      },
      async query(text) {
        query = text;
        return { recordset: [] };
      },
    }),
  };
  await service.deliveryRows(pool, service.filters({ month: '2026-12', search: "A%_[~]'" }));
  expect(parameters.like).toBe("%A~%~_~[~~~]'%");
  expect(query).not.toContain("A%_[~]'");
  expect(query).toContain('b.DMSBookingNumber LIKE @like');
});
