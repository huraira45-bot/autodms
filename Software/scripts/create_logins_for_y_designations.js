/**
 * One-shot login provisioning for the previously selected designation IDs.
 * Default is preview. Select AUTODMS_BOOTSTRAP_GROUP_ID explicitly.
 * --commit also requires AUTODMS_BOOTSTRAP_PASSWORD from a private environment.
 * Group 1 additionally requires --allow-admin. Passwords are never printed.
 * Existing linked users are skipped; this does not rotate existing credentials.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const bcrypt = require('bcryptjs');
const { sql, getPool } = require('../config/db');
const { bootstrapLoginConfig } = require('../utils/bootstrapLoginConfig');

// DesignationIDs marked "y" in the user's list (2026-06-29)
const Y_DESIGNATION_IDS = [
    64, 65, 66, 67, 68, 71, 72, 73, 74, 75, 76, 77, 78, 80, 82,
    92, 94, 99, 109, 110, 111, 113, 114, 122, 124, 125, 126, 127, 128, 130,
];


const USERNAME_PREFIX = 'user';

async function main() {
    const config = bootstrapLoginConfig(process.env, process.argv.slice(2));
    const pool = await getPool();
    const group = await pool.request().input('id', sql.Int, config.groupId).query('SELECT GroupID FROM GLUserGroup WHERE GroupID=@id');
    if (!group.recordset.length) throw new Error('Selected bootstrap role does not exist.');
    console.log(config.commit ? 'Commit explicitly enabled.' : 'PREVIEW ONLY: no logins will be created.');
    const employees = await pool.request().query(`
        SELECT e.EmployeeID, e.EmployeeName, e.EmployeeNo, e.DesignationID,
               d.DesignationName, dept.DepartmentName
        FROM gen_EmployeeInfo e
        LEFT JOIN gen_DesignationInfo d ON e.DesignationID = d.DesignationID
        LEFT JOIN gen_DepartmentInfo  dept ON e.DepartmentID = dept.DepartmentID
        WHERE e.DesignationID IN (${Y_DESIGNATION_IDS.join(',')})
        ORDER BY e.EmployeeID
    `);
    console.log(`Found ${employees.recordset.length} employees needing access.`);

    // Figure out the next available "userNNN" slot. Sort by N to fill gaps.
    const existing = await pool.request().query(`
        SELECT UserName FROM GLUser WHERE UserName LIKE 'user%'
    `);
    const used = new Set(existing.recordset.map(r => r.UserName.toLowerCase()));
    let seq = 1;
    const nextUsername = () => {
        let u;
        do { u = USERNAME_PREFIX + String(seq++).padStart(3, '0'); }
        while (used.has(u.toLowerCase()));
        used.add(u.toLowerCase());
        return u;
    };

    const hash = config.commit ? await bcrypt.hash(config.password, 12) : null;

    let created = 0, skipped = 0, errors = 0;
    const created_rows = [];

    for (const emp of employees.recordset) {
        try {
            // Skip if this employee already has any GLUser linked to them
            const dup = await pool.request()
                .input('e', sql.Int, emp.EmployeeID)
                .query('SELECT Userid, UserName FROM GLUser WHERE LinkedEmployeeID = @e');
            if (dup.recordset.length) {
                skipped++;
                console.log(`  - skip ${emp.EmployeeName} (already has login: ${dup.recordset[0].UserName})`);
                continue;
            }

            const userName = nextUsername();
            if (!config.commit) { console.log(`  preview ${userName}: employee ${emp.EmployeeID}, role ${config.groupId}`); continue; }
            const ins = await pool.request()
                .input('UserName',        sql.NVarChar(100), userName)
                .input('UserPassword',    sql.NVarChar(200), hash)
                .input('GroupID',         sql.Int, config.groupId)
                .input('Active',          sql.Bit, 1)
                .input('CompanyID',       sql.Int, 1)
                .input('LinkedEmployeeID',sql.Int, emp.EmployeeID)
                .query(`INSERT INTO GLUser (UserName, UserPassword, GroupID, Active, CompanyID, LinkedEmployeeID)
                        OUTPUT INSERTED.Userid
                        VALUES (@UserName, @UserPassword, @GroupID, @Active, @CompanyID, @LinkedEmployeeID)`);
            const userId = ins.recordset[0].Userid;
            created++;
            created_rows.push({
                Userid: userId,
                UserName: userName,
                Employee: emp.EmployeeName,
                EmpNo: emp.EmployeeNo,
                Designation: emp.DesignationName,
                Department: emp.DepartmentName,
            });
        } catch (err) {
            errors++;
            console.error(`  ✗ ${emp.EmployeeName}: ${err.message}`);
        }
    }

    console.log(`\nDone. created=${created}  skipped(existing)=${skipped}  errors=${errors}`);
    if (created_rows.length) {
        console.log('\nNew logins (username  →  employee | designation | department):');
        for (const r of created_rows) {
            console.log(`  ${r.UserName.padEnd(8)} →  ${r.Employee} | ${r.Designation} | ${r.Department}`);
        }

    }

    await sql.close();
    process.exitCode = errors ? 1 : 0;
}

main().catch(err => { console.error(err); process.exit(1); });
