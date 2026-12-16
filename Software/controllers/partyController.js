/**
 * Party (Customer / Supplier / Insurance) master.
 *
 * `gen_PartiesInfo.PartyGLID` points to the GL leaf account this party posts
 * against. The user PICKS the account at creation time — they're the canonical
 * source of "which sub-account in COA is this party". Transactions against
 * the party (job-card invoice, payment, GRN, etc.) hit this GL account, so
 * the party ledger and the GL balance stay reconciled by design.
 *
 * Eligible GL leaves: any L4 detail under Current Assets (1020xx) or Current
 * Liabilities (2010xx). This covers receivables / payables / advances. The
 * UI groups them by L3 parent so picking is fast.
 */
const { sql, getPool } = require('../config/db');
const { normaliseCNIC, normaliseNTN } = require('../services/salesCustomerIdentityService');

const PICKABLE_PARENT_PREFIXES = ['102', '201'];   // Current Assets + Current Liabilities

/**
 * GET /api/parties/coa-pickable
 * Returns L4 leaf accounts under Current Assets / Current Liabilities, grouped
 * by L3 parent so the frontend can render a sensible dropdown.
 */
exports.listPickableAccounts = async (req, res) => {
    try {
        const pool = await getPool();
        const r = await pool.request().query(`
            SELECT c.GLCAID, c.GLCode, c.GLTitle, c.GLNature,
                   LEFT(c.GLCode, 6) AS ParentCode,
                   p.GLTitle AS ParentTitle
            FROM GLChartOFAccount c
            LEFT JOIN GLChartOFAccount p
                ON p.GLCode = LEFT(c.GLCode, 6) AND p.GLLevel = 3
            WHERE c.GLLevel = 4
              AND c.Status = 1
              AND (LEFT(c.GLCode, 3) = '102' OR LEFT(c.GLCode, 3) = '201')
              -- One party per account (UX_gen_PartiesInfo_PartyGLID). Offering
              -- an account that already belongs to somebody only produced a
              -- duplicate-key error at save time (owner report 2026-09-22).
              AND NOT EXISTS (SELECT 1 FROM gen_PartiesInfo x WHERE x.PartyGLID = c.GLCAID)
            ORDER BY c.GLCode`);

        const taken = await pool.request().query(`
            SELECT COUNT(*) AS n
            FROM GLChartOFAccount c
            WHERE c.GLLevel = 4 AND c.Status = 1
              AND (LEFT(c.GLCode, 3) = '102' OR LEFT(c.GLCode, 3) = '201')
              AND EXISTS (SELECT 1 FROM gen_PartiesInfo x WHERE x.PartyGLID = c.GLCAID)`);

        const grouped = {};
        for (const row of r.recordset) {
            const key = `${row.ParentCode} ${row.ParentTitle || ''}`.trim();
            if (!grouped[key]) grouped[key] = [];
            grouped[key].push({
                GLCAID:  row.GLCAID,
                GLCode:  row.GLCode,
                GLTitle: row.GLTitle,
                Nature:  row.GLNature === 1 ? 'Debit' : 'Credit',
            });
        }
        res.json({ groups: grouped, excludedTaken: taken.recordset[0].n });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

/**
 * Validate that a user-supplied PartyGLID is a real, active L4 leaf under an
 * allowed parent. Returns the account row for echoing back in the response.
 */
async function validatePartyGLID(pool, partyGLID, excludePartyID = null) {
    if (!partyGLID) throw new Error('PartyGLID is required — pick the GL account this party posts against.');
    const r = await pool.request()
        .input('id', sql.Int, parseInt(partyGLID))
        .query(`SELECT GLCAID, GLCode, GLTitle, GLLevel, isParent, Status
                FROM GLChartOFAccount WHERE GLCAID = @id`);
    if (!r.recordset.length) throw new Error(`GL account #${partyGLID} not found.`);
    const acct = r.recordset[0];
    if (!acct.Status) throw new Error(`GL account ${acct.GLCode} is inactive.`);
    if (acct.isParent) throw new Error(`GL account ${acct.GLCode} is a group, not a leaf — pick a detail account.`);
    const prefix = acct.GLCode.substring(0, 3);
    if (!PICKABLE_PARENT_PREFIXES.includes(prefix)) {
        throw new Error(`GL account ${acct.GLCode} is not under a Current Asset / Current Liability — parties must post against receivables, payables, or advances.`);
    }

    // Every party has its own account, enforced by UX_gen_PartiesInfo_PartyGLID.
    // Say who holds it rather than letting the insert fail on an index name
    // (owner report 2026-09-22, creating a customer from the booking form).
    const held = await pool.request()
        .input('gl', sql.Int, acct.GLCAID)
        .input('ex', sql.Int, excludePartyID ? parseInt(excludePartyID) : null)
        .query(`SELECT TOP 1 PartyID, PartyName FROM gen_PartiesInfo
                WHERE PartyGLID = @gl AND (@ex IS NULL OR PartyID <> @ex)`);
    if (held.recordset.length) {
        const h = held.recordset[0];
        const err = new Error(
            `Account ${acct.GLCode} already belongs to "${h.PartyName}". Each party has its own account, so search for that customer `
            + `in the customer box instead of creating a new one — or pick a different account / let the system open a new one.`);
        err.statusCode = 409;
        err.existingPartyID = h.PartyID;
        err.existingPartyName = h.PartyName;
        throw err;
    }
    return acct;
}

/**
 * Turns "duplicate key ... UX_gen_PartiesInfo_PartyGLID" into the same plain
 * message validatePartyGLID gives.
 *
 * That check can be overtaken: two people — or a person and a bulk import —
 * creating a customer moments apart both see the account free, and the second
 * insert is the one that fails. Owner report 2026-09-24, creating MUHAMMAD
 * AHMAD on 201002062: the screen showed an ODBC index name, which tells the
 * user nothing about what to do next.
 *
 * The account id is read back out of the error text, so nothing above has to
 * be restructured to keep it in scope.
 */
async function explainPartyGLConflict(err) {
    const isDuplicate = err.number === 2627 || err.number === 2601
        || /duplicate key/i.test(err.message || '');
    if (!isDuplicate || !/UX_gen_PartiesInfo_PartyGLID/i.test(err.message || '')) return err;

    const m = /duplicate key value is \((\d+)\)/i.exec(err.message || '');
    if (!m) return err;
    try {
        const pool = await getPool();
        const r = await pool.request().input('gl', sql.Int, parseInt(m[1]))
            .query(`SELECT TOP 1 p.PartyID, p.PartyName, c.GLCode
                    FROM   gen_PartiesInfo p
                    LEFT   JOIN GLChartOFAccount c ON c.GLCAID = p.PartyGLID
                    WHERE  p.PartyGLID = @gl`);
        if (!r.recordset.length) return err;
        const h = r.recordset[0];
        const friendly = new Error(
            `Account ${h.GLCode || m[1]} already belongs to "${h.PartyName}". Each customer has an account of `
            + `their own, so search for that customer instead of creating a new one — or let the system open a `
            + `new account for this one.`);
        friendly.statusCode = 409;
        friendly.existingPartyID = h.PartyID;
        friendly.existingPartyName = h.PartyName;
        return friendly;
    } catch {
        return err;   // never let the explanation hide the original failure
    }
}

/**
 * Opens a new L4 leaf under an L3 party group and returns its GLCAID.
 *
 * Mirrors the allocation in accountController.addAccount: take the smallest
 * FREE suffix under the parent rather than MAX+1, so gaps left by deletes get
 * reused and 999 does not silently overflow into a 4-digit suffix. Retries on
 * a unique-key collision, which is how two people creating a customer at the
 * same moment are resolved.
 *
 * The leaf inherits the parent's GLNature — a customer under CUSTOMER ADVANCES
 * (credit) must not be opened as a debit account, or its balance would read
 * backwards everywhere.
 */
async function provisionPartyLeaf(pool, { parentCode, title }) {
    if (!/^\d{6}$/.test(parentCode || '')) {
        throw new Error(`"${parentCode}" is not a valid 6-digit party group code.`);
    }
    if (!PICKABLE_PARENT_PREFIXES.includes(parentCode.substring(0, 3))) {
        throw new Error(`Group ${parentCode} is not under Current Assets or Current Liabilities — parties must post against receivables, payables or advances.`);
    }

    const parent = await pool.request()
        .input('pc', sql.NVarChar(50), parentCode)
        .query(`SELECT GLCAID, GLCode, GLTitle, GLNature, GLLevel, isParent, Status
                FROM GLChartOFAccount WHERE GLCode = @pc`);
    if (!parent.recordset.length) throw new Error(`Party group ${parentCode} not found in the Chart of Accounts.`);
    const p = parent.recordset[0];
    if (!p.Status)  throw new Error(`Party group ${parentCode} is inactive.`);
    if (!p.isParent) throw new Error(`${parentCode} ${p.GLTitle} is a detail account, not a group — pick it directly instead of opening a sub-account under it.`);

    const cleanTitle = String(title || '').trim().slice(0, 200);
    if (!cleanTitle) throw new Error('A name is needed to open the GL account.');

    for (let attempt = 0; attempt < 20; attempt++) {
        const gap = await pool.request()
            .input('parent', sql.NVarChar(50), parentCode)
            .input('skip',   sql.Int,          attempt)
            .query(`
                SELECT v.number AS FreeSuffix
                FROM   master.dbo.spt_values v
                WHERE  v.type = 'P'
                  AND  v.number BETWEEN 1 AND 999
                  AND  NOT EXISTS (
                        SELECT 1 FROM GLChartOFAccount c
                        WHERE c.GLLevel = 4
                          AND c.GLCode = @parent + RIGHT('000' + CAST(v.number AS VARCHAR(4)), 3))
                ORDER BY v.number
                OFFSET @skip ROWS FETCH NEXT 1 ROWS ONLY`);
        if (!gap.recordset.length) {
            throw new Error(`Group ${parentCode} is full — all 999 sub-accounts are used. Create another group.`);
        }
        const code = parentCode + String(gap.recordset[0].FreeSuffix).padStart(3, '0');

        try {
            const ins = await pool.request()
                .input('GLTitle',  sql.NVarChar(200), cleanTitle)
                .input('GLCode',   sql.NVarChar(50),  code)
                .input('GLNature', sql.TinyInt,       p.GLNature)
                .query(`INSERT INTO GLChartOFAccount
                            (GLTitle, GLCode, GLLevel, GLNature, GLType, isParent,
                             Companyid, Status, AccountLevelOne, ReadOnly)
                        OUTPUT INSERTED.GLCAID
                        VALUES (@GLTitle, @GLCode, 4, @GLNature, 0, 0, 1, 1, '01', 0)`);
            return ins.recordset[0].GLCAID;
        } catch (e) {
            // 2601 / 2627 = someone took this code between the scan and the
            // insert; loop on to the next free suffix.
            if (e.number !== 2601 && e.number !== 2627) throw e;
        }
    }
    throw new Error(`Could not allocate a free GL code under ${parentCode} after 20 attempts.`);
}

// Individual / Corporate / Insurance / Master Motors — what kind of customer a
// party is. Kept separate from PartyType, which says how they trade with us and
// drives the sales picker and supplier screens (owner ask 2026-09-19).
const PARTY_CATEGORIES = ['Individual', 'Corporate', 'Insurance', 'MasterMotors'];
exports.PARTY_CATEGORIES = PARTY_CATEGORIES;

/**
 * PATCH /api/parties/:id/category   { PartyCategory }
 * An empty value puts the party back to unclassified.
 */
exports.setPartyCategory = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid party id.' });
        const raw = req.body?.PartyCategory;
        const category = (raw === null || raw === '' || raw === undefined) ? null : String(raw);
        if (category && !PARTY_CATEGORIES.includes(category)) {
            return res.status(400).json({ error: `Category must be one of: ${PARTY_CATEGORIES.join(', ')}` });
        }
        const pool = await getPool();
        const r = await pool.request()
            .input('id', sql.Int, id)
            .input('cat', sql.NVarChar(20), category)
            .query(`UPDATE gen_PartiesInfo SET PartyCategory=@cat WHERE PartyID=@id`);
        if (!r.rowsAffected[0]) return res.status(404).json({ error: 'That party no longer exists.' });
        res.json({ PartyID: id, PartyCategory: category });
    } catch (err) {
        console.error('setPartyCategory:', err);
        res.status(500).json({ error: err.message });
    }
};

