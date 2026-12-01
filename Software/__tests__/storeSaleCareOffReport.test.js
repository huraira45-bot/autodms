jest.mock('../config/db', () => ({
  getPool: jest.fn(),
  sql: { Int: 'int', DateTime2: 'datetime', NVarChar: () => 'text' },
}));
const { getPool } = require('../config/db');
const {
  careOffIdentity,
  parseFilters,
  summarizeSales,
} = require('../services/storeSaleCareOffReportService');
const controller = require('../controllers/storeSaleCareOffReportController');
const response = () => ({
  code: 200,
  status(n) {
    this.code = n;
    return this;
  },
  json(body) {
    this.body = body;
  },
});
const sale = (extra = {}) => ({
  SaleID: 1,
  InvoiceNo: 'SAL-1',
  SaleDate: new Date('2026-12-01T10:00:00Z'),
  CareOff: ' Ayaz ',
  CustomerName: 'Customer',
  PaymentMode: 'Cash',
  TotalBillAmount: 100,
  TotalDiscount: 10,
  TotalTaxAmount: 16.2,
  DeliveryExpense: 5,
  NetPayable: 111.2,
  ...extra,
});
beforeEach(() => jest.clearAllMocks());
test('names normalize case and whitespace while keeping missing Care Of separate', () => {
  expect(careOffIdentity('  AYAZ   Khan ')).toEqual({ key: 'n:ayaz khan', name: 'AYAZ Khan' });
  const out = summarizeSales([
    sale(),
    sale({ SaleID: 2, CareOff: 'AYAZ' }),
    sale({ SaleID: 3, CareOff: null }),
    sale({ SaleID: 4, CareOff: 'none:' }),
  ]);
  expect(out.byCareOf.find((x) => x.Key === 'n:ayaz')).toMatchObject({
    Invoices: 2,
    NetSales: 180,
    Tax: 32.4,
    Freight: 10,
    Business: 222.4,
    AverageInvoice: 111.2,
  });
  expect(out.byCareOf).toHaveLength(3);
  expect(out.totals).toMatchObject({ invoices: 4, careOfNames: 2, Business: 444.8 });
});
test('selecting one referrer limits invoices and all totals without losing other filter options', () => {
  const out = summarizeSales([sale(), sale({ SaleID: 2, CareOff: 'Zeeshan' })], 'n:ayaz');
  expect(out.rows.map((x) => x.SaleID)).toEqual([1]);
  expect(out.byCareOf).toHaveLength(1);
  expect(out.totals.Business).toBe(111.2);
  expect(out.careOfOptions).toHaveLength(2);
  expect(summarizeSales([sale({ CareOff: ' ' })], 'none:').rows).toHaveLength(1);
});
test('invoice totals use the saved payable including freight without duplicating GST or discount', () => {
  const out = summarizeSales([
    sale({
      TotalBillAmount: 0.3,
      TotalDiscount: 0.1,
      TotalTaxAmount: 0.04,
      DeliveryExpense: 0.1,
      NetPayable: 0.34,
    }),
    sale({ SaleID: 2, NetPayable: 0 }),
  ]);
  expect(out.totals.Business).toBe(0.34);
  expect(out.totals.invoices).toBe(2);
  expect(out.rows[0].NetSales).toBe(0.2);
});
test.each([
  { from: '2026-02-30' },
  { from: '2026-12-02', to: '2026-12-01' },
  { search: ['Ayaz'] },
  { careOf: 123 },
])('invalid filters %p fail before database access', async (query) => {
  const out = response();
  await controller.report({ query }, out);
  expect(out.code).toBe(400);
  expect(getPool).not.toHaveBeenCalled();
});
test('date defaults use Pakistan day and upper bound includes the whole selected final date', () => {
  const f = parseFilters({}, new Date('2026-11-30T20:00:00Z'));
  expect(f.from).toBe('2026-12-01');
  expect(f.to).toBe('2026-12-01');
  expect(f.until.toISOString()).toBe('2026-12-02T00:00:00.000Z');
});
test('report binds literal search and counts each eligible invoice once, without joining detail lines', async () => {
  const query = jest.fn(async () => ({ recordset: [sale()] })),
    values = {};
  getPool.mockResolvedValue({
    request: () => ({
      input(k, _t, v) {
        values[k] = v;
        return this;
      },
      query,
    }),
  });
  const out = response();
  await controller.report(
    { query: { from: '2026-11-01', to: '2026-11-30', search: "O'Brien%" } },
    out,
  );
  expect(out.code).toBe(200);
  expect(values.search).toBe("%O'Brien[%]%");
  expect(query.mock.calls[0][0]).not.toContain("O'Brien");
  expect(query.mock.calls[0][0]).toContain('s.IsFinalized=1');
  expect(query.mock.calls[0][0]).toContain("v.Status='Posted'");
  expect(query.mock.calls[0][0]).not.toContain('JOIN data_StoreSaleDetail');
  expect(out.body.totals.invoices).toBe(1);
});
test('invoice drilldown supplies the header and individual parts under the same eligibility rule', async () => {
  const query = jest.fn(async () => ({
    recordsets: [[sale()], [{ SaleDetailID: 9, PartCode: 'ABC', Quantity: 1, LineTotal: 106.2 }]],
  }));
  getPool.mockResolvedValue({
    request: () => ({
      input() {
        return this;
      },
      query,
    }),
  });
  const out = response();
  await controller.invoice({ params: { id: '1' } }, out);
  expect(out.code).toBe(200);
  expect(out.body.invoice.Business).toBe(111.2);
  expect(out.body.items[0].PartCode).toBe('ABC');
  expect(query.mock.calls[0][0]).toContain('s.IsFinalized=1');
});
test('unfinalized or reversed invoices cannot be opened from the report', async () => {
  getPool.mockResolvedValue({
    request: () => ({
      input() {
        return this;
      },
      query: async () => ({ recordsets: [[], [{ PartName: 'private' }]] }),
    }),
  });
  const out = response();
  await controller.invoice({ params: { id: '4' } }, out);
  expect(out.code).toBe(404);
  expect(out.body.items).toBeUndefined();
});
test.each(['-1', '1 OR 1=1', '0', '2147483648'])(
  'invalid invoice id %s is rejected before database access',
  async (id) => {
    const out = response();
    await controller.invoice({ params: { id } }, out);
    expect(out.code).toBe(400);
    expect(getPool).not.toHaveBeenCalled();
  },
);
test('the dedicated report permission does not allow an unrelated user', () => {
  const { requireAccess } = require('../middleware/permissions');
  const guard = requireAccess('report:store_sale_care_off'),
    next = jest.fn(),
    out = response();
  guard({ user: { groupId: 2, permissions: ['sales_store:view'] } }, out, next);
  expect(out.code).toBe(403);
  expect(next).not.toHaveBeenCalled();
  guard({ user: { groupId: 2, permissions: ['report:store_sale_care_off'] } }, response(), next);
  expect(next).toHaveBeenCalledTimes(1);
});
