jest.mock('../config/db', () => {
  const sql = {
    Int: 'int',
    Date: 'date',
    Char: () => '',
    VarChar: () => '',
    NVarChar: () => '',
    ISOLATION_LEVEL: { SERIALIZABLE: 'serializable' },
    Request: jest.fn(),
    Transaction: jest.fn(),
  };
  return { sql, getPool: jest.fn() };
});
const { sql, getPool } = require('../config/db');
const svc = require('../services/croAppointmentRescheduleService');
const controller = require('../controllers/croAppointmentController');
const { expandAllPermissionKeys } = require('../config/permissions');
const router = require('../routes/croRoutes');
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
const old = {
  AppointmentID: 10,
  Status: 'NoShow',
  JobCardID: null,
  AppointmentDate: '2026-12-01',
  ArrivalTime: '09:00',
  NextAppointmentID: null,
};
const next = { AppointmentDate: '2026-12-03', ArrivalTime: '14:30' };
function fixture(results) {
  const calls = [],
    tx = { begin: jest.fn(), commit: jest.fn(), rollback: jest.fn().mockResolvedValue() };
  sql.Transaction.mockImplementation(() => tx);
  const request = () => {
    const params = {};
    return {
      input(k, t, v) {
        params[k] = v;
        return this;
      },
      async query(text) {
        calls.push({ text, params });
        const r = results.shift();
        if (r instanceof Error) throw r;
        return { recordset: r || [] };
      },
    };
  };
  sql.Request.mockImplementation(request);
  const pool = { request };
  getPool.mockResolvedValue(pool);
  return { tx, calls, pool };
}
beforeEach(() => jest.clearAllMocks());
test('two independent report permissions are available in Admin Rights', () =>
  expect(expandAllPermissionKeys()).toEqual(
    expect.arrayContaining(['report:cro_appointment_arrivals', 'report:cro_appointment_revenue']),
  ));
test.each([
  { AppointmentDate: '2026-02-30' },
  { AppointmentDate: '' },
  { AppointmentDate: '2026-12-03T12:00' },
  { ArrivalTime: '24:00' },
  { ArrivalTime: '' },
  { CampaignID: -2 },
])('invalid follow-up fields are rejected: %p', (change) =>
  expect(() => svc.validateSchedule({ ...next, ...change })).toThrow(),
);
test('rescheduling creates a linked next visit and does not update or erase the original no-show', async () => {
  const { tx, calls, pool } = fixture([[old], [{ AppointmentID: 11 }]]);
  const result = await svc.reschedule(pool, 10, next, { userId: 1, userName: 'CRO' });
  expect(result).toMatchObject({
    AppointmentID: 11,
    PreviousAppointmentID: 10,
    ArrivalTime: '14:30',
  });
  expect(calls[1].text).toContain('INSERT dms_CRO_Appointments');
  expect(calls[1].params).toMatchObject({
    id: 10,
    day: '2026-12-03',
    time: '14:30',
    campaign: null,
  });
  expect(calls.some((c) => /UPDATE|DELETE|FinanceVoucher/i.test(c.text))).toBe(false);
  expect(tx.commit).toHaveBeenCalled();
});
test.each([
  { Status: 'Arrived', JobCardID: 4 },
  { Status: 'Scheduled' },
  { Status: 'Cancelled' },
  { NextAppointmentID: 11 },
])('only an unlinked no-show without a next visit may reschedule: %p', async (change) => {
  const { tx, pool, calls } = fixture([[{ ...old, ...change }]]);
  await expect(svc.reschedule(pool, 10, next, {})).rejects.toMatchObject({ statusCode: 409 });
  expect(tx.rollback).toHaveBeenCalled();
  expect(calls).toHaveLength(1);
});
test('the next appointment must follow the missed appointment in date and time', async () => {
  const { pool } = fixture([[old]]);
  await expect(
    svc.reschedule(pool, 10, { AppointmentDate: '2026-12-01', ArrivalTime: '09:00' }, {}),
  ).rejects.toMatchObject({ statusCode: 400 });
});
test('a campaign must be active on the new date', async () => {
  const { pool, tx, calls } = fixture([[old], []]);
  await expect(svc.reschedule(pool, 10, { ...next, CampaignID: 6 }, {})).rejects.toMatchObject({
    statusCode: 400,
  });
  expect(calls[1].params.day).toBe('2026-12-03');
  expect(tx.commit).not.toHaveBeenCalled();
});
test('a duplicate next-visit insert rolls back, preserving the original no-show', async () => {
  const duplicate = Object.assign(new Error('duplicate'), { number: 2601 });
  const { pool, tx } = fixture([[old], duplicate]);
  await expect(svc.reschedule(pool, 10, next, {})).rejects.toMatchObject({ number: 2601 });
  expect(tx.rollback).toHaveBeenCalled();
  expect(tx.commit).not.toHaveBeenCalled();
});
for (const [permission, path, other] of [
  [
    'report:cro_appointment_arrivals',
    '/reports/appointment-arrivals',
    '/reports/appointment-revenue',
  ],
  [
    'report:cro_appointment_revenue',
    '/reports/appointment-revenue',
    '/reports/appointment-arrivals',
  ],
]) {
  test(`${permission} permits only its own report endpoint`, () => {
    const gate = (route) => router.stack.find((s) => s.route?.path === route).route.stack[0].handle;
    const user = { groupId: 2, permissions: [permission], modules: [] };
    const next = jest.fn(),
      allowed = response();
    gate(path)({ user }, allowed, next);
    expect(next).toHaveBeenCalled();
    const denied = response();
    gate(other)({ user }, denied, jest.fn());
    expect(denied.code).toBe(403);
  });
}
test.each(['cro_workspace', 'cro_admin', 'cro_appointments', 'cro_reports'])(
  'CRO workflow permission %s does not grant report access',
  (permission) => {
    for (const path of ['/reports/appointment-arrivals', '/reports/appointment-revenue']) {
      const gate = router.stack.find((s) => s.route?.path === path).route.stack[0].handle;
      const res = response();
      gate({ user: { groupId: 2, permissions: [permission] } }, res, jest.fn());
      expect(res.code).toBe(403);
    }
  },
);
test('arrivals ignore a client revenue flag and contain no financial values or financial-source joins', async () => {
  const { calls } = fixture([
    [
      {
        AppointmentID: 1,
        Status: 'Arrived',
        IsFinalized: true,
        NetLabour: 500,
        Parts: 200,
        Sublet: 50,
      },
    ],
  ]);
  const res = response();
  await controller.arrivals(
    { query: { from: '2026-12-01', to: '2026-12-31', revenue: 'true' } },
    res,
  );
  expect(res.code).toBe(200);
  for (const field of ['Revenue', 'NetBusiness', 'NetLabour', 'Parts', 'Sublet'])
    expect(res.body.rows[0]).not.toHaveProperty(field);
  expect(res.body.totals).not.toHaveProperty('revenue');
  expect(calls[0].text).not.toContain('Addata_JobCardInfoDetail');
  expect(calls[0].text).not.toContain('data_StockIssuetoJobCardDetail');
});
test('revenue report retains finalized revenue calculations', async () => {
  fixture([
    [
      {
        AppointmentID: 1,
        Status: 'Arrived',
        IsFinalized: true,
        NetLabour: 500,
        Parts: 200,
        Sublet: 50,
      },
    ],
  ]);
  const res = response();
  await controller.revenue({ query: { from: '2026-12-01', to: '2026-12-31' } }, res);
  expect(res.body.totals.revenue).toBe(750);
});
