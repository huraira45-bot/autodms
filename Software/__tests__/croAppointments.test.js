jest.mock('../config/db', () => {
  const sql = {
    Int: 'int',
    Date: 'date',
    Char: () => '',
    VarChar: () => '',
    NVarChar: () => '',
    ISOLATION_LEVEL: { SERIALIZABLE: 'serializable' },
  };
  sql.Request = jest.fn();
  sql.Transaction = jest.fn();
  return { sql, getPool: jest.fn() };
});
const { sql, getPool } = require('../config/db');
const svc = require('../services/croAppointmentService');
const ctrl = require('../controllers/croAppointmentController');
const { expandAllPermissionKeys } = require('../config/permissions');
const res = () => ({
  statusCode: 200,
  status(n) {
    this.statusCode = n;
    return this;
  },
  json(value) {
    this.body = value;
    return this;
  },
});
const valid = {
  CustomerName: 'A Person',
  VehicleRegNo: 'ABC-123',
  VehicleModel: 'Alsvin',
  PhoneNo: '03001234567',
  JobTypeID: 2,
  AppointmentDate: '2026-12-10',
  ArrivalTime: '10:30',
  Purpose: 'Winter service',
};
function requests(results) {
  const calls = [];
  const make = () => {
    const parameters = {};
    return {
      input(k, t, v) {
        parameters[k] = v;
        return this;
      },
      query: jest.fn(async (text) => {
        calls.push({ text, parameters });
        const value = results.shift();
        if (value instanceof Error) throw value;
        return { recordset: value || [] };
      }),
    };
  };
  sql.Request.mockImplementation(make);
  const pool = { request: make };
  getPool.mockResolvedValue(pool);
  return { pool, calls };
}
beforeEach(() => jest.clearAllMocks());
test('appointments permission is configurable in Admin Rights', () =>
  expect(expandAllPermissionKeys()).toContain('cro_appointments'));
test('valid payload preserves wall-clock appointment date and minute', () =>
  expect(svc.validateAppointment(valid)).toMatchObject(valid));
test.each([
  { AppointmentDate: '2026-02-30' },
  { ArrivalTime: '24:01' },
  { ArrivalTime: '09:60' },
  { JobTypeID: '1; DROP TABLE x' },
  { CampaignID: -1 },
  { CustomerName: '' },
  { VehicleRegNo: ' -- ' },
  { VehicleModel: '' },
  { Purpose: '' },
  { Purpose: 'x'.repeat(1001) },
])('rejects invalid appointment before writing SQL: %p', (change) =>
  expect(() => svc.validateAppointment({ ...valid, ...change })).toThrow(),
);
test('registration comparison tolerates casing, spaces and hyphens', () =>
  expect(svc.registrationKey(' Abc - 123 ')).toBe('ABC123'));
