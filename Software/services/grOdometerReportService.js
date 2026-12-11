const { sql } = require('../config/db');
const BANDS = [
  { key: '12500-17500', label: '12,500-17,500 km', min: 12500, max: 17500 },
  { key: '22500-27500', label: '22,500-27,500 km', min: 22500, max: 27500 },
];
const fail = (message) => {
  const error = new Error(message);
  error.status = 400;
  throw error;
};
function currentMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  return `${parts.find((p) => p.type === 'year').value}-${parts.find((p) => p.type === 'month').value}`;
}
function parseFilters(query = {}) {
  const month = query.month === undefined ? currentMonth() : query.month;
  if (
    typeof month !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
    +month.slice(0, 4) < 1753 ||
    +month.slice(0, 4) > 9998
  )
    fail('Choose a valid month and year (YYYY-MM).');
  const band = query.band === undefined ? 'all' : query.band;
  if (!['all', ...BANDS.map((b) => b.key)].includes(band))
    fail('Choose one of the two odometer ranges or Both.');
  const finalized = query.finalized === undefined ? 'finalized' : query.finalized;
  if (!['finalized', 'all'].includes(finalized)) fail('Choose Finalized only or All job cards.');
  if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 150))
    fail('Search must be 150 characters or fewer.');
  const [year, m] = month.split('-').map(Number);
  return {
    month,
    band,
    finalized,
    search: (query.search || '').trim(),
    from: new Date(Date.UTC(year, m - 1, 1)),
    until: new Date(Date.UTC(year, m, 1)),
  };
}
function odometerBand(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return BANDS.find((b) => Number.isFinite(n) && n >= b.min && n <= b.max) || null;
}
async function loadRows(pool, filters) {
  const request = pool
    .request()
    .input('from', sql.DateTime, filters.from)
    .input('until', sql.DateTime, filters.until);
  const ranges = filters.band === 'all' ? BANDS : BANDS.filter((b) => b.key === filters.band);
  const where = [
    "t.CardCode='GR'",
    'j.JobCardDate>=@from',
    'j.JobCardDate<@until',
    '(' +
      ranges
        .map((b, i) => {
          request.input('min' + i, sql.Int, b.min).input('max' + i, sql.Int, b.max);
          return `(j.KiloMeter BETWEEN @min${i} AND @max${i})`;
        })
        .join(' OR ') +
      ')',
  ];
  if (filters.finalized === 'finalized') where.push('j.IsFinalized=1');
  if (filters.search) {
    request.input(
      'search',
      sql.NVarChar(304),
      '%' + filters.search.replace(/[~%_[\]]/g, '~$&') + '%',
    );
    where.push(`(c.endUserName LIKE @search ESCAPE '~' OR c.CNIC LIKE @search ESCAPE '~'
      OR p.PartyName LIKE @search ESCAPE '~' OR j.VehicleRegNo LIKE @search ESCAPE '~'
      OR j.ChasisNo LIKE @search ESCAPE '~' OR j.JobCardNo LIKE @search ESCAPE '~'
      OR j.DMSJobCardNo LIKE @search ESCAPE '~')`);
  }
  const result = await request.query(`SET NOCOUNT ON;
    SELECT j.JobCardId,j.JobCardNo,j.DMSJobCardNo,j.jobCode,
      CONVERT(varchar(10),j.JobCardDate,23) AS JobCardDate,j.IsFinalized,
      COALESCE(NULLIF(LTRIM(RTRIM(c.endUserName)),''),p.PartyName,'') CustomerName,c.PhoneNo,c.CNIC,
      j.VehicleRegNo,j.ChasisNo,j.EngineNo,j.VersionCode VehicleModel,j.KiloMeter Odometer,
      j.ServiceAdvisor,j.Remarks JobRemarks
    INTO #GRMonthlyOdometer FROM Addata_JobCardInfo j
    JOIN gen_JobCardType t ON t.JobCardTypeId=j.JobTypeId
    LEFT JOIN addata_CustomerInfo c ON c.ProfileID=j.EndUserID
    LEFT JOIN gen_PartiesInfo p ON p.PartyID=j.PartyID
    WHERE ${where.join(' AND ')};
    CREATE UNIQUE CLUSTERED INDEX IX_GRMonthlyOdometer ON #GRMonthlyOdometer(JobCardId);
    SELECT * FROM #GRMonthlyOdometer ORDER BY Odometer,JobCardDate,JobCardId;
    SELECT d.JobCardId,d.DetailId,
      COALESCE(NULLIF(LTRIM(RTRIM(d.Remarks)),''),i.ItenName,'Service description not recorded') Description,
      COALESCE(CONVERT(nvarchar(50),i.ItemNumber),i.ManualNumber) ServiceCode
    FROM Addata_JobCardInfoDetail d JOIN #GRMonthlyOdometer j ON j.JobCardId=d.JobCardId
    LEFT JOIN InventItems i ON i.ItemId=d.JobInfoId ORDER BY d.JobCardId,d.DetailId;
    SELECT d.JobCardId,d.SubletJobDetailID,COALESCE(NULLIF(LTRIM(RTRIM(d.Remarks)),''),'Sublet description not recorded') Description
    FROM Addata_JobCardInfoSubletJobDetail d JOIN #GRMonthlyOdometer j ON j.JobCardId=d.JobCardId
    ORDER BY d.JobCardId,d.SubletJobDetailID;
    SELECT d.JobCardId,d.StockIssueDetailID,i.ItenName ItemName,
      COALESCE(CONVERT(nvarchar(50),i.ItemNumber),i.ManualNumber) ItemNumber,d.IssueQuantity
    FROM data_StockIssuetoJobCardDetail d JOIN #GRMonthlyOdometer j ON j.JobCardId=d.JobCardId
    LEFT JOIN InventItems i ON i.ItemId=d.ItemId WHERE ISNULL(d.IssueQuantity,0)>0
    ORDER BY d.JobCardId,d.StockIssueDetailID;
    DROP TABLE #GRMonthlyOdometer;`);
  return assembleReport(result.recordsets, filters);
}
function assembleReport([headers = [], labour = [], sublet = [], parts = []], filters) {
  const bucket = (lines) => {
    const map = new Map();
    for (const line of lines) {
      if (!map.has(line.JobCardId)) map.set(line.JobCardId, []);
      map.get(line.JobCardId).push(line);
    }
    return map;
  };
  const jobs = bucket(labour),
    external = bucket(sublet),
    items = bucket(parts);
  const rows = headers.map((r) => ({
    ...r,
    Odometer: Number(r.Odometer),
    Band: odometerBand(r.Odometer)?.key,
    BandLabel: odometerBand(r.Odometer)?.label,
    Labour: jobs.get(r.JobCardId) || [],
    Sublet: external.get(r.JobCardId) || [],
    Parts: items.get(r.JobCardId) || [],
  }));
  const vehicleKey = (r) =>
    (r.ChasisNo || r.VehicleRegNo || 'job:' + r.JobCardId).trim().toUpperCase();
  return {
    month: filters.month,
    band: filters.band,
    finalized: filters.finalized,
    search: filters.search,
    rows,
    count: rows.length,
    vehicleCount: new Set(rows.map(vehicleKey)).size,
    groups: BANDS.map((b) => ({ ...b, jobCards: rows.filter((r) => r.Band === b.key).length })),
  };
}
module.exports = { BANDS, currentMonth, parseFilters, odometerBand, loadRows, assembleReport };
