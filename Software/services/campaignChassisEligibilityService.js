const { sql } = require('../config/db');

function normalizeChassis(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

function parseChassisList(value) {
  if (!Array.isArray(value) && typeof value !== 'string')
    throw new Error('Eligible chassis must be a list or one chassis per line.');
  const values = Array.isArray(value) ? value : value.split(/[\r\n,;]+/);
  const chassis = [...new Set(values.map(normalizeChassis).filter(Boolean))];
  if (chassis.length > 5000) throw new Error('At most 5,000 eligible chassis are allowed.');
  if (chassis.some((c) => !/^[A-Z0-9]{10,50}$/.test(c)))
    throw new Error('Each chassis must contain 10 to 50 letters and numbers only.');
  return chassis;
}

async function saveChassisEligibility(tx, campaignId, body, { creating = false } = {}) {
  // Older clients must never erase an existing restriction when editing other fields.
  if (!Object.hasOwn(body, 'RestrictChassis') && !Object.hasOwn(body, 'EligibleChassis')) return;
  if (typeof body.RestrictChassis !== 'boolean')
    throw new Error('RestrictChassis must be true or false.');
  const chassis = parseChassisList(body.EligibleChassis || []);
  if (body.RestrictChassis && !chassis.length)
    throw new Error('Add at least one eligible chassis.');
  if (!creating && body.RestrictChassis) {
    const active = await new sql.Request(tx).input('id', sql.Int, campaignId).query(`
      SELECT j.ChasisNo FROM dms_ServiceCampaignApplications a WITH(UPDLOCK,HOLDLOCK)
      LEFT JOIN Addata_JobCardInfo j ON j.JobCardId=a.JobCardId
      WHERE a.CampaignID=@id AND a.Status='Active'`);
    const allowed = new Set(chassis);
    if (active.recordset.some((r) => !allowed.has(normalizeChassis(r.ChasisNo))))
      throw new Error(
        'An active application uses a chassis outside this list. Reverse that application first.',
      );
  }
  await new sql.Request(tx)
    .input('id', sql.Int, campaignId)
    .query('DELETE FROM dms_ServiceCampaignEligibleChassis WHERE CampaignID=@id');
  for (const value of chassis) {
    await new sql.Request(tx)
      .input('id', sql.Int, campaignId)
      .input('chassis', sql.NVarChar(50), value)
      .query(
        'INSERT dms_ServiceCampaignEligibleChassis(CampaignID,ChassisNo) VALUES(@id,@chassis)',
      );
  }
  await new sql.Request(tx)
    .input('id', sql.Int, campaignId)
    .input('restricted', sql.Bit, body.RestrictChassis)
    .query('UPDATE dms_ServiceCampaigns SET RestrictChassis=@restricted WHERE CampaignID=@id');
}

function chassisEligible(campaign, chassis, allowed) {
  return !campaign.RestrictChassis || !!allowed?.has(normalizeChassis(chassis));
}

module.exports = { normalizeChassis, parseChassisList, saveChassisEligibility, chassisEligible };
