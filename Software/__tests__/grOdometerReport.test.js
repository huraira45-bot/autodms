jest.mock('../config/db', () => ({
  sql: { DateTime: 'datetime', Int: 'int', NVarChar: () => 'nvarchar' },
  getPool: jest.fn(),
}));
const {
  parseFilters,
  currentMonth,
  odometerBand,
  assembleReport,
  loadRows,
} = require('../services/grOdometerReportService');
const { getPool } = require('../config/db');
const controller = require('../controllers/grOdometerReportController');
const res = () => ({
  code: 200,
  status(n) {
    this.code = n;
    return this;
  },
  json(data) {
    this.data = data;
    return this;
  },
});

test('month boundaries are timezone-safe, including leap February and December', () => {
  for (const [month, start, end] of [
    ['2026-12', '2026-12-01', '2027-01-01'],
    ['2024-02', '2024-02-01', '2024-03-01'],
  ]) {
    const f = parseFilters({ month });
    expect(f.from.toISOString().slice(0, 10)).toBe(start);
    expect(f.until.toISOString().slice(0, 10)).toBe(end);
    expect(f.finalized).toBe('finalized');
    expect(f.band).toBe('all');
  }
  expect(currentMonth(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01');
});
test.each(['', '2026-00', '2026-13', '26-12', '2026-12-01', '1752-12', '9999-12', {}, ['2026-12']])(
  'rejects invalid report month %p',
  (month) => {
    expect(() => parseFilters({ month })).toThrow(/month/);
  },
);
test.each([12499, 17500.01, 20000, 22499.99, 27501, null, undefined, '', 'unknown'])(
  'excludes missing, gap or outside odometer %p',
  (value) => expect(odometerBand(value)).toBeNull(),
);
test.each([
  [12500, '12500-17500'],
  [15000, '12500-17500'],
  [17500, '12500-17500'],
  [22500, '22500-27500'],
  [27500, '22500-27500'],
])('includes boundary/reading %p', (value, band) => expect(odometerBand(value).key).toBe(band));
test('invalid bands, status, array search and long search are rejected', () => {
  for (const q of [
    { band: '0-999999' },
    { finalized: 'draft' },
    { search: ['name'] },
    { search: 'x'.repeat(151) },
  ])
    expect(() => parseFilters({ month: '2026-12', ...q })).toThrow();
});
test('keeps each visit once, links all work/parts by job card and counts distinct vehicles', () => {
  const f = parseFilters({ month: '2026-12' });
  const report = assembleReport(
    [
      [
        { JobCardId: 1, Odometer: 12500, ChasisNo: 'VIN-A' },
        { JobCardId: 2, Odometer: 22500, ChasisNo: 'VIN-A' },
        { JobCardId: 3, Odometer: 17500, VehicleRegNo: 'ABC' },
      ],
      [
        { JobCardId: 1, DetailId: 11, Description: 'Oil change' },
        { JobCardId: 1, DetailId: 12, Description: 'Inspection' },
      ],
      [{ JobCardId: 2, SubletJobDetailID: 13, Description: 'Alignment' }],
      [{ JobCardId: 1, StockIssueDetailID: 14, ItemName: 'Oil filter', IssueQuantity: 1 }],
    ],
    f,
  );
  expect(report.count).toBe(3);
  expect(report.vehicleCount).toBe(2);
  expect(report.groups.map((g) => g.jobCards)).toEqual([2, 1]);
  expect(report.rows[0].Labour).toHaveLength(2);
  expect(report.rows[0].Parts[0].ItemName).toBe('Oil filter');
  expect(report.rows[1].Sublet[0].Description).toBe('Alignment');
  expect(report.rows[2].Labour).toEqual([]);
});
test('monthly query is scoped once, GR-only, finalized by default, inclusive km and escaped parameterized search', async () => {
  const rq = {
    input: jest.fn().mockReturnThis(),
    query: jest.fn().mockResolvedValue({ recordsets: [[], [], [], []] }),
  };
  const f = parseFilters({ month: '2026-12', search: 'A%_[~' });
  await loadRows({ request: () => rq }, f);
  const sql = rq.query.mock.calls[0][0];
  expect(sql).toContain("t.CardCode='GR'");
  expect(sql).toContain('j.JobCardDate>=@from');
  expect(sql).toContain('j.JobCardDate<@until');
  expect(sql).toContain('j.IsFinalized=1');
  expect(sql).toContain('BETWEEN @min0 AND @max0');
  expect(sql).toContain('BETWEEN @min1 AND @max1');
  expect(sql).not.toContain('A%_[~');
  expect(rq.input.mock.calls.find((c) => c[0] === 'search')[2]).toBe('%A~%~_~[~~%');
  expect(rq.query).toHaveBeenCalledTimes(1);
  expect(sql.match(/JOIN #GRMonthlyOdometer/g)).toHaveLength(3);
});
test('one-band selection and all status are explicit; malformed filters never query the DB', async () => {
  const rq = {
    input: jest.fn().mockReturnThis(),
    query: jest.fn().mockResolvedValue({ recordsets: [[], [], [], []] }),
  };
  await loadRows(
    { request: () => rq },
    parseFilters({ month: '2026-12', band: '22500-27500', finalized: 'all' }),
  );
  const sql = rq.query.mock.calls[0][0];
  expect(sql).not.toContain('j.IsFinalized=1');
  expect(sql).not.toContain('@min1');
  expect(rq.input.mock.calls.find((c) => c[0] === 'min0')[2]).toBe(22500);
  const r = res();
  getPool.mockClear();
  await controller.report({ query: { month: '2026-13' } }, r);
  expect(r.code).toBe(400);
  expect(getPool).not.toHaveBeenCalled();
});
test('new report permission is independent and enforced by the backend route', () => {
  const router = require('../routes/serviceReportsRoutes');
  const route = router.stack.find((l) => l.route?.path === '/gr-odometer').route;
  const guard = route.stack[0].handle;
  for (const user of [{ groupId: 1 }, { groupId: 2, permissions: ['report:gr_odometer'] }]) {
    const next = jest.fn();
    guard({ user }, res(), next);
    expect(next).toHaveBeenCalledTimes(1);
  }
  for (const permissions of [
    [],
    ['reports'],
    ['report:job_card_register'],
    ['workshop_jobs:view'],
  ]) {
    const r = res();
    guard({ user: { groupId: 2, permissions } }, r, jest.fn());
    expect(r.code).toBe(403);
  }
  const registry = require('../config/permissions').SECTIONS;
  expect(registry.some((s) => s.items.some((i) => i.key === 'report:gr_odometer'))).toBe(true);
});
