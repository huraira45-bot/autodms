const path = require('path');
const fs = require('fs');
const { sql, getPool } = require('../config/db');
const S = require('../services/bookingServiceService');
const { activeEmployeeSql } = require('../services/salesExecutiveService');
const { UPLOAD_DIR } = require('../middleware/salesUpload');
function error(res, e) {
  console.error('Booking services:', e.message);
  return res
    .status(e.number === 208 ? 503 : e.status || 400)
    .json({
      error:
        e.number === 208
          ? 'Apply migration 186_booking_services.sql before using booking services.'
          : e.message,
    });
}
const run = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    error(res, e);
  }
};
const mutation = (fn) =>
  run(async (req, res) => {
    let tx,
      result,
      committed = false;
    try {
      const pool = await getPool();
      tx = new sql.Transaction(pool);
      await tx.begin();
      result = await fn(req, tx);
      await tx.commit();
      committed = true;
      if (result.duplicate && req.file) await fs.promises.unlink(req.file.path).catch(() => {});
      res.json(result);
    } catch (e) {
      if (tx) await tx.rollback().catch(() => {});
      throw e;
    } finally {
      if (!committed && req.file) await fs.promises.unlink(req.file.path).catch(() => {});
    }
  });
exports.options = run(async (req, res) => {
  const pool = await getPool();
  const r = await pool.request().query(`
 SELECT VendorID,VendorName,ServiceType,Contact,IsActive FROM dms_ServiceVendors ORDER BY VendorName;
 SELECT e.EmployeeID,e.EmployeeName FROM dms_SalesExecutives s JOIN gen_EmployeeInfo e ON e.EmployeeID=s.EmployeeID WHERE s.IsEnabled=1 AND ${activeEmployeeSql} ORDER BY e.EmployeeName;
 SELECT b.GLCAID,g.GLCode,g.GLTitle FROM dms_BankAccounts b JOIN GLChartOFAccount g ON g.GLCAID=b.GLCAID WHERE b.IsActive=1 ORDER BY g.GLCode;`);
  res.json({ vendors: r.recordsets[0], employees: r.recordsets[1], banks: r.recordsets[2] });
});
exports.reportOptions = run(async (_req, res) => {
  const pool = await getPool();
  const r = await pool
    .request()
    .query(
      `SELECT VendorID,VendorName FROM dms_ServiceVendors ORDER BY VendorName;SELECT DISTINCT e.EmployeeID,e.EmployeeName FROM dms_BookingServices s JOIN gen_EmployeeInfo e ON e.EmployeeID=s.SalespersonID ORDER BY e.EmployeeName;`,
    );
  res.json({ vendors: r.recordsets[0], employees: r.recordsets[1] });
});
exports.bookings = run(async (req, res) => {
  const pool = await getPool();
  const q = S.text(req.query.search, 'Search', 150, false) || '';
  const r = await pool
    .request()
    .input('q', sql.NVarChar(160), '%' + q + '%')
    .input('id', sql.Int, req.query.id ? S.id(req.query.id) : null).query(`
 SELECT TOP 60 b.BookingID,b.BookingNo,b.DMSBookingNumber,COALESCE(NULLIF(b.HistoricalCustomerName,''),p.PartyName) AS CustomerName
 FROM dms_SalesBookings b LEFT JOIN gen_PartiesInfo p ON p.PartyID=b.PartyID
 WHERE b.GatePassIssuedAt IS NOT NULL AND b.Status<>'Cancelled' AND
 ((@id IS NOT NULL AND b.BookingID=@id) OR (@id IS NULL AND (b.BookingNo LIKE @q OR b.DMSBookingNumber LIKE @q OR p.PartyName LIKE @q OR b.HistoricalCustomerName LIKE @q)))
 ORDER BY b.BookingID DESC`);
  res.json(r.recordset);
});
exports.vendors = run(async (_req, res) => {
  const pool = await getPool();
  res.json(
    (
      await pool
        .request()
        .query(
          'SELECT VendorID,VendorName,ServiceType,Contact,IsActive,CreatedByName,UpdatedByName FROM dms_ServiceVendors ORDER BY VendorName',
        )
    ).recordset,
  );
});
exports.saveVendor = mutation(async (req, tx) => {
  const b = req.body || {},
    name = S.text(b.VendorName, 'Vendor name', 200),
    contact = S.text(b.Contact, 'Contact', 200, false);
  if (!['All', ...S.TYPES].includes(b.ServiceType)) S.text('', 'Service type', 20);
  if (typeof b.IsActive !== 'boolean') throw new Error('Active must be true or false.');
  const r = await new sql.Request(tx)
    .input('id', sql.Int, req.params.id ? S.id(req.params.id) : null)
    .input('name', sql.NVarChar(200), name)
    .input('type', sql.VarChar(20), b.ServiceType)
    .input('contact', sql.NVarChar(200), contact)
    .input('active', sql.Bit, b.IsActive)
    .input('by', sql.NVarChar(100), req.user?.userName || null)
    .query(
      req.params.id
        ? `UPDATE dms_ServiceVendors SET VendorName=@name,ServiceType=@type,Contact=@contact,IsActive=@active,UpdatedAt=SYSUTCDATETIME(),UpdatedByName=@by WHERE VendorID=@id; SELECT @@ROWCOUNT AS Changed;`
        : `DECLARE @out TABLE(VendorID int);INSERT dms_ServiceVendors(VendorName,ServiceType,Contact,IsActive,CreatedByName) OUTPUT inserted.VendorID INTO @out VALUES(@name,@type,@contact,@active,@by);SELECT VendorID FROM @out;`,
    );
  if (req.params.id && !r.recordset[0].Changed)
    throw Object.assign(new Error('Vendor not found.'), { status: 404 });
  return { message: 'Vendor saved.' };
});
exports.removeVendor = mutation(async (req, tx) => {
  const id = S.id(req.params.id);
  const r = await new sql.Request(tx).input('id', sql.Int, id)
    .query(`IF EXISTS(SELECT 1 FROM dms_BookingServices WHERE VendorID=@id) THROW 51074,'Vendor has service history. Deactivate it instead.',1;
 DELETE dms_ServiceVendors WHERE VendorID=@id; SELECT @@ROWCOUNT AS Changed;`);
  if (!r.recordset[0].Changed) throw Object.assign(new Error('Vendor not found.'), { status: 404 });
  return { message: 'Vendor deleted.' };
});
exports.create = mutation((req, tx) => S.createSale(tx, req.body, req.file, req.user));
exports.bill = mutation((req, tx) => S.saveBill(tx, req.params.id, req.body, req.file, req.user));
exports.settle = mutation((req, tx) => S.settle(tx, req.params.id, req.body, req.user));
exports.list = run(async (req, res) => {
  const pool = await getPool(),
    r = pool.request(),
    where = [];
  for (const [key, column] of [
    ['bookingId', 's.BookingID'],
    ['vendorId', 's.VendorID'],
    ['employeeId', 's.SalespersonID'],
  ])
    if (req.query[key]) {
      r.input(key, sql.Int, S.id(req.query[key]));
      where.push(column + '=@' + key);
    }
  if (req.query.from) {
    r.input('from', sql.Date, S.date(req.query.from));
    where.push('s.SaleDate>=@from');
  }
  if (req.query.to) {
    r.input('to', sql.Date, S.date(req.query.to));
    where.push('s.SaleDate<=@to');
  }
  if (req.query.from && req.query.to && req.query.from > req.query.to)
    throw new Error('From date must not be after To date.');
  if (req.query.serviceType) {
    if (!S.TYPES.includes(req.query.serviceType)) throw new Error('Invalid service type.');
    r.input('type', sql.VarChar(20), req.query.serviceType);
    where.push('s.ServiceType=@type');
  }
  if (req.query.search) {
    r.input('q', sql.NVarChar(160), '%' + S.text(req.query.search, 'Search', 150) + '%');
    where.push(
      '(b.BookingNo LIKE @q OR b.DMSBookingNumber LIKE @q OR p.PartyName LIKE @q OR b.HistoricalCustomerName LIKE @q OR v.VendorName LIKE @q OR e.EmployeeName LIKE @q)',
    );
  }
  const result =
    await r.query(`SELECT s.ServiceID,s.BookingID,s.ServiceType,s.SalespersonID,s.SaleDate,s.AmountReceived,s.VendorID,s.BillNo,s.BillDate,s.BillAmount,s.EmployeeShare,s.CompanyShare,
 s.SettlementDate,s.ReceiptVoucherID,s.AllocationVoucherID,s.PaymentVoucherID,s.ProofName,s.BillProofName,s.ReceiptReference,s.Notes,s.CreatedByName,
 b.BookingNo,b.DMSBookingNumber,COALESCE(NULLIF(b.HistoricalCustomerName,''),p.PartyName) CustomerName,
 e.EmployeeName,v.VendorName,r.VoucherNo ReceiptVoucherNo,r.Status ReceiptStatus,a.VoucherNo AllocationVoucherNo,a.Status AllocationStatus,pv.VoucherNo PaymentVoucherNo,pv.Status PaymentStatus,
 CASE WHEN r.Status='Posted' THEN s.AmountReceived ELSE 0 END PostedReceipt,
 CASE WHEN pv.Status='Posted' AND a.Status='Posted' AND r.Status='Posted' THEN s.EmployeeShare ELSE 0 END EarnedIncentive,
 CASE WHEN pv.Status='Posted' AND a.Status='Posted' AND r.Status='Posted' THEN s.CompanyShare ELSE 0 END EarnedCompanyShare,
 CASE WHEN pv.Status='Posted' THEN 0 ELSE ISNULL(s.BillAmount,0) END VendorOutstanding
 FROM dms_BookingServices s JOIN dms_SalesBookings b ON b.BookingID=s.BookingID
 LEFT JOIN gen_PartiesInfo p ON p.PartyID=b.PartyID JOIN gen_EmployeeInfo e ON e.EmployeeID=s.SalespersonID
 LEFT JOIN dms_ServiceVendors v ON v.VendorID=s.VendorID LEFT JOIN data_FinanceVoucherInfo r ON r.VoucherID=s.ReceiptVoucherID
 LEFT JOIN data_FinanceVoucherInfo a ON a.VoucherID=s.AllocationVoucherID LEFT JOIN data_FinanceVoucherInfo pv ON pv.VoucherID=s.PaymentVoucherID
 ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.SaleDate DESC,s.ServiceID DESC`);
  const totals = result.recordset.reduce(
    (a, r) => {
      for (const k of Object.keys(a)) a[k] += Number(r[k] || 0);
      return a;
    },
    {
      AmountReceived: 0,
      PostedReceipt: 0,
      BillAmount: 0,
      EarnedIncentive: 0,
      EarnedCompanyShare: 0,
      VendorOutstanding: 0,
    },
  );
  const summaries = (key, label) => {
    const groups = new Map();
    for (const row of result.recordset) {
      const id = row[key] || 0;
      if (!groups.has(id))
        groups.set(id, {
          ID: id,
          Name: row[label] || 'Unassigned',
          Count: 0,
          AmountReceived: 0,
          PostedReceipt: 0,
          BillAmount: 0,
          VendorOutstanding: 0,
          EarnedIncentive: 0,
          EarnedCompanyShare: 0,
        });
      const g = groups.get(id);
      g.Count++;
      for (const k of Object.keys(totals)) g[k] += Number(row[k] || 0);
    }
    return [...groups.values()];
  };
  res.json({
    rows: result.recordset,
    totals,
    vendorSummary: summaries('VendorID', 'VendorName'),
    salespersonSummary: summaries('SalespersonID', 'EmployeeName'),
  });
});
exports.download = run(async (req, res) => {
  const pool = await getPool(),
    kind = req.params.kind;
  if (!['payment', 'bill'].includes(kind)) throw new Error('Invalid document type.');
  const r = (
    await pool
      .request()
      .input('id', sql.Int, S.id(req.params.id))
      .query(
        'SELECT ProofPath,ProofName,BillProofPath,BillProofName FROM dms_BookingServices WHERE ServiceID=@id',
      )
  ).recordset[0];
  const file = kind === 'bill' ? r?.BillProofPath : r?.ProofPath,
    name = kind === 'bill' ? r?.BillProofName : r?.ProofName;
  if (!file) throw Object.assign(new Error('Document not found.'), { status: 404 });
  const root = path.resolve(UPLOAD_DIR),
    target = path.resolve(root, path.basename(file));
  if (path.dirname(target) !== root) throw new Error('Invalid document path.');
  res.download(target, name);
});
