const { sql, getPool } = require('../config/db');
const { parseFilters, summarizeSales } = require('../services/storeSaleCareOffReportService');
const finalizedSale = `s.IsFinalized=1 AND EXISTS(SELECT 1 FROM data_FinanceVoucherInfo v
  WHERE v.SourceDocType IN('STORE_SALE','SI','SS') AND v.SourceDocID=s.SaleID
    AND v.Status='Posted' AND v.ReversesVoucherID IS NULL)`;
const header = `s.SaleID,s.InvoiceNo,s.SaleDate,s.CareOff,s.CustomerName,p.PartyName,s.PaymentMode,
  s.TotalBillAmount,s.TotalDiscount,s.TotalTaxAmount,s.DeliveryExpense,s.NetPayable`;
exports.report = async (req, res) => {
  try {
    const filter = parseFilters(req.query);
    const pool = await getPool();
    const request = pool
      .request()
      .input('from', sql.DateTime2, new Date(filter.from))
      .input('until', sql.DateTime2, filter.until);
    let search = '';
    if (filter.search) {
      request.input(
        'search',
        sql.NVarChar(452),
        '%' + filter.search.replace(/[[%_]/g, '[$&]') + '%',
      );
      search =
        ' AND (s.CareOff LIKE @search OR s.CustomerName LIKE @search OR p.PartyName LIKE @search OR s.InvoiceNo LIKE @search)';
    }
    const result = await request.query(`SELECT ${header} FROM data_StoreSaleInfo s
      LEFT JOIN gen_PartiesInfo p ON p.PartyID=s.PartyID
      WHERE ${finalizedSale} AND s.SaleDate>=@from AND s.SaleDate<@until ${search}
      ORDER BY s.SaleDate DESC,s.SaleID DESC`);
    res.json({
      ...summarizeSales(result.recordset, filter.careOf),
      from: filter.from,
      to: filter.to,
      basis:
        'Finalized Store Sales with a posted invoice voucher, by Store Sale date. Business is the saved invoice total including GST and freight. Returns are not deducted.',
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
};
exports.invoice = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647)
      return res.status(400).json({ error: 'Invalid Store Sale number.' });
    const pool = await getPool();
    const result = await pool.request().input('id', sql.Int, id).query(`
      SELECT ${header} FROM data_StoreSaleInfo s LEFT JOIN gen_PartiesInfo p ON p.PartyID=s.PartyID
      WHERE s.SaleID=@id AND ${finalizedSale};
      SELECT d.SaleDetailID,COALESCE(i.ManualNumber,CAST(i.ItemNumber AS NVARCHAR(50))) PartCode,i.ItenName PartName,
        d.Quantity,d.SaleRate,ISNULL(d.DiscountAmount,0) DiscountAmount,ISNULL(d.TaxAmount,0) TaxAmount,
        CAST(d.Quantity*d.SaleRate-ISNULL(d.DiscountAmount,0)+ISNULL(d.TaxAmount,0) AS DECIMAL(18,2)) LineTotal
      FROM data_StoreSaleDetail d LEFT JOIN InventItems i ON i.ItemId=d.ItemID
      WHERE d.SaleID=@id ORDER BY d.SaleDetailID;`);
    if (!result.recordsets[0].length)
      return res.status(404).json({ error: 'Finalized Store Sale not found.' });
    res.json({
      invoice: summarizeSales(result.recordsets[0]).rows[0],
      items: result.recordsets[1],
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
