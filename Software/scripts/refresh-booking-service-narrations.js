// Explicit narration-only repair. Dry run by default; --commit performs the audited correction.
require('dotenv').config();
const fs = require('node:fs');
const { sql, getPool } = require('../config/db');
const {
  previewNarration,
  refreshNarration,
} = require('../services/bookingServiceNarrationService');
const args = process.argv.slice(2),
  get = (key) => (args.includes(key) ? args[args.indexOf(key) + 1] : null);
(async () => {
  let tx;
  try {
    const voucher = get('--voucher'),
      drafts = args.includes('--drafts'),
      commit = args.includes('--commit'),
      report = get('--report');
    if (!voucher && !drafts) throw new Error('Specify --voucher BRV-3605 and/or --drafts.');
    if (commit && !report)
      throw new Error('Specify a new --report file to retain the before/after audit backup.');
    if (report && fs.existsSync(report))
      throw new Error('Report file already exists; choose a new path.');
    const pool = await getPool();
    tx = new sql.Transaction(pool);
    await tx.begin();
    const user = (
      await new sql.Request(tx).query(
        'SELECT TOP 1 Userid userId,UserName userName FROM GLUser WHERE GroupID=1 AND Active=1 ORDER BY Userid',
      )
    ).recordset[0];
    if (!user) throw new Error('An active Administrator is required.');
    const rows = (
      await new sql.Request(tx)
        .input('no', sql.NVarChar(50), voucher || null)
        .input('drafts', sql.Bit, drafts)
        .query(`SELECT VoucherID,VoucherNo FROM data_FinanceVoucherInfo
  WHERE SourceDocType IN ('BOOKING_SERVICE_RECEIPT','BOOKING_SERVICE_ALLOCATION','BOOKING_SERVICE_PAYMENT') AND ReversesVoucherID IS NULL
   AND Status IN ('Draft','Posted') AND (VoucherNo=@no OR (@drafts=1 AND Status='Draft')) ORDER BY VoucherID`)
    ).recordset;
    if (voucher && !rows.some((r) => r.VoucherNo === voucher))
      throw new Error('The named voucher is missing or is not an eligible service voucher.');
    const results = [];
    for (const row of rows) {
      if (commit)
        results.push(
          await refreshNarration(
            tx,
            row.VoucherID,
            user,
            'Owner requested customer, chassis and booking reference in service voucher narration.',
          ),
        );
      else {
        const p = await previewNarration(tx, row.VoucherID, true);
        results.push({
          VoucherID: row.VoucherID,
          VoucherNo: row.VoucherNo,
          Status: p.before.Header.Status,
          changed: p.changed,
          narration: p.narration,
        });
      }
    }
    if (report)
      fs.writeFileSync(
        report,
        JSON.stringify(
          { mode: commit ? 'commit' : 'dry-run', capturedAt: new Date().toISOString(), results },
          null,
          2,
        ),
        { encoding: 'utf8', flag: 'wx' },
      );
    if (commit) await tx.commit();
    else await tx.rollback();
    tx = null;
    console.log(
      JSON.stringify({
        committed: commit,
        reviewed: rows.length,
        changed: results.filter((r) => r.changed).length,
        vouchers: results.map((r) => ({
          VoucherNo: r.VoucherNo,
          Status: r.Status,
          changed: r.changed,
          narration: r.narration,
        })),
      }),
    );
    await sql.close();
  } catch (e) {
    if (tx) await tx.rollback().catch(() => {});
    console.error(e.message);
    await sql.close();
    process.exitCode = 1;
  }
})();
