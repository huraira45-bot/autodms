jest.mock('../config/db', () => {
  const query = jest.fn();
  const input = jest.fn().mockReturnThis();
  const request = () => ({ input, query });
  const tx = { begin: jest.fn(), commit: jest.fn(), rollback: jest.fn() };
  return {
    sql: {
      Int: 'int',
      Bit: 'bit',
      NVarChar: () => 'nvarchar',
      Decimal: () => 'decimal',
      MAX: -1,
      Request: jest.fn(request),
      Transaction: jest.fn(() => tx),
    },
    getPool: jest.fn(async () => ({ request })),
    query,
    tx,
  };
});
const db = require('../config/db');
const {
  parseChassisList,
  chassisEligible,
  saveChassisEligibility,
} = require('../services/campaignChassisEligibilityService');
const controller = require('../controllers/serviceCampaignController');
const vin = 'NKMASE2E7P1001087';
const result = (rows) => ({ recordset: rows });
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
const camp = {
  CampaignID: 6,
  CampaignType: 'Service',
  Status: 'Active',
  RestrictChassis: true,
  ValidFrom: new Date('2000-01-01'),
  ValidTo: new Date('2099-12-31'),
  LabourBenefitType: 'Free',
  PartsBenefitType: 'None',
};
beforeEach(() => {
  jest.clearAllMocks();
  db.query.mockReset();
});

