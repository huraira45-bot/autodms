jest.mock('../config/db', () => ({
  getPool: jest.fn(),
  sql: { Date: 'date', NVarChar: () => '' },
}));
const { getPool } = require('../config/db');
const service = require('../services/vehicleMovementReportsService');
const controller = require('../controllers/vehicleMovementReportsController');
const res = () => ({
  code: 200,
  status(n) {
    this.code = n;
    return this;
  },
  json(body) {
    this.body = body;
  },
});
beforeEach(() => jest.clearAllMocks());
test('date range includes the entire last day', () => {
  const f = service.filters({ from: '2026-12-01', to: '2026-12-02' });
  expect(f.from.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  expect(f.until.toISOString()).toBe('2026-12-03T00:00:00.000Z');
});
test.each([
  { from: '2026-02-30' },
  { from: '2026-12-03', to: '2026-12-02' },
  { from: '' },
  { to: 'bad' },
  { search: 'x'.repeat(151) },
])('invalid report inputs are refused without querying the database: %p', async (query) => {
  const response = res();
  await controller.gr({ query }, response);
  expect(response.code).toBe(400);
  expect(getPool).not.toHaveBeenCalled();
});
test('GR uses all issued booking gate passes and active uploaded certificates', () => {
  const q = service.queryFor('gr');
  expect(q).toContain("gp.DocType='BOOKING'");
  expect(q).toContain('gp.RevokedAt IS NULL');
  expect(q).toContain("DocType='VehicleDeliveryAcceptance'");
  expect(q).toContain('DeletedAt IS NULL');
  expect(q).not.toContain('IsHistorical');
  expect(q).toContain('pass.IssuedAt>=@from');
  expect(q).toContain('certificate.DocumentID AS AcceptanceDocumentID');
});
test('GI retains allocated stock at dealership, excludes delivered vehicles and uses actual arrival date', () => {
  const q = service.queryFor('gi');
  expect(q).toContain("v.Status='Allocated'");
  expect(q).toContain("='AtDealer'");
  expect(q).toContain('COALESCE(v.ReceivedAt,receipt.ActualAt)>=@from');
  expect(q).toContain('deliveredBooking');
  expect(q).toContain('deliveryHistory');
  expect(q).toContain('freight.FreightSlipID');
  expect(q).toContain('FreightSlipID=receipt.FreightSlipID');
});
test('unknown report kinds are rejected', () => expect(() => service.queryFor('bad')).toThrow());
test.each(['gr', 'gi'])(
  '%s binds search/date filters and reports missing legacy evidence without hiding rows',
  async (kind) => {
    const values = {};
    let query;
    const rows = [
      { BookingID: 1, VehicleID: 2 },
      { BookingID: 2, VehicleID: 3, AcceptanceDocumentID: 7, FreightSlipID: 9 },
    ];
    const pool = {
      request: () => ({
        input(k, t, v) {
          values[k] = v;
          return this;
        },
        async query(text) {
          query = text;
          return { recordset: rows };
        },
      }),
    };
    const report = await service.report(
      pool,
      kind,
      service.filters({ from: '2026-12-01', to: '2026-12-02', search: "a%_'" }),
    );
    expect(report).toMatchObject({
      total: 2,
      missingDocuments: 1,
      from: '2026-12-01',
      to: '2026-12-02',
    });
    expect(values.like).toBe("%a~%~_'%");
    expect(query).not.toContain("a%_'");
  },
);