exports.getParties = async (req, res) => {
    try {
        const { type, search, business, glCode, category } = req.query;
        const pool = await getPool();
        const r = pool.request();
        let where = `1=1`;
        if (type)   { r.input('t', sql.NVarChar(20), type);     where += ` AND p.PartyType = @t`; }
        if (category) {
            if (category === 'Unclassified') where += ` AND p.PartyCategory IS NULL`;
            else { r.input('cat', sql.NVarChar(20), category); where += ` AND p.PartyCategory = @cat`; }
        }
        if (search) { r.input('q', sql.NVarChar(200), `%${search}%`);
                      where += ` AND (p.PartyName LIKE @q OR p.CNIC LIKE @q OR p.PhoneOne LIKE @q OR p.NTNNO LIKE @q)`; }
        // Optional direct-COA filter (?glCode=201002): parties whose
        // PartyGLID falls under that GL code OR any of its sub-accounts
        // (prefix match — e.g. 201002 covers 201002002, 201002100, ...).
        // Used by the Vehicle Sales booking picker to scope to genuine
        // vehicle-purchase customers, each tied to their own legacy
        // sub-account under 201002 CUSTOMER ADVANCES - VEHICLE PARTIES,
        // directly off the party's COA link — no separate access table.
        if (glCode) {
            r.input('glc', sql.NVarChar(20), `${glCode}%`);
            where += ` AND c.GLCode LIKE @glc`;
        }
        // Optional business filter (?business=WORKSHOP|SALES|PROCUREMENT|SUBLET):
        // only parties mapped to that business via dms_PartyBusinessAccess are returned.
        // No row in the access table → party is hidden from that picker (strict opt-in).
        if (business) {
            r.input('biz', sql.NVarChar(20), business);
            where += ` AND EXISTS (SELECT 1 FROM dms_PartyBusinessAccess pba
                                   WHERE pba.PartyID = p.PartyID AND pba.BusinessKey = @biz)`;
        }

        const result = await r.query(`
            SELECT p.PartyID, p.PartyName, p.PartyType, p.PartyCategory,
                   p.PhoneOne, p.Email, p.CNIC, p.NTNNO,
                   p.AddressOne, p.ContactPerson, p.CreditLimit, p.PartyGLID,
                   c.GLCode AS PartyGLCode, c.GLTitle AS PartyGLTitle,
                   pg.PartyGroupID, pg.GroupName AS PartyGroupName
            FROM gen_PartiesInfo p
            LEFT JOIN GLChartOFAccount c ON p.PartyGLID = c.GLCAID
            LEFT JOIN gen_PartyGroup pg ON p.PartyGroupID = pg.PartyGroupID
            WHERE ${where}
            ORDER BY p.PartyID DESC
        `);
        res.json(result.recordset);
    } catch (err) {
        res.status(500).json({ error: 'Server Error', details: err.message });
    }
};