test('normalizes, deduplicates and validates the allowlist without fuzzy matching', () => {
  expect(parseChassisList(` ${vin.toLowerCase()}\n${vin};NKMASE2E6N1000260`)).toEqual([
    vin,
    'NKMASE2E6N1000260',
  ]);
  expect(() => parseChassisList(['not a chassis'])).toThrow(/letters and numbers/);
  expect(() => parseChassisList({ chassis: vin })).toThrow(/list/);
  expect(chassisEligible(camp, ` ${vin.toLowerCase()} `, new Set([vin]))).toBe(true);
  for (const candidate of [null, '', 'NKMASE2E7P1001088', 'BDY-063'])
    expect(chassisEligible(camp, candidate, new Set([vin]))).toBe(false);
  expect(chassisEligible(camp, vin, new Set())).toBe(false);
  expect(chassisEligible({ RestrictChassis: false }, null)).toBe(true);
});
test('old edit clients preserve saved restrictions and restricted lists cannot be empty', async () => {
  await saveChassisEligibility(db.tx, 6, { CampaignName: 'Updated' });
  expect(db.query).not.toHaveBeenCalled();
  await expect(
    saveChassisEligibility(db.tx, 6, { RestrictChassis: true, EligibleChassis: [] }),
  ).rejects.toThrow(/at least one/);
  expect(db.query).not.toHaveBeenCalled();
});
test('cannot remove a chassis with an active application', async () => {
  db.query.mockResolvedValueOnce(result([{ ChasisNo: 'NKMASE2E6N1000260' }]));
  await expect(
    saveChassisEligibility(db.tx, 6, { RestrictChassis: true, EligibleChassis: [vin] }),
  ).rejects.toThrow(/active application/);
  expect(db.query).toHaveBeenCalledTimes(1);
});
test.each([vin, 'NOTELIGIBLE0000000', null])(
  'picker filters by saved chassis %s and discounts only eligible service lines',
  async (chassis) => {
    db.query
      .mockResolvedValueOnce(result([{ JobTypeId: 1, ChasisNo: chassis }]))
      .mockResolvedValueOnce(
        result([
          { JobInfoId: 4043, LineGross: 600 },
          { JobInfoId: 999, LineGross: 9000 },
        ]),
      )
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([camp, { ...camp, CampaignID: 7, RestrictChassis: false }]))
      .mockResolvedValueOnce(result([]))
      .mockResolvedValueOnce(result([{ CampaignID: 6, JobInfoId: 4043 }]))
      .mockResolvedValueOnce(result([{ CampaignID: 6, ChassisNo: vin }]));
    const res = response();
    await controller.listApplicable({ query: { jobCardId: '42' } }, res);
    expect(res.code).toBe(200);
    expect(res.data.map((c) => c.CampaignID)).toEqual(chassis === vin ? [6, 7] : [7]);
    if (chassis === vin) expect(res.data[0].EligibleLabourGross).toBe(600);
  },
);
test.each(['NOTELIGIBLE0000000', null])(
  'direct application rejects nonlisted or missing chassis %s',
  async (chassis) => {
    db.query
      .mockResolvedValueOnce(result([camp]))
      .mockResolvedValueOnce(result([{ IsFinalized: false, ChasisNo: chassis }]))
      .mockResolvedValueOnce(result([{ ChassisNo: vin }]));
    const res = response();
    await controller.applyCampaign(
      { params: { id: '6' }, body: { JobCardId: 42, BenefitAmount: 600 } },
      res,
    );
    expect(res.code).toBe(409);
    expect(res.data.error).toMatch(/not eligible/);
    expect(db.tx.commit).not.toHaveBeenCalled();
    expect(db.tx.rollback).toHaveBeenCalledTimes(1);
  },
);
test('eligible job card application uses trigger-compatible OUTPUT INTO and commits', async () => {
  db.query
    .mockResolvedValueOnce(result([camp]))
    .mockResolvedValueOnce(result([{ IsFinalized: false, ChasisNo: vin }]))
    .mockResolvedValueOnce(result([{ ChassisNo: vin }]))
    .mockResolvedValueOnce(result([]))
    .mockResolvedValueOnce(result([{ JobInfoId: 4043 }]))
    .mockResolvedValueOnce(
      result([
        { JobInfoId: 4043, LineGross: 600 },
        { JobInfoId: 999, LineGross: 9000 },
      ]),
    )
    .mockResolvedValueOnce(result([]))
    .mockResolvedValueOnce(result([]))
    .mockResolvedValueOnce(result([{ ApplicationID: 20 }]));
  const res = response();
  await controller.applyCampaign(
    { params: { id: '6' }, body: { JobCardId: 42, BenefitAmount: 600 } },
    res,
  );
  expect(res.code).toBe(201);
  expect(res.data.ApplicationID).toBe(20);
  expect(db.tx.commit).toHaveBeenCalledTimes(1);
  expect(db.query.mock.calls.at(-1)[0]).toMatch(/OUTPUT INSERTED.ApplicationID INTO @created/);
});
test('restricted campaign cannot be applied to a store sale or mixed document request', async () => {
  db.query.mockResolvedValueOnce(result([camp]));
  const res = response();
  await controller.applyCampaign(
    { params: { id: '6' }, body: { SaleID: 10, BenefitAmount: 600 } },
    res,
  );
  expect(res.code).toBe(400);
  expect(db.tx.commit).not.toHaveBeenCalled();
  const mixed = response();
  await controller.applyCampaign(
    { params: { id: '6' }, body: { JobCardId: 42, SaleID: 10, BenefitAmount: 600 } },
    mixed,
  );
  expect(mixed.code).toBe(400);
});

test('eligible chassis without eligible services cannot receive a benefit through the API', async () => {
  db.query
    .mockResolvedValueOnce(result([camp]))
    .mockResolvedValueOnce(result([{ IsFinalized: false, ChasisNo: vin }]))
    .mockResolvedValueOnce(result([{ ChassisNo: vin }]))
    .mockResolvedValueOnce(result([]))
    .mockResolvedValueOnce(result([{ JobInfoId: 4043 }]))
    .mockResolvedValueOnce(result([{ JobInfoId: 999, LineGross: 9000 }]))
    .mockResolvedValueOnce(result([]));
  const res = response();
  await controller.applyCampaign(
    { params: { id: '6' }, body: { JobCardId: 42, BenefitAmount: 1 } },
    res,
  );
  expect(res.code).toBe(400);
  expect(res.data.error).toMatch(/No eligible/);
  expect(db.tx.commit).not.toHaveBeenCalled();
});
