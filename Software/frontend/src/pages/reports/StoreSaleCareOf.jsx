import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Store } from 'lucide-react';
import ReportShell, { TH, TD, fmt, fmtInt } from './ReportShell';
import './StoreSaleCareOf.css';

const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const csv = (value) =>
  typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? "'" + value : (value ?? '');
const table = { width: '100%', borderCollapse: 'collapse', fontSize: 12 };
const button = {
  border: '1px solid #cbd5e1',
  borderRadius: 5,
  padding: '5px 9px',
  background: '#fff',
  color: '#334155',
  cursor: 'pointer',
};
const input = { padding: 7, border: '1px solid #cbd5e1', borderRadius: 5 };
function InvoiceDetails({ saleId, onClose }) {
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  const close = useRef(null);
  useEffect(() => {
    const abort = new AbortController();
    axios
      .get(`/api/reports/store-sale-care-of/invoices/${saleId}`, { signal: abort.signal })
      .then((r) => setData(r.data))
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.response?.data?.error || e.message);
      });
    close.current?.focus();
    return () => abort.abort();
  }, [saleId]);
  useEffect(() => {
    const escape = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [onClose]);
  return (
    <div
      className="store-care-of-modal no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="care-of-invoice-title"
        className="store-care-of-dialog"
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <h2 id="care-of-invoice-title">Store Sale {data?.invoice.InvoiceNo || ''}</h2>
          <button ref={close} style={button} onClick={onClose}>
            Close
          </button>
        </div>
        {error ? (
          <div className="erp-alert danger">{error}</div>
        ) : !data ? (
          <p>Loading invoice...</p>
        ) : (
          <>
            <p>
              <strong>{data.invoice.Customer}</strong> | {data.invoice.SaleDate} |{' '}
              {data.invoice.PaymentMode}
            </p>
            <p>
              Care Of: <strong>{data.invoice.CareOfName}</strong>
            </p>
            <div style={{ overflowX: 'auto' }}>
              <table style={table}>
                <thead>
                  <tr>
                    <TH>Part</TH>
                    <TH align="right">Quantity</TH>
                    <TH align="right">Rate</TH>
                    <TH align="right">Discount</TH>
                    <TH align="right">GST</TH>
                    <TH align="right">Line total</TH>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((r) => (
                    <tr key={r.SaleDetailID}>
                      <TD>
                        {r.PartCode}
                        <div>{r.PartName}</div>
                      </TD>
                      <TD align="right">{fmt(r.Quantity)}</TD>
                      <TD align="right">{fmt(r.SaleRate)}</TD>
                      <TD align="right">{fmt(r.DiscountAmount)}</TD>
                      <TD align="right">{fmt(r.TaxAmount)}</TD>
                      <TD align="right">{fmt(r.LineTotal)}</TD>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Net parts: <strong>{fmt(data.invoice.NetSales)}</strong> | GST:{' '}
              <strong>{fmt(data.invoice.Tax)}</strong> | Freight:{' '}
              <strong>{fmt(data.invoice.Freight)}</strong>
            </p>
            <p>
              Invoice total: <strong>PKR {fmt(data.invoice.Business)}</strong>
            </p>
          </>
        )}
      </section>
    </div>
  );
}
export default function StoreSaleCareOf() {
  const [saleId, setSaleId] = useState(null);
  const current = today();
  return (
    <>
      <ReportShell
        title="Store Sale Care Of"
        subtitle="Business introduced by each Care Of, with individual invoices. Finalized sales with posted vouchers, by invoice date."
        icon={Store}
        endpoint="store-sale-care-of"
        landscape
        defaultParams={{ from: current.slice(0, 4) + '-01-01', to: current }}
        printFilterSummary={(p) =>
          `${p.from} to ${p.to}${p.search ? ' | Search: ' + p.search : ''}${p.careOf ? ' | Selected Care Of only' : ''}`
        }
        controls={({ params, updateParam }) => (
          <>
            <label>
              From{' '}
              <input
                type="date"
                style={input}
                value={params.from || ''}
                onChange={(e) => updateParam('from', e.target.value)}
              />
            </label>
            <label>
              To{' '}
              <input
                type="date"
                style={input}
                value={params.to || ''}
                onChange={(e) => updateParam('to', e.target.value)}
              />
            </label>
            <input
              aria-label="Search Care Of, customer or invoice"
              style={{ ...input, minWidth: 260 }}
              placeholder="Care Of / customer / invoice number"
              value={params.search || ''}
              onChange={(e) => {
                updateParam('search', e.target.value);
                updateParam('careOf', undefined);
              }}
            />
            {(params.careOf || params.search) && (
              <button
                style={button}
                onClick={() => {
                  updateParam('careOf', undefined);
                  updateParam('search', undefined);
                }}
              >
                Show all Care Of
              </button>
            )}
          </>
        )}
        excelExport={(data) => ({
          filename: 'store-sale-care-of.csv',
          headers: [
            'Row type',
            'Care Of',
            'Invoice count',
            'Invoice',
            'Sale date',
            'Customer',
            'Payment mode',
            'Net parts sales',
            'GST',
            'Freight',
            'Invoiced business',
            'Average invoice',
          ],
          rows: [
            ...data.byCareOf.map((r) =>
              [
                'Care Of summary',
                r.Name,
                r.Invoices,
                '',
                '',
                '',
                '',
                r.NetSales,
                r.Tax,
                r.Freight,
                r.Business,
                r.AverageInvoice,
              ].map(csv),
            ),
            ...data.rows.map((r) =>
              [
                'Invoice',
                r.CareOfName,
                '',
                r.InvoiceNo,
                r.SaleDate,
                r.Customer,
                r.PaymentMode,
                r.NetSales,
                r.Tax,
                r.Freight,
                r.Business,
                '',
              ].map(csv),
            ),
          ],
        })}
      >
        {(data, { params, updateParam }) => (
          <>
            <div
              className="card store-care-of-totals"
              style={{ display: 'flex', flexWrap: 'wrap', gap: 20, padding: 14 }}
            >
              <span>
                Care Of names: <strong>{fmtInt(data.totals.careOfNames)}</strong>
              </span>
              <span>
                Invoices: <strong>{fmtInt(data.totals.invoices)}</strong>
              </span>
              <span>
                Invoiced business: <strong>PKR {fmt(data.totals.Business)}</strong>
              </span>
              <span>
                Net parts sales: <strong>{fmt(data.totals.NetSales)}</strong>
              </span>
              <span>
                GST: <strong>{fmt(data.totals.Tax)}</strong>
              </span>
              <span>
                Freight: <strong>{fmt(data.totals.Freight)}</strong>
              </span>
            </div>
            <p className="hint">
              Total business includes GST and freight; returns are not deducted. Names are grouped
              ignoring letter case and extra spaces. Missing Care Of appears as Not specified.
            </p>
            <div className="card store-care-of-report" style={{ overflowX: 'auto' }}>
              <h3 style={{ padding: '8px 12px' }}>Business by Care Of</h3>
              <table style={table}>
                <thead>
                  <tr>
                    <TH>Care Of</TH>
                    <TH align="right">Invoices</TH>
                    <TH align="right">Net parts sales</TH>
                    <TH align="right">GST</TH>
                    <TH align="right">Freight</TH>
                    <TH align="right">Invoiced business</TH>
                    <TH align="right">Average invoice</TH>
                    <th className="no-print">Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {!data.byCareOf.length && (
                    <tr>
                      <td colSpan={8} style={{ padding: 24 }}>
                        No finalized Store Sales match these filters.
                      </td>
                    </tr>
                  )}
                  {data.byCareOf.map((r) => (
                    <tr key={r.Key} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <TD bold>{r.Name}</TD>
                      <TD align="right">{fmtInt(r.Invoices)}</TD>
                      <TD align="right">{fmt(r.NetSales)}</TD>
                      <TD align="right">{fmt(r.Tax)}</TD>
                      <TD align="right">{fmt(r.Freight)}</TD>
                      <TD align="right" bold>
                        {fmt(r.Business)}
                      </TD>
                      <TD align="right">{fmt(r.AverageInvoice)}</TD>
                      <td className="no-print">
                        <button style={button} onClick={() => updateParam('careOf', r.Key)}>
                          View sales
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card store-care-of-report" style={{ overflowX: 'auto' }}>
              <h3 style={{ padding: '8px 12px' }}>
                Individual Store Sales
                {params.careOf
                  ? ' ? ' +
                    (data.careOfOptions.find((r) => r.key === params.careOf)?.name ||
                      'Selected Care Of')
                  : ''}
              </h3>
              <table style={table}>
                <thead>
                  <tr>
                    <TH>Invoice / date</TH>
                    <TH>Care Of</TH>
                    <TH>Customer</TH>
                    <TH>Payment mode</TH>
                    <TH align="right">Net parts sales</TH>
                    <TH align="right">GST</TH>
                    <TH align="right">Freight</TH>
                    <TH align="right">Invoice total</TH>
                    <th className="no-print">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {!data.rows.length && (
                    <tr>
                      <td colSpan={9} style={{ padding: 24 }}>
                        No invoices match these filters.
                      </td>
                    </tr>
                  )}
                  {data.rows.map((r) => (
                    <tr key={r.SaleID} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <TD>
                        {r.InvoiceNo}
                        <div>{r.SaleDate}</div>
                      </TD>
                      <TD>{r.CareOfName}</TD>
                      <TD>{r.Customer}</TD>
                      <TD>{r.PaymentMode}</TD>
                      <TD align="right">{fmt(r.NetSales)}</TD>
                      <TD align="right">{fmt(r.Tax)}</TD>
                      <TD align="right">{fmt(r.Freight)}</TD>
                      <TD align="right" bold>
                        {fmt(r.Business)}
                      </TD>
                      <td className="no-print">
                        <button style={button} onClick={() => setSaleId(r.SaleID)}>
                          View invoice
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </ReportShell>
      {saleId && <InvoiceDetails key={saleId} saleId={saleId} onClose={() => setSaleId(null)} />}
    </>
  );
}
