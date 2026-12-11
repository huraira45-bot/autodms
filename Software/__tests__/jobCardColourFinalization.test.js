jest.mock('../config/db', () => {
  const query = jest.fn(),
    tx = { begin: jest.fn(), commit: jest.fn(), rollback: jest.fn() };
  const request = () => ({ input: jest.fn().mockReturnThis(), query });
  return {
    getPool: jest.fn(async () => ({ request })),
    query,
    tx,
    sql: {
      Int: 'int',
      Bit: 'bit',
      NVarChar: () => 'nvarchar',
      Request: jest.fn(request),
      Transaction: jest.fn(() => tx),
    },
  };
});
jest.mock('../services/jobCardPostingService', () => ({
  postJobCardVoucher: jest.fn(async () => 77),
  applyWalkInAdvanceForJC: jest.fn(async () => {}),
}));
jest.mock('../services/paintIssueConsumptionService', () => ({
  postPaintConsumptionForJC: jest.fn(async () => {}),
  unlockPaintIssuesForJC: jest.fn(),
}));
jest.mock('../services/crdFollowUpService', () => ({
  createFollowUpForJobCard: jest.fn(async () => {}),
}));
jest.mock('../services/croSurveyService', () => ({ triggerPostJobCard: jest.fn(async () => {}) }));
jest.mock('../services/croReminderService', () => ({
  generateForJobCard: jest.fn(async () => {}),
}));
const db = require('../config/db'),
  controller = require('../controllers/finalizeController'),
  colour = require('../controllers/jobCardColourController');
const posting = require('../services/jobCardPostingService');
const result = (rows) => ({ recordset: rows, rowsAffected: [rows.length] });
const response = () => ({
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
const user = { userId: 1, userName: 'Test finalizer', groupId: 2, modules: ['finalize'] };
const request = () => ({
  params: { entity: 'JOBCARD', id: '10' },
  body: { skipDmsWarning: true },
  query: {},
  user,
});
const valid = {
  EndUserID: 1,
  DMSJobCardNo: 'DMS-1',
  CNIC: '123',
  DOB: '1990-01-01',
  VehicleColor: 'White',
};
beforeEach(() => {
  jest.clearAllMocks();
  db.query.mockReset();
});
test.each([null, '', '   ', '\t\n', '\u00a0'])(
  'missing colour %p blocks finalization even with skipDmsWarning, without posting or transaction',
  async (value) => {
    db.query
      .mockResolvedValueOnce(result([{ IsFinalized: false }]))
      .mockResolvedValueOnce(result([{ ...valid, VehicleColor: value }]));
    const res = response();
    await controller.finalize(request(), res);
    expect(res.code).toBe(422);
    expect(res.data.code).toBe('vehicle_colour_required');
    expect(db.sql.Transaction).not.toHaveBeenCalled();
    expect(posting.postJobCardVoucher).not.toHaveBeenCalled();
  },
);
test('valid colour retains the original finalization/posting workflow', async () => {
  db.query
    .mockResolvedValueOnce(result([{ IsFinalized: false }]))
    .mockResolvedValueOnce(result([valid]))
    .mockResolvedValueOnce(result([{ VehicleColor: 'White', IsFinalized: false }]))
    .mockResolvedValueOnce(result([{ id: 10 }]));
  const res = response();
  await controller.finalize(request(), res);
  expect(res.code).toBe(200);
  expect(db.tx.commit).toHaveBeenCalledTimes(1);
  expect(posting.postJobCardVoucher).toHaveBeenCalledTimes(1);
  expect(db.query.mock.calls[2][0]).toMatch(/UPDLOCK,HOLDLOCK/);
});
test('a concurrent colour removal is rechecked inside the posting transaction and rolls back', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    db.query
      .mockResolvedValueOnce(result([{ IsFinalized: false }]))
      .mockResolvedValueOnce(result([valid]))
      .mockResolvedValueOnce(result([{ VehicleColor: ' ', IsFinalized: false }]));
    const res = response();
    await controller.finalize(request(), res);
    expect(res.code).toBe(422);
    expect(res.data.code).toBe('vehicle_colour_required');
    expect(db.tx.rollback).toHaveBeenCalledTimes(1);
    expect(db.tx.commit).not.toHaveBeenCalled();
    expect(posting.postJobCardVoucher).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
test.each([undefined, null, '', '  ', 3, {}, 'x'.repeat(101)])(
  'popup colour %p cannot be saved',
  async (value) => {
    const res = response();
    await colour.save({ params: { id: '10' }, body: { VehicleColor: value }, user }, res);
    expect(res.code).toBe(422);
    expect(db.query).not.toHaveBeenCalled();
  },
);
test('popup saves only trimmed colour using trigger-compatible output, without finalizing/posting', async () => {
  db.query.mockResolvedValueOnce(result([{ JobCardId: 10, VehicleColor: 'Galaxy Black' }]));
  const res = response();
  await colour.save(
    { params: { id: '10' }, body: { VehicleColor: '  Galaxy Black  ' }, user },
    res,
  );
  expect(res.code).toBe(200);
  expect(res.data.VehicleColor).toBe('Galaxy Black');
  const sql = db.query.mock.calls[0][0];
  expect(sql).toMatch(/SET VehicleColor=@colour/);
  expect(sql).toMatch(/INTO @saved/);
  expect(sql).toMatch(/ISNULL\(IsFinalized,0\)=0/);
  expect(sql).not.toMatch(/SET IsFinalized/);
  expect(posting.postJobCardVoucher).not.toHaveBeenCalled();
});
test.each([
  [true, 423],
  [false, 404],
])('saved-colour endpoint protects finalized/missing records', async (found, status) => {
  db.query
    .mockResolvedValueOnce(result([]))
    .mockResolvedValueOnce(result(found ? [{ IsFinalized: true }] : []));
  const res = response();
  await colour.save({ params: { id: '10' }, body: { VehicleColor: 'Blue' }, user }, res);
  expect(res.code).toBe(status);
});
test('popup save requires finalization authority', async () => {
  const res = response();
  await colour.save(
    {
      params: { id: '10' },
      body: { VehicleColor: 'Blue' },
      user: { groupId: 2, modules: ['workshop_jobs'] },
    },
    res,
  );
  expect(res.code).toBe(403);
  expect(db.query).not.toHaveBeenCalled();
});
