jest.mock('../config/db', () => {
  const query = jest.fn(),
    input = jest.fn().mockReturnThis(),
    tx = {
      begin: jest.fn(async () => {}),
      commit: jest.fn(async () => {}),
      rollback: jest.fn(async () => {}),
    };
  return {
    getPool: jest.fn(async () => ({})),
    query,
    input,
    tx,
    sql: {
      Int: 'int',
      NVarChar: () => 'nvarchar',
      Request: jest.fn(() => ({ input, query })),
      Transaction: jest.fn(() => tx),
    },
  };
});
jest.mock('../services/customerVehicleColourService', () => ({
  customerVehicleMatchSql: jest.fn(() => '1=1'),
  fillOpenJobCardColours: jest.fn(async () => [{ JobCardId: 1 }, { JobCardId: 2 }]),
}));
const db = require('../config/db'),
  service = require('../services/customerVehicleColourService'),
  controller = require('../controllers/workshopController');
const req = () => ({
  params: { id: '5', vehicleId: '7' },
  body: {
    RegistrationNo: 'ABC-1',
    ChasisNo: 'VIN123',
    EngineNo: 'ENG1',
    VehicleColor: '  Galaxy Black  ',
  },
});
const response = () => ({
  code: 200,
  status(n) {
    this.code = n;
    return this;
  },
  json(d) {
    this.data = d;
    return this;
  },
});
beforeEach(() => {
  jest.clearAllMocks();
  db.query.mockReset();
  service.fillOpenJobCardColours.mockResolvedValue([{ JobCardId: 1 }, { JobCardId: 2 }]);
});
test.each([
  ['addCustomerVehicle', 201],
  ['updateCustomerVehicle', 200],
])('%s saves vehicle and missing job colours in one transaction', async (method, status) => {
  db.query.mockResolvedValue({ recordset: [{ VehicleID: 7, VehicleColor: 'Galaxy Black' }] });
  const res = response();
  await controller[method](req(), res);
  expect(res.code).toBe(status);
  expect(res.data.UpdatedOpenJobCards).toBe(2);
  expect(service.fillOpenJobCardColours).toHaveBeenCalledWith(db.tx, 7, 5);
  expect(db.input).toHaveBeenCalledWith('color', 'nvarchar', 'Galaxy Black');
  expect(db.tx.commit).toHaveBeenCalledTimes(1);
  expect(db.tx.rollback).not.toHaveBeenCalled();
  expect(db.query.mock.calls[0][0]).toMatch(/OUTPUT INSERTED.VehicleID INTO @/);
});
test('failed propagation rolls back the customer vehicle update and reports failure', async () => {
  db.query.mockResolvedValue({ recordset: [{ VehicleID: 7 }] });
  service.fillOpenJobCardColours.mockRejectedValueOnce(new Error('Simulated failure'));
  const res = response();
  await controller.updateCustomerVehicle(req(), res);
  expect(res.code).toBe(400);
  expect(db.tx.rollback).toHaveBeenCalledTimes(1);
  expect(db.tx.commit).not.toHaveBeenCalled();
});
test('another customer vehicle cannot be updated', async () => {
  db.query.mockResolvedValue({ recordset: [] });
  const res = response();
  await controller.updateCustomerVehicle(req(), res);
  expect(res.code).toBe(404);
  expect(service.fillOpenJobCardColours).not.toHaveBeenCalled();
  expect(db.tx.rollback).toHaveBeenCalledTimes(1);
});
test('synchronization is restricted to unique same-owner vehicle matches, blank colours and open cards', async () => {
  const original = jest.requireActual('../services/customerVehicleColourService');
  db.query.mockResolvedValue({ recordset: [{ JobCardId: 3 }] });
  await original.fillOpenJobCardColours(db.tx, 7, 5);
  const text = db.query.mock.calls[0][0];
  expect(text).toMatch(/ISNULL\(j.IsFinalized,0\)=0/);
  expect(text).toContain("NULLIF(LTRIM(RTRIM(j.VehicleColor)),'') IS NULL");
  expect(text).toContain('j.EndUserID=v.EndUserID');
  expect(text).toContain('NOT EXISTS');
  expect(text).toContain('other.VehicleID<>v.VehicleID');
  expect(text).toContain('j.ChasisNo');
  expect(text).toContain('j.EngineNo');
  expect(text).toContain('j.VehicleRegNo');
  expect(text).not.toMatch(/Finance|Voucher|SET IsFinalized/);
});
