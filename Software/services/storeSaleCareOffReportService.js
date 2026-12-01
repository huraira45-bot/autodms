const cents = (value) => Math.round(Number(value || 0) * 100);
function careOffIdentity(value) {
  const name = String(value || '')
    .trim()
    .replace(/\s+/g, ' ');
  return { key: name ? 'n:' + name.toLowerCase() : 'none:', name: name || 'Not specified' };
}
function parseFilters(query, now = new Date()) {
  const today = new Date(now.getTime() + 5 * 3600000).toISOString().slice(0, 10);
  const date = (value, fallback) => {
    const text = value === undefined || value === '' ? fallback : value;
    if (
      typeof text !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
      !Number.isFinite(Date.parse(text)) ||
      new Date(text).toISOString().slice(0, 10) !== text
    )
      throw Object.assign(new Error('Enter valid From and To dates.'), { status: 400 });
    return text;
  };
  const from = date(query.from, today.slice(0, 7) + '-01'),
    to = date(query.to, today);
  if (from > to)
    throw Object.assign(new Error('From date cannot be after To date.'), { status: 400 });
  for (const [key, max] of [
    ['search', 150],
    ['careOf', 402],
  ])
    if (query[key] !== undefined && (typeof query[key] !== 'string' || query[key].length > max))
      throw Object.assign(new Error('Invalid ' + key + ' filter.'), { status: 400 });
  return {
    from,
    to,
    until: new Date(Date.parse(to) + 86400000),
    search: (query.search || '').trim(),
    careOf: query.careOf || '',
  };
}
function summarizeSales(records, careOf = '') {
  const allRows = records.map((row) => {
    const care = careOffIdentity(row.CareOff);
    const gross = cents(row.TotalBillAmount),
      discount = cents(row.TotalDiscount);
    return {
      SaleID: row.SaleID,
      InvoiceNo: row.InvoiceNo,
      SaleDate: row.SaleDate?.toISOString().slice(0, 10),
      CareOfKey: care.key,
      CareOfName: care.name,
      Customer: row.CustomerName || row.PartyName || 'Walk-in',
      PaymentMode: row.PaymentMode || '',
      GrossParts: gross / 100,
      Discount: discount / 100,
      NetSales: (gross - discount) / 100,
      Tax: cents(row.TotalTaxAmount) / 100,
      Freight: cents(row.DeliveryExpense) / 100,
      Business: cents(row.NetPayable) / 100,
    };
  });
  const options = new Map(
    allRows.map((r) => [r.CareOfKey, { key: r.CareOfKey, name: r.CareOfName }]),
  );
  const rows = careOf ? allRows.filter((r) => r.CareOfKey === careOf) : allRows;
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.CareOfKey))
      groups.set(row.CareOfKey, {
        Key: row.CareOfKey,
        Name: row.CareOfName,
        Invoices: 0,
        NetSales: 0,
        Tax: 0,
        Freight: 0,
        Business: 0,
      });
    const group = groups.get(row.CareOfKey);
    group.Invoices++;
    for (const key of ['NetSales', 'Tax', 'Freight', 'Business']) group[key] += cents(row[key]);
  }
  const byCareOf = [...groups.values()]
    .map((g) => ({
      ...g,
      NetSales: g.NetSales / 100,
      Tax: g.Tax / 100,
      Freight: g.Freight / 100,
      Business: g.Business / 100,
      AverageInvoice: Math.round(g.Business / g.Invoices) / 100,
    }))
    .sort((a, b) => b.Business - a.Business || a.Name.localeCompare(b.Name));
  const totals = {
    invoices: rows.length,
    careOfNames: byCareOf.filter((g) => g.Key !== 'none:').length,
  };
  for (const key of ['NetSales', 'Tax', 'Freight', 'Business'])
    totals[key] = rows.reduce((sum, row) => sum + cents(row[key]), 0) / 100;
  return {
    rows,
    byCareOf,
    totals,
    careOfOptions: [...options.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}
module.exports = { careOffIdentity, parseFilters, summarizeSales };
