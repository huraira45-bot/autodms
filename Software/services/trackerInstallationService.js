const { sql } = require('../config/db');
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 2147483647) fail('Invalid booking ID.');
  return n;
}
function version(value) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value >= 2147483647)
    fail('Reload the installation form before saving.');
  return value;
}
function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
function validate(body) {
  const allowed = [
    'TrackerCompany',
    'InstallerName',
    'InstalledOn',
    'MobileNumber',
    'ExpectedVersion',
  ];
  if (Object.keys(body).some((k) => !allowed.includes(k)))
    fail('Only tracker installation details may be changed.');
  const result = {};
  for (const [key, max] of [
    ['TrackerCompany', 200],
    ['InstallerName', 200],
    ['MobileNumber', 40],
  ]) {
    if (typeof body[key] !== 'string' || !body[key].trim() || body[key].trim().length > max)
      fail(`${key} is required (maximum ${max} characters).`);
    result[key] = body[key].trim();
  }
  const digits = result.MobileNumber.replace(/[^0-9]/g, '');
  if (!/^[+0-9 ()-]+$/.test(result.MobileNumber) || digits.length < 7 || digits.length > 15)
    fail('Enter a valid mobile number (7 to 15 digits).');
  const d = body.InstalledOn;
  if (
    typeof d !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(d) ||
    !Number.isFinite(Date.parse(d)) ||
    new Date(d).toISOString().slice(0, 10) !== d
  )
    fail('Enter a valid installation date.');
  if (d > today()) fail('Installation date cannot be in the future.');
  result.InstalledOn = d;
  result.ExpectedVersion = version(body.ExpectedVersion);
  return result;
}
const fields = ['TrackerCompany', 'InstallerName', 'InstalledOn', 'MobileNumber'];
async function save(tx, bookingId, body, user, mode) {
  const bid = id(bookingId);
  if (!Number.isInteger(user?.userId) || !user?.userName)
    fail('An authenticated user is required.', 401);
  const removing = mode === 'remove',
    next = removing ? { ExpectedVersion: version(body.ExpectedVersion) } : validate(body);
  const reason = removing ? String(body.Reason || '').trim() : null;
  if (removing && (!reason || reason.length > 500))
    fail('A removal reason is required (maximum 500 characters).');
  const booking = (
    await new sql.Request(tx)
      .input('id', sql.Int, bid)
      .query('SELECT Status FROM dms_SalesBookings WITH(UPDLOCK,HOLDLOCK) WHERE BookingID=@id')
  ).recordset[0];
  if (!booking) fail('Booking not found.', 404);
  if (booking.Status === 'Cancelled')
    fail('Tracker installation cannot be changed on a cancelled booking.');
  const before = (
    await new sql.Request(tx)
      .input('id', sql.Int, bid)
      .query(
        'SELECT * FROM dms_BookingTrackerInstallations WITH(UPDLOCK,HOLDLOCK) WHERE BookingID=@id',
      )
  ).recordset[0];
  if ((before?.Version || 0) !== next.ExpectedVersion)
    fail('Installation details changed. Reload the report and try again.', 409);
  const active = before && !before.IsDeleted;
  if (mode === 'create' && active) fail('Installation already exists. Reload to edit it.', 409);
  if (mode !== 'create' && !active)
    fail('Installation record no longer exists. Reload the report.', 409);
  if (
    !removing &&
    active &&
    fields.every(
      (k) => (k === 'InstalledOn' ? before[k].toISOString().slice(0, 10) : before[k]) === next[k],
    )
  )
    return { message: 'No changes.', BookingID: bid, Version: before.Version };
  let q = new sql.Request(tx)
    .input('id', sql.Int, bid)
    .input('uid', sql.Int, user.userId)
    .input('name', sql.NVarChar(100), user.userName);
  if (removing)
    await q.query(
      'UPDATE dms_BookingTrackerInstallations SET IsDeleted=1,Version=Version+1,UpdatedAt=SYSUTCDATETIME(),UpdatedBy=@uid,UpdatedByName=@name WHERE BookingID=@id',
    );
  else {
    q = q
      .input('company', sql.NVarChar(200), next.TrackerCompany)
      .input('installer', sql.NVarChar(200), next.InstallerName)
      .input('date', sql.Date, next.InstalledOn)
      .input('mobile', sql.NVarChar(40), next.MobileNumber);
    await q.query(
      before
        ? `UPDATE dms_BookingTrackerInstallations SET TrackerCompany=@company,InstallerName=@installer,InstalledOn=@date,MobileNumber=@mobile,IsDeleted=0,Version=Version+1,UpdatedAt=SYSUTCDATETIME(),UpdatedBy=@uid,UpdatedByName=@name WHERE BookingID=@id`
        : `INSERT dms_BookingTrackerInstallations(BookingID,TrackerCompany,InstallerName,InstalledOn,MobileNumber,CreatedBy,CreatedByName,UpdatedBy,UpdatedByName) VALUES(@id,@company,@installer,@date,@mobile,@uid,@name,@uid,@name)`,
    );
  }
  const after = (
    await new sql.Request(tx)
      .input('id', sql.Int, bid)
      .query('SELECT * FROM dms_BookingTrackerInstallations WHERE BookingID=@id')
  ).recordset[0];
  await new sql.Request(tx)
    .input('id', sql.Int, bid)
    .input('action', sql.VarChar(20), removing ? 'Removed' : active ? 'Updated' : 'Created')
    .input('before', sql.NVarChar(sql.MAX), before ? JSON.stringify(before) : null)
    .input('after', sql.NVarChar(sql.MAX), JSON.stringify(after))
    .input('reason', sql.NVarChar(500), reason)
    .input('uid', sql.Int, user.userId)
    .input('name', sql.NVarChar(100), user.userName)
    .query(
      'INSERT dms_TrackerInstallationChanges(BookingID,Action,BeforeJSON,AfterJSON,Reason,ActorUserID,ActorName) VALUES(@id,@action,@before,@after,@reason,@uid,@name)',
    );
  return {
    message: removing ? 'Installation record removed.' : 'Tracker installation saved.',
    BookingID: bid,
    Version: after.Version,
  };
}
module.exports = { id, version, validate, save, today };
