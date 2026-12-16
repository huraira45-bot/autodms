const { sql } = require('../config/db');
const { nextVoucherNo } = require('../utils/voucherNumbering');
const { activeEmployeeSql } = require('./salesExecutiveService');
const { loadServiceNarration } = require('./bookingServiceNarrationService');
const TYPES = ['Insurance', 'Tracker', 'Registration'];
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
function id(value, name = 'ID') {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) fail(`${name} is invalid.`);
  return n;
}
function text(value, name, max, required = true) {
  const s = String(value ?? '').trim();
  if ((required && !s) || s.length > max)
    fail(`${name} is required and must be at most ${max} characters.`);
  return s || null;
}
function money(value, name = 'Amount') {
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(String(value ?? '')))
    fail(`${name} must be a positive amount with at most two decimal places.`);
  const cents = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) fail(`${name} must be greater than zero.`);
  return cents;
}
function date(value, name = 'Date') {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    fail(`${name} is invalid.`);
  return value;
}
function split(received, bill) {
  const r = money(received, 'Customer receipt'),
    b = money(bill, 'Vendor bill');
  if (b > r)
    fail(
      'Vendor bill exceeds the customer receipt. A loss requires a separate approved accounting treatment.',
    );
  const employee = Math.floor((r - b) / 2);
  return { bill: b / 100, employee: employee / 100, company: (r - b - employee) / 100 };
}
async function bank(tx, value) {
  const key = id(value, 'Bank');
  const r = await new sql.Request(tx)
    .input('id', sql.Int, key)
    .query('SELECT GLCAID FROM dms_BankAccounts WHERE GLCAID=@id AND IsActive=1');
  if (!r.recordset.length) fail('Select an active bank account.');
  return key;
}
async function role(tx, name) {
  const r = await new sql.Request(tx)
    .input('key', sql.NVarChar(50), name)
    .query(
      `SELECT s.GLCAID FROM dms_SystemAccounts s JOIN GLChartOFAccount g ON g.GLCAID=s.GLCAID WHERE s.RoleKey=@key AND ISNULL(g.isParent,0)=0`,
    );
  if (!r.recordset.length) fail(`Configure ${name} in Accounting Setup before settling the bill.`);
  return r.recordset[0].GLCAID;
}
async function createVoucher(tx, service, kind, voucherDate, lines, user) {
  const code = { Receipt: 'BRV', Allocation: 'JV', Payment: 'BPV' }[kind];
  const src = 'BOOKING_SERVICE_' + kind.toUpperCase();
  const total = lines.reduce((n, l) => n + Math.round(l.dr * 100), 0);
  if (!total || total !== lines.reduce((n, l) => n + Math.round(l.cr * 100), 0))
    fail('Service voucher is not balanced.');
  const vt = (
    await new sql.Request(tx)
      .input('code', sql.NVarChar(10), code)
      .query('SELECT Voucherid FROM GLVoucherType WHERE Title=@code')
  ).recordset[0];
  if (!vt) fail(`${code} voucher type is missing.`);
  const number = await nextVoucherNo(tx, code);
  const narration = await loadServiceNarration(tx, service, kind);
  const r = await new sql.Request(tx)
    .input('date', sql.Date, voucherDate)
    .input('no', sql.NVarChar(50), number)
    .input('type', sql.Int, vt.Voucherid)
    .input('source', sql.NVarChar(50), src)
    .input('sid', sql.Int, service.ServiceID)
    .input('amount', sql.Decimal(18, 2), total / 100)
    .input('notes', sql.NVarChar(sql.MAX), narration)
    .input('uid', sql.Int, user?.userId || null)
    .input('name', sql.NVarChar(100), user?.userName || null)
    .query(`DECLARE @out TABLE(VoucherID int); INSERT data_FinanceVoucherInfo(VoucherDate,VoucherNo,VoucherTypeID,Remarks,TotalAmount,Status,Posted,SourceDocType,SourceDocID,CreatedBy,CreatedByName)
 OUTPUT inserted.VoucherID INTO @out VALUES(@date,@no,@type,@notes,@amount,'Draft',0,@source,@sid,@uid,@name); SELECT VoucherID FROM @out;`);
  const vid = r.recordset[0].VoucherID;
  for (const [index, l] of lines.entries()) {
    await new sql.Request(tx)
      .input('v', sql.Int, vid)
      .input('gl', sql.Int, l.gl)
      .input('dr', sql.Decimal(18, 2), l.dr)
      .input('cr', sql.Decimal(18, 2), l.cr)
      .input('p', sql.Int, l.party || null)
      .input('b', sql.Int, service.BookingID)
      .input('n', sql.NVarChar(sql.MAX), narration)
      .query(
        'INSERT data_FinanceVoucherDetail(VoucherID,GLCAID,Debit,Credit,PartyID,BookingID,Narration) VALUES(@v,@gl,@dr,@cr,@p,@b,@n)',
      );
    await new sql.Request(tx)
      .input('v', sql.Int, vid)
      .input('s', sql.Int, service.ServiceID)
      .input('kind', sql.VarChar(10), kind)
      .input('i', sql.Int, index + 1)
      .input('gl', sql.Int, l.gl)
      .input('dr', sql.Decimal(18, 2), l.dr)
      .input('cr', sql.Decimal(18, 2), l.cr)
      .input('p', sql.Int, l.party || null)
      .input('b', sql.Int, service.BookingID)
      .query(
        'INSERT dms_BookingServiceVoucherLines(VoucherID,ServiceID,Kind,LineOrdinal,GLCAID,Debit,Credit,PartyID,BookingID) VALUES(@v,@s,@kind,@i,@gl,@dr,@cr,@p,@b)',
      );
  }
  return vid;
}
async function booking(tx, value) {
  const r = (
    await new sql.Request(tx).input('id', sql.Int, id(value, 'Booking'))
      .query(`SELECT b.BookingID,b.BookingNo,b.Status,b.GatePassIssuedAt,b.PartyID,p.PartyGLID
 FROM dms_SalesBookings b WITH(UPDLOCK,HOLDLOCK) LEFT JOIN gen_PartiesInfo p ON p.PartyID=b.PartyID WHERE b.BookingID=@id`)
  ).recordset[0];
  return validateBooking(r);
}
function validateBooking(r) {
  if (!r) fail('Booking not found.', 404);
  if (r.Status === 'Cancelled') fail('Services cannot be sold against a cancelled booking.');
  if (!r.PartyGLID)
    fail('Link the booking customer to an accounting account before recording a service receipt.');
  return r;
}
async function requireVendor(tx, value, serviceType) {
  const vendorId = id(value, 'Vendor');
  const vendor = (
    await new sql.Request(tx)
      .input('id', sql.Int, vendorId)
      .query(
        'SELECT ServiceType FROM dms_ServiceVendors WITH(HOLDLOCK) WHERE VendorID=@id AND IsActive=1',
      )
  ).recordset[0];
  if (!vendor || (vendor.ServiceType !== 'All' && vendor.ServiceType !== serviceType))
    fail('Choose an active vendor for this service.');
  return vendorId;
}
async function requireActiveEmployee(tx, value) {
  const employeeId = id(value, 'Employee');
  const employee = (
    await new sql.Request(tx)
      .input('id', sql.Int, employeeId)
      .query(
        `SELECT e.EmployeeID,e.EmployeeName FROM gen_EmployeeInfo e WITH(HOLDLOCK) WHERE e.EmployeeID=@id AND ${activeEmployeeSql}`,
      )
  ).recordset[0];
  if (!employee) fail('Select an active employee who has not resigned.');
  return employee;
}
async function createSale(tx, body, proof, user) {
  if (!proof) fail('Upload customer payment proof.');
  if (!TYPES.includes(body.ServiceType)) fail('Choose Insurance, Tracker or Registration.');
  const selectedVendorId = id(body.VendorID, 'Vendor');
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      body.RequestID || '',
    )
  )
    fail('Refresh the form before saving.');
  const b = await booking(tx, body.BookingID);
  const existing = (
    await new sql.Request(tx)
      .input('r', sql.UniqueIdentifier, body.RequestID)
      .query(
        'SELECT ServiceID,BookingID FROM dms_BookingServices WITH(UPDLOCK,HOLDLOCK) WHERE RequestID=@r',
      )
  ).recordset[0];
  if (existing) {
    if (existing.BookingID !== b.BookingID) fail('This request belongs to another booking.');
    return { ServiceID: existing.ServiceID, duplicate: true };
  }
  const vendorId = await requireVendor(tx, selectedVendorId, body.ServiceType);
  const employee = await requireActiveEmployee(tx, body.SalespersonID);
  const bankId = await bank(tx, body.BankID),
    amount = money(body.AmountReceived) / 100,
    saleDate = date(body.SaleDate);
  if (bankId === b.PartyGLID) fail('Customer and receiving bank accounts must be different.');
  const r = await new sql.Request(tx)
    .input('r', sql.UniqueIdentifier, body.RequestID)
    .input('b', sql.Int, b.BookingID)
    .input('type', sql.VarChar(20), body.ServiceType)
    .input('vendor', sql.Int, vendorId)
    .input('e', sql.Int, employee.EmployeeID)
    .input('date', sql.Date, saleDate)
    .input('amount', sql.Decimal(18, 2), amount)
    .input('gl', sql.Int, b.PartyGLID)
    .input('bank', sql.Int, bankId)
    .input('ref', sql.NVarChar(150), text(body.Reference, 'Payment reference', 150))
    .input('path', sql.NVarChar(500), 'uploads/sales/' + proof.filename)
    .input('file', sql.NVarChar(255), proof.originalname)
    .input('notes', sql.NVarChar(1000), text(body.Notes, 'Notes', 1000, false))
    .input('name', sql.NVarChar(100), user?.userName || null)
    .query(`DECLARE @out TABLE(ServiceID int); INSERT dms_BookingServices(RequestID,BookingID,ServiceType,VendorID,SalespersonID,SaleDate,AmountReceived,CustomerGLCAID,ReceiptBankID,ReceiptReference,ProofPath,ProofName,Notes,CreatedByName)
 OUTPUT inserted.ServiceID INTO @out VALUES(@r,@b,@type,@vendor,@e,@date,@amount,@gl,@bank,@ref,@path,@file,@notes,@name); SELECT ServiceID FROM @out;`);
  const service = { ...b, ServiceID: r.recordset[0].ServiceID, ServiceType: body.ServiceType };
  const vid = await createVoucher(
    tx,
    service,
    'Receipt',
    saleDate,
    [
      { gl: bankId, dr: amount, cr: 0 },
      { gl: b.PartyGLID, dr: 0, cr: amount, party: b.PartyID },
    ],
    user,
  );
  await new sql.Request(tx)
    .input('id', sql.Int, service.ServiceID)
    .input('v', sql.Int, vid)
    .query('UPDATE dms_BookingServices SET ReceiptVoucherID=@v WHERE ServiceID=@id');
  return { ServiceID: service.ServiceID, ReceiptVoucherID: vid };
}
async function loadService(tx, value) {
  const r = (
    await new sql.Request(tx).input('id', sql.Int, id(value, 'Service'))
      .query(`SELECT s.*,b.BookingNo,(SELECT TOP 1 x.PartyID FROM dms_BookingServiceVoucherLines x WHERE x.VoucherID=s.ReceiptVoucherID AND x.PartyID IS NOT NULL) AS PartyID,r.Status AS ReceiptStatus FROM dms_BookingServices s WITH(UPDLOCK,HOLDLOCK)
 JOIN dms_SalesBookings b ON b.BookingID=s.BookingID LEFT JOIN data_FinanceVoucherInfo r WITH(UPDLOCK,HOLDLOCK) ON r.VoucherID=s.ReceiptVoucherID WHERE s.ServiceID=@id`)
  ).recordset[0];
  if (!r) fail('Service sale not found.', 404);
  return r;
}
async function saveBill(tx, value, body, proof, user) {
  const s = await loadService(tx, value);
  if (s.PaymentVoucherID || s.AllocationVoucherID)
    fail('Settlement vouchers already exist. The bill is locked.', 409);
  const vendorId = id(body.VendorID, 'Vendor'),
    billDate = date(body.BillDate, 'Bill date'),
    shares = split(s.AmountReceived, body.BillAmount);
  await requireVendor(tx, vendorId, s.ServiceType);
  await new sql.Request(tx)
    .input('id', sql.Int, s.ServiceID)
    .input('v', sql.Int, vendorId)
    .input('no', sql.NVarChar(100), text(body.BillNo, 'Bill number', 100))
    .input('date', sql.Date, billDate)
    .input('amount', sql.Decimal(18, 2), shares.bill)
    .input('e', sql.Decimal(18, 2), shares.employee)
    .input('c', sql.Decimal(18, 2), shares.company)
    .input('path', sql.NVarChar(500), proof ? 'uploads/sales/' + proof.filename : null)
    .input('file', sql.NVarChar(255), proof?.originalname || null)
    .input('name', sql.NVarChar(100), user?.userName || null)
    .query(`UPDATE dms_BookingServices SET VendorID=@v,BillNo=@no,BillDate=@date,BillAmount=@amount,EmployeeShare=@e,CompanyShare=@c,
 BillProofPath=COALESCE(@path,BillProofPath),BillProofName=COALESCE(@file,BillProofName),UpdatedAt=SYSUTCDATETIME(),UpdatedByName=@name WHERE ServiceID=@id`);
  return { ServiceID: s.ServiceID, ...shares };
}
async function settle(tx, value, body, user) {
  const s = await loadService(tx, value);
  if (s.PaymentVoucherID)
    return {
      PaymentVoucherID: s.PaymentVoucherID,
      AllocationVoucherID: s.AllocationVoucherID,
      duplicate: true,
    };
  if (s.ReceiptStatus !== 'Posted')
    fail('Accounts must finalize the customer BRV before vendor settlement.');
  if (!s.VendorID || !s.BillAmount) fail('Save a vendor bill first.');
  const shares = split(s.AmountReceived, s.BillAmount),
    bankId = await bank(tx, body.BankID),
    settlementDate = date(body.SettlementDate, 'Settlement date');
  if (
    settlementDate < s.BillDate.toISOString().slice(0, 10) ||
    settlementDate < s.SaleDate.toISOString().slice(0, 10)
  )
    fail('Settlement cannot be before the sale or bill date.');
  const clearing = await role(tx, 'BOOKING_SERVICE_VENDOR_CLEARING'),
    income = shares.company > 0 ? await role(tx, 'BOOKING_SERVICE_SURPLUS') : null;
  const employee = (
    await new sql.Request(tx)
      .input('id', sql.Int, s.SalespersonID)
      .query('SELECT EmployeeGLID FROM gen_EmployeeInfo WHERE EmployeeID=@id')
  ).recordset[0];
  if (shares.employee > 0 && !employee?.EmployeeGLID)
    fail('Configure the selected employee accounting account in HR before settlement.');
  const allocation = [
    { gl: s.CustomerGLCAID, dr: Number(s.AmountReceived), cr: 0, party: s.PartyID },
    { gl: clearing, dr: 0, cr: shares.bill },
  ];
  if (shares.employee > 0)
    allocation.push({ gl: employee.EmployeeGLID, dr: 0, cr: shares.employee });
  if (shares.company > 0) allocation.push({ gl: income, dr: 0, cr: shares.company });
  // Avoid posting a surplus into the customer, bank or vendor clearing account accidentally.
  if (
    new Set([
      s.CustomerGLCAID,
      bankId,
      clearing,
      ...(shares.employee > 0 ? [employee.EmployeeGLID] : []),
      ...(income ? [income] : []),
    ]).size !==
    3 + (shares.employee > 0 ? 1 : 0) + (income ? 1 : 0)
  )
    fail('Customer, bank, vendor clearing, employee and surplus accounts must be different.');
  const jv = await createVoucher(tx, s, 'Allocation', settlementDate, allocation, user);
  const bpv = await createVoucher(
    tx,
    s,
    'Payment',
    settlementDate,
    [
      { gl: clearing, dr: shares.bill, cr: 0 },
      { gl: bankId, dr: 0, cr: shares.bill },
    ],
    user,
  );
  await new sql.Request(tx)
    .input('id', sql.Int, s.ServiceID)
    .input('jv', sql.Int, jv)
    .input('bpv', sql.Int, bpv)
    .input('bank', sql.Int, bankId)
    .input('date', sql.Date, settlementDate)
    .input('name', sql.NVarChar(100), user?.userName || null)
    .query(
      'UPDATE dms_BookingServices SET AllocationVoucherID=@jv,PaymentVoucherID=@bpv,SettlementBankID=@bank,SettlementDate=@date,UpdatedAt=SYSUTCDATETIME(),UpdatedByName=@name WHERE ServiceID=@id',
    );
  return { AllocationVoucherID: jv, PaymentVoucherID: bpv };
}
module.exports = {
  requireActiveEmployee,
  validateBooking,
  requireVendor,
  TYPES,
  id,
  text,
  money,
  date,
  split,
  createSale,
  saveBill,
  settle,
  createVoucher,
};