// GET /api/parties/business-access
// Returns the full matrix: every party with an array of BusinessKeys they're mapped to.
exports.getBusinessAccessMatrix = async (req, res) => {
    try {
        const pool = await getPool();
        const r = await pool.request().query(`
            SELECT p.PartyID, p.PartyName, p.PartyType, p.PhoneOne, p.CreditLimit,
                   (SELECT STUFF((SELECT ',' + pba.BusinessKey
                                  FROM dms_PartyBusinessAccess pba
                                  WHERE pba.PartyID = p.PartyID FOR XML PATH('')), 1, 1, '')) AS Businesses
            FROM gen_PartiesInfo p
            ORDER BY p.PartyName`);
        const rows = r.recordset.map(row => ({
            ...row,
            Businesses: row.Businesses ? row.Businesses.split(',') : []
        }));
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// POST /api/parties/business-access
// Body: { PartyID, BusinessKeys: ['WORKSHOP', 'SALES', ...] }
// Replaces this party's full access set.
exports.savePartyBusinessAccess = async (req, res) => {
    try {
        const partyId = parseInt(req.body.PartyID);
        const keys = Array.isArray(req.body.BusinessKeys) ? req.body.BusinessKeys : [];
        if (!Number.isFinite(partyId)) return res.status(400).json({ error: 'PartyID required' });
        // Owner ask 2026-07-04: PAINT_LAB is the new business option so paint
        // suppliers can be exposed in Paint GRN without polluting the spare-parts
        // GRN party dropdown.
        const valid = new Set(['WORKSHOP', 'SALES', 'PROCUREMENT', 'SUBLET', 'PAINT_LAB']);
        for (const k of keys) {
            if (!valid.has(k)) return res.status(400).json({ error: `Invalid BusinessKey: ${k}` });
        }
        const pool = await getPool();
        const tx = new sql.Transaction(pool);
        await tx.begin();
        try {
            await new sql.Request(tx).input('id', sql.Int, partyId)
                .query('DELETE FROM dms_PartyBusinessAccess WHERE PartyID = @id');
            for (const k of keys) {
                await new sql.Request(tx)
                    .input('id', sql.Int, partyId)
                    .input('k',  sql.NVarChar(20), k)
                    .input('by', sql.Int, req.user?.userId || null)
                    .query(`INSERT INTO dms_PartyBusinessAccess (PartyID, BusinessKey, GrantedByUserID)
                            VALUES (@id, @k, @by)`);
            }
            await tx.commit();
            res.json({ message: 'Access updated', PartyID: partyId, BusinessKeys: keys });
        } catch (e) { try { await tx.rollback(); } catch {} throw e; }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// POST /api/parties/business-access/grant-all
// Bootstrap helper — grants ALL businesses to ALL parties. Used once when first
// enabling the access module so the existing party set isn't immediately hidden.
exports.grantAllPartyBusinessAccess = async (req, res) => {
    try {
        const pool = await getPool();
        const r = await pool.request().input('by', sql.Int, req.user?.userId || null).query(`
            INSERT INTO dms_PartyBusinessAccess (PartyID, BusinessKey, GrantedByUserID)
            SELECT p.PartyID, k.BusinessKey, @by
            FROM gen_PartiesInfo p
            CROSS JOIN (VALUES ('WORKSHOP'), ('SALES'), ('PROCUREMENT'), ('SUBLET')) k(BusinessKey)
            WHERE NOT EXISTS (
                SELECT 1 FROM dms_PartyBusinessAccess pba
                WHERE pba.PartyID = p.PartyID AND pba.BusinessKey = k.BusinessKey
            );
            SELECT @@ROWCOUNT AS Inserted;`);
        res.json({ message: 'Granted all access', inserted: r.recordset[0].Inserted });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.getParty = async (req, res) => {
    try {
        const pool = await getPool();
        const r = await pool.request()
            .input('id', sql.Int, parseInt(req.params.id))
            .query(`
                SELECT p.*, c.GLCode AS PartyGLCode, c.GLTitle AS PartyGLTitle,
                       pg.GroupName AS PartyGroupName
                FROM gen_PartiesInfo p
                LEFT JOIN GLChartOFAccount c ON p.PartyGLID = c.GLCAID
                LEFT JOIN gen_PartyGroup pg ON p.PartyGroupID = pg.PartyGroupID
                WHERE p.PartyID = @id`);
        if (!r.recordset.length) return res.status(404).json({ error: 'Party not found' });
        res.json(r.recordset[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.getPartyGroups = async (req, res) => {
    try {
        const pool = await getPool();
        const r = await pool.request().query(
            `SELECT PartyGroupID, GroupName FROM gen_PartyGroup ORDER BY GroupName`);
        res.json(r.recordset);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

const VALID_PARTY_TYPES = new Set(['Customer', 'Supplier', 'Insurance', 'Both']);

// Exported so the translation can be tested without racing two inserts.
exports.explainPartyGLConflict = explainPartyGLConflict;

exports.createParty = (req, res) => createParty(req, res, false);
exports.createSalesCustomer = (req, res) => createParty(req, res, true);
async function createParty(req, res, salesCustomer) {
    try {
        const b = req.body;
        const PartyType = b.PartyType || 'Customer';
        if (!b.PartyName?.trim()) return res.status(400).json({ error: 'PartyName is required.' });
        if (!VALID_PARTY_TYPES.has(PartyType)) return res.status(400).json({ error: `Invalid PartyType "${PartyType}".` });
        if (salesCustomer && !['Customer', 'Both'].includes(PartyType)) return res.status(400).json({ error: 'Choose an individual or corporate customer.' });

        const cnic = normaliseCNIC(b.CNIC);
        const ntn  = normaliseNTN(b.NTNNO);

        const pool = await getPool();
        const warnings = [];
        const repeatedIdentityAllowed = ['Customer', 'Both'].includes(PartyType);

        // Customer CNIC/NTN values may repeat. Other party types retain their identity policy.
        const dup = await pool.request()
            .input('ph',   sql.VarChar(50), b.PhoneOne || null)
            .input('cnic', sql.VarChar(50), cnic)
            .input('ntn',  sql.VarChar(50), ntn)
            .query(`
                SELECT TOP 1
                    CASE
                        WHEN PhoneOne = @ph AND @ph IS NOT NULL THEN 'phone'
                        WHEN CNIC = @cnic AND @cnic IS NOT NULL THEN 'cnic'
                        WHEN NTNNO = @ntn AND @ntn IS NOT NULL THEN 'ntn'
                    END AS Conflict, PartyName
                FROM gen_PartiesInfo
                WHERE (PhoneOne = @ph AND @ph IS NOT NULL)
                   ${repeatedIdentityAllowed ? '' : 'OR (CNIC = @cnic AND @cnic IS NOT NULL) OR (NTNNO = @ntn AND @ntn IS NOT NULL)'}`);
        if (dup.recordset.length) {
            const d = dup.recordset[0];
            return res.status(409).json({ error: `${d.Conflict.toUpperCase()} already used by "${d.PartyName}".` });
        }

        // Owner report 2026-09-11: the quick-create customer form rejected every
        // save with "PartyGLID is required" while offering no way to supply one.
        // Every party posts against its own L4 leaf, and the group account (e.g.
        // 201002 CUSTOMER ADVANCES - VEHICLE PARTIES) cannot be posted against
        // directly — which is why each legacy vehicle customer carries a leaf of
        // its own (201002001, 201002002, …).
        //
        // The caller may now either pick an existing leaf (PartyGLID) or name the
        // group to open a new one under (GLParentCode) — which is exactly what
        // was being done by hand in Chart of Accounts before each customer.
        let partyGLID = b.PartyGLID;
        if (!partyGLID && b.GLParentCode) {
            partyGLID = await provisionPartyLeaf(pool, {
                parentCode: String(b.GLParentCode).trim(),
                title: b.PartyName.trim(),
            });
        }
        const control = await validatePartyGLID(pool, partyGLID);

        const r = await pool.request()
            .input('PartyName',           sql.VarChar(100),    b.PartyName.trim())
            .input('PartyType',           sql.NVarChar(20),    PartyType)
            .input('PhoneOne',            sql.VarChar(50),     b.PhoneOne || null)
            .input('PhoneTwo',            sql.VarChar(50),     b.PhoneTwo || null)
            .input('Email',               sql.NVarChar(100),   b.Email || null)
            .input('CNIC',                sql.VarChar(50),     cnic)
            .input('NTNNO',               sql.VarChar(50),     ntn)
            .input('SaleTaxRegNo',        sql.VarChar(50),     b.SaleTaxRegNo || null)
            .input('AddressOne',          sql.VarChar(sql.MAX),b.AddressOne || null)
            .input('AddressTwo',          sql.VarChar(sql.MAX),b.AddressTwo || null)
            .input('CityNameManual',      sql.NVarChar(100),   b.CityNameManual || null)
            .input('ContactPerson',       sql.VarChar(100),    b.ContactPerson || null)
            .input('ContactPersonMobile', sql.NVarChar(50),    b.ContactPersonMobile || null)
            .input('ContactPersonEmail',  sql.VarChar(100),    b.ContactPersonEmail || null)
            .input('CreditLimit',         sql.Decimal(18,2),   b.CreditLimit ? parseFloat(b.CreditLimit) : null)
            .input('LicenseNo',           sql.NVarChar(50),    b.LicenseNo || null)
            .input('LicenseExpiryDate',   sql.DateTime,        b.LicenseExpiryDate || null)
            .input('PartyGroupID',        sql.Int,             b.PartyGroupID ? parseInt(b.PartyGroupID) : null)
            .input('Remarks',             sql.NVarChar(sql.MAX), b.Remarks || null)
            .input('PartyGLID',           sql.Int,             control.GLCAID)
            .input('ReadOnly',            sql.Bit,             0)
            .query(`
                INSERT INTO gen_PartiesInfo
                    (PartyName, PartyType, PhoneOne, PhoneTwo, Email,
                     CNIC, NTNNO, SaleTaxRegNo,
                     AddressOne, AddressTwo, CityNameManual,
                     ContactPerson, ContactPersonMobile, ContactPersonEmail,
                     CreditLimit, LicenseNo, LicenseExpiryDate,
                     PartyGroupID, Remarks, PartyGLID, ReadOnly)
                OUTPUT INSERTED.PartyID
                VALUES (@PartyName, @PartyType, @PhoneOne, @PhoneTwo, @Email,
                        @CNIC, @NTNNO, @SaleTaxRegNo,
                        @AddressOne, @AddressTwo, @CityNameManual,
                        @ContactPerson, @ContactPersonMobile, @ContactPersonEmail,
                        @CreditLimit, @LicenseNo, @LicenseExpiryDate,
                        @PartyGroupID, @Remarks, @PartyGLID, @ReadOnly)`);

        res.status(201).json({
            message: 'Party created',
            PartyID: r.recordset[0].PartyID,
            PartyGLID: control.GLCAID,
            PartyGLCode: control.GLCode,
            PartyGLTitle: control.GLTitle,
            warnings
        });
    } catch (rawErr) {
        const err = await explainPartyGLConflict(rawErr);
        console.error('createParty:', err);
        res.status(err.statusCode || 400).json({
            error: err.message,
            ...(err.existingPartyID ? { existingPartyID: err.existingPartyID, existingPartyName: err.existingPartyName } : {}),
        });
    }
}

exports.updateParty = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const b = req.body;
        const PartyType = b.PartyType || 'Customer';
        if (!b.PartyName?.trim()) return res.status(400).json({ error: 'PartyName is required.' });
        if (!VALID_PARTY_TYPES.has(PartyType)) return res.status(400).json({ error: `Invalid PartyType "${PartyType}".` });

        const cnic = normaliseCNIC(b.CNIC);
        const ntn  = normaliseNTN(b.NTNNO);

        const pool = await getPool();
        // A party keeps its own account on edit, so exclude itself from the check.
        const control = await validatePartyGLID(pool, b.PartyGLID, id);

        const repeatedIdentityAllowed = ['Customer', 'Both'].includes(PartyType);
        // Phone ownership remains checked; customer CNIC/NTN values may repeat.
        const dup = await pool.request()
            .input('id',   sql.Int,         id)
            .input('ph',   sql.VarChar(50), b.PhoneOne || null)
            .input('cnic', sql.VarChar(50), cnic)
            .input('ntn',  sql.VarChar(50), ntn)
            .query(`
                SELECT TOP 1
                    CASE
                        WHEN PhoneOne = @ph AND @ph IS NOT NULL THEN 'phone'
                        WHEN CNIC = @cnic AND @cnic IS NOT NULL THEN 'cnic'
                        WHEN NTNNO = @ntn AND @ntn IS NOT NULL THEN 'ntn'
                    END AS Conflict, PartyName
                FROM gen_PartiesInfo
                WHERE PartyID <> @id
                  AND ((PhoneOne = @ph AND @ph IS NOT NULL)
                    ${repeatedIdentityAllowed ? '' : 'OR (CNIC = @cnic AND @cnic IS NOT NULL) OR (NTNNO = @ntn AND @ntn IS NOT NULL)'})`);
        if (dup.recordset.length) {
            const d = dup.recordset[0];
            return res.status(409).json({ error: `${d.Conflict.toUpperCase()} already used by "${d.PartyName}".` });
        }

        await pool.request()
            .input('id',                  sql.Int,             id)
            .input('PartyName',           sql.VarChar(100),    b.PartyName.trim())
            .input('PartyType',           sql.NVarChar(20),    PartyType)
            .input('PhoneOne',            sql.VarChar(50),     b.PhoneOne || null)
            .input('PhoneTwo',            sql.VarChar(50),     b.PhoneTwo || null)
            .input('Email',               sql.NVarChar(100),   b.Email || null)
            .input('CNIC',                sql.VarChar(50),     cnic)
            .input('NTNNO',               sql.VarChar(50),     ntn)
            .input('SaleTaxRegNo',        sql.VarChar(50),     b.SaleTaxRegNo || null)
            .input('AddressOne',          sql.VarChar(sql.MAX),b.AddressOne || null)
            .input('AddressTwo',          sql.VarChar(sql.MAX),b.AddressTwo || null)
            .input('CityNameManual',      sql.NVarChar(100),   b.CityNameManual || null)
            .input('ContactPerson',       sql.VarChar(100),    b.ContactPerson || null)
            .input('ContactPersonMobile', sql.NVarChar(50),    b.ContactPersonMobile || null)
            .input('ContactPersonEmail',  sql.VarChar(100),    b.ContactPersonEmail || null)
            .input('CreditLimit',         sql.Decimal(18,2),   b.CreditLimit ? parseFloat(b.CreditLimit) : null)
            .input('LicenseNo',           sql.NVarChar(50),    b.LicenseNo || null)
            .input('LicenseExpiryDate',   sql.DateTime,        b.LicenseExpiryDate || null)
            .input('PartyGroupID',        sql.Int,             b.PartyGroupID ? parseInt(b.PartyGroupID) : null)
            .input('Remarks',             sql.NVarChar(sql.MAX), b.Remarks || null)
            .input('PartyGLID',           sql.Int,             control.GLCAID)
            .query(`
                UPDATE gen_PartiesInfo SET
                    PartyName = @PartyName, PartyType = @PartyType,
                    PhoneOne = @PhoneOne, PhoneTwo = @PhoneTwo, Email = @Email,
                    CNIC = @CNIC, NTNNO = @NTNNO, SaleTaxRegNo = @SaleTaxRegNo,
                    AddressOne = @AddressOne, AddressTwo = @AddressTwo, CityNameManual = @CityNameManual,
                    ContactPerson = @ContactPerson, ContactPersonMobile = @ContactPersonMobile, ContactPersonEmail = @ContactPersonEmail,
                    CreditLimit = @CreditLimit, LicenseNo = @LicenseNo, LicenseExpiryDate = @LicenseExpiryDate,
                    PartyGroupID = @PartyGroupID, Remarks = @Remarks, PartyGLID = @PartyGLID
                WHERE PartyID = @id`);
        res.json({ message: 'Party updated', PartyGLID: control.GLCAID });
    } catch (rawErr) {
        const err = await explainPartyGLConflict(rawErr);
        console.error('updateParty:', err);
        res.status(err.statusCode || 400).json({
            error: err.message,
            ...(err.existingPartyID ? { existingPartyID: err.existingPartyID, existingPartyName: err.existingPartyName } : {}),
        });
    }
};