test('lookup requires all visit identifiers and does not match customer alone', async () => {
  const { pool, calls } = requests([]);
  expect(await svc.findMatch(pool, { EndUserID: 12 })).toBeNull();
  expect(calls).toHaveLength(0);
});
test('lookup uses vehicle/date even without a workshop customer and excludes cancelled/used visits', async () => {
  const { pool, calls } = requests([[{ AppointmentID: 10 }]]);
  expect(
    await svc.findMatch(pool, {
      VehicleRegNo: 'abc-123',
      ReceiptDate: '2026-12-10T10:30',
    }),
  ).toMatchObject({ AppointmentID: 10 });
  expect(calls[0].parameters).toEqual({
    reg: 'ABC123',
    day: '2026-12-10',
  });
  expect(calls[0].text).toContain("a.Status='Scheduled'");
});
test('link atomically claims only a scheduled matching registration/date appointment', async () => {
  const { calls } = requests([
    [
      {
        EndUserID: 12,
        VehicleRegNo: 'ABC-123',
        JobTypeId: 2,
        ReceiptDate: new Date('2026-12-10T09:00Z'),
      },
    ],
    [],
    [{ AppointmentID: 6 }],
  ]);
  expect(await svc.linkJob({}, 99)).toEqual({ AppointmentID: 6 });
  expect(calls[2].text).toContain('WITH(UPDLOCK,HOLDLOCK)');
  expect(calls[2].text).toContain("Status='Arrived'");
  expect(calls[2].parameters).toMatchObject({
    jc: 99,
    reg: 'ABC123',
    day: '2026-12-10',
  });
});
test('saving an already linked job is idempotent', async () => {
  const appointment = {
    AppointmentID: 6,
    CustomerProfileID: 12,
    VehicleRegNo: 'ABC123',
    JobTypeID: 2,
    AppointmentDate: '2026-12-10',
  };
  const { calls } = requests([
    [{ EndUserID: 12, VehicleRegNo: 'abc-123', JobTypeId: 2, ReceiptDate: '2026-12-10' }],
    [appointment],
  ]);
  expect(await svc.linkJob({}, 99)).toEqual(appointment);
  expect(calls).toHaveLength(2);
});
test.each([{ VehicleRegNo: 'OTHER' }, { ReceiptDate: '2026-12-11' }])(
  'linked visit cannot be silently reassigned: %p',
  async (change) => {
    requests([
      [
        {
          EndUserID: 12,
          VehicleRegNo: 'ABC123',
          JobTypeId: 2,
          ReceiptDate: '2026-12-10',
          ...change,
        },
      ],
      [
        {
          CustomerProfileID: 12,
          VehicleRegNo: 'ABC-123',
          JobTypeID: 2,
          AppointmentDate: '2026-12-10',
        },
      ],
    ]);
    await expect(svc.linkJob({}, 99)).rejects.toMatchObject({ statusCode: 409 });
  },
);
test('revenue includes finalized linked visits once and excludes draft business', () => {
  const result = svc.summarize([
    { Status: 'Arrived', IsFinalized: true, NetLabour: 100.1, Parts: 250.2, Sublet: 30 },
    { Status: 'Arrived', IsFinalized: false, NetLabour: 9000 },
    { Status: 'Scheduled' },
    { Status: 'Cancelled' },
  ]);
  expect(result.totals).toMatchObject({
    appointments: 4,
    arrived: 2,
    scheduled: 1,
    cancelled: 1,
    finalizedJobs: 1,
    revenue: 380.3,
  });
  expect(result.rows[1].Revenue).toBe(0);
});
test('report rejects reversed dates without a database connection', async () => {
  const response = res();
  await ctrl.list({ query: { from: '2026-12-10', to: '2026-12-01' } }, response);
  expect(response.statusCode).toBe(400);
  expect(getPool).not.toHaveBeenCalled();
});
test('report filters parameterize user text and aggregate each source independently', async () => {
  const { calls } = requests([[]]);
  const response = res();
  await ctrl.revenue(
    { query: { from: '2026-12-01', to: '2026-12-31', search: "x%'", department: '2' } },
    response,
  );
  expect(response.statusCode).toBe(200);
  expect(calls[0].text).not.toContain("x%'");
  expect(calls[0].parameters.department).toBe(2);
  expect(calls[0].parameters.q).toBe("%x[%]'%");
  expect(calls[0].text.match(/OUTER APPLY/g)).toHaveLength(3);
});
test('arrived appointments cannot be cancelled through the status API', async () => {
  const { calls } = requests([[]]);
  const response = res();
  await ctrl.changeStatus(
    { params: { id: 1 }, body: { Status: 'Cancelled', Reason: 'Test' }, user: { userName: 'CRO' } },
    response,
  );
  expect(response.statusCode).toBe(409);
  expect(calls[0].text).toContain('JobCardID IS NULL');
});
test('creating a campaign appointment outside the campaign validity rolls back all writes', async () => {
  const tx = { begin: jest.fn(), rollback: jest.fn().mockResolvedValue(), commit: jest.fn() };
  sql.Transaction.mockImplementation(() => tx);
  requests([[{ JobCardTypeId: 2 }], []]);
  const response = res();
  await ctrl.create(
    { body: { ...valid, CampaignID: 5 }, user: { userId: 1, userName: 'Admin' } },
    response,
  );
  expect(response.statusCode).toBe(400);
  expect(tx.rollback).toHaveBeenCalled();
  expect(tx.commit).not.toHaveBeenCalled();
});
test('customer lookup accepts a registration without its printed hyphen and searches previous vehicles', async () => {
  const { calls } = requests([
    [{ ProfileID: 12, VehicleRegNo: 'ABC-123', CustomerName: 'Person' }],
  ]);
  const response = res();
  await ctrl.search({ query: { search: 'abc123' } }, response);
  expect(response.body[0].ProfileID).toBe(12);
  expect(calls[0].parameters.registration).toBe('%ABC123%');
  expect(calls[0].text).toContain(
    'UNION ALL SELECT EndUserID,VehicleRegNo,VersionCode FROM Addata_JobCardInfo',
  );
});
test('blank customer search does not query or disclose the full customer directory', async () => {
  const response = res();
  await ctrl.search({ query: { search: '' } }, response);
  expect(response.body).toEqual([]);
  expect(getPool).not.toHaveBeenCalled();
});
test('selecting an existing customer uses their stored name and phone without editing them', async () => {
  const tx = { begin: jest.fn(), rollback: jest.fn().mockResolvedValue(), commit: jest.fn() };
  sql.Transaction.mockImplementation(() => tx);
  const { calls } = requests([
    [{ JobCardTypeId: 2 }],
    [{ endUserName: 'Stored name', PhoneNo: '03001111111' }],
    [{ AppointmentID: 6 }],
  ]);
  const response = res();
  await ctrl.create(
    { body: { ...valid, CustomerProfileID: 12 }, user: { userId: 1, userName: 'CRO' } },
    response,
  );
  expect(response.statusCode).toBe(201);
  expect(calls.at(-1).parameters).toMatchObject({
    CustomerName: 'Stored name',
    PhoneNo: '03001111111',
  });
  expect(calls.some((c) => /UPDATE\s+addata_CustomerInfo/i.test(c.text))).toBe(false);
  expect(tx.commit).toHaveBeenCalled();
});
test('a duplicate scheduled appointment returns a conflict and rolls back new records', async () => {
  const tx = { begin: jest.fn(), rollback: jest.fn().mockResolvedValue(), commit: jest.fn() };
  sql.Transaction.mockImplementation(() => tx);
  const duplicate = Object.assign(new Error('Unique key'), { number: 2601 });
  requests([[{ JobCardTypeId: 2 }], [{ endUserName: 'Stored', PhoneNo: null }], duplicate]);
  const response = res();
  await ctrl.create(
    { body: { ...valid, CustomerProfileID: 12 }, user: { userId: 1, userName: 'CRO' } },
    response,
  );
  expect(response.statusCode).toBe(409);
  expect(tx.rollback).toHaveBeenCalled();
  expect(tx.commit).not.toHaveBeenCalled();
});
test('new-customer appointments save plain details without inserting workshop customers or vehicles', async () => {
  const tx = { begin: jest.fn(), rollback: jest.fn().mockResolvedValue(), commit: jest.fn() };
  sql.Transaction.mockImplementation(() => tx);
  const { calls } = requests([[{ JobCardTypeId: 2 }], [{ AppointmentID: 21 }]]);
  const response = res();
  await ctrl.create({ body: valid, user: { userId: 1, userName: 'CRO' } }, response);
  expect(response.statusCode).toBe(201);
  expect(calls).toHaveLength(2);
  expect(calls[1].parameters.customer).toBeNull();
  expect(
    calls.some((c) =>
      /(INSERT|UPDATE|DELETE).*?(addata_CustomerInfo|WorkshopVehicles)/is.test(c.text),
    ),
  ).toBe(false);
});
test('linked appointment accepts a different workshop customer and department when vehicle and visit date match', async () => {
  const appointment = {
    AppointmentID: 21,
    CustomerProfileID: null,
    VehicleRegNo: 'ABC123',
    JobTypeID: 2,
    AppointmentDate: '2026-12-10',
  };
  requests([
    [{ EndUserID: 999, VehicleRegNo: 'abc-123', JobTypeId: 7, ReceiptDate: '2026-12-10' }],
    [appointment],
  ]);
  expect(await svc.linkJob({}, 99)).toEqual(appointment);
});
