import AppointmentBadge from '../components/AppointmentBadge';
/**
 * Credit Invoice — auto-print view for a finalized Job Card.
 * Layout mirrors the "credit invoice" sample the owner supplied 2026-07-02
 * (see docs at credit invoice.pdf). Data comes from:
 *   - /api/workshop/job-cards/:id/print-data (customer, vehicle, labour, parts, sublet, totals)
 *   - /api/workshop/job-cards/:id/insurance  (surveyor / claim / depreciation lines)
 *   - /api/workshop/job-cards/:id/invoice-data (resolved billing party and NTN)
 *   - /api/settings/business-profile        (letterhead + logo)
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import PrintBusinessHeader from '../components/PrintBusinessHeader';
import { invoicePart } from '../utils/jobInvoiceParts';
import { getBusinessProfile } from '../utils/businessProfile';
import { buildCreditInvoiceWord, buildCreditInvoiceExcel, downloadInvoiceFile } from '../utils/creditInvoiceOffice';

const fmt = (n) => Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const d   = (v) => v ? new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).replace(/ /g, '-') : '';

export default function CreditInvoicePrint() {
    const { id } = useParams();
    const [jc, setJc] = useState(null);
    const [ins, setIns] = useState(null);
    const [err, setErr] = useState(null);
    const [recipient, setRecipient] = useState(null);
    const [businessProfile, setBusinessProfile] = useState(null);
    const [exportBusy, setExportBusy] = useState(null);
    const [exportError, setExportError] = useState(null);

    useEffect(() => {
        // Blank the tab title before printing so browsers (Chrome, Edge)
        // don't stamp "Job Card — DealerDesk" at the top of every printed page.
        // A single space still shows something in the tab bar without
        // dumping meaningful text on the printout. URL/date headers are
        // separate; the user must uncheck "Headers and footers" in the
        // print dialog to hide those.
        const oldTitle = document.title;
        document.title = ' ';
        // Share the cached business profile with the header and Office exports.
        Promise.all([
            axios.get(`/api/workshop/job-cards/${id}/print-data`),
            axios.get(`/api/workshop/job-cards/${id}/insurance`).catch(() => ({ data: null })),
            axios.get(`/api/workshop/job-cards/${id}/invoice-data`),
            getBusinessProfile(),
        ])
        .then(([jcRes, insRes, invoiceRes, profile]) => {
            setJc(jcRes.data);
            setIns(insRes.data);
            setRecipient(invoiceRes.data.Recipient || null);
            setBusinessProfile(profile);
            if (new URLSearchParams(window.location.search).get('preview') !== '1') {
                setTimeout(() => window.print(), 500);
            }
        })
        .catch(e => setErr(e.response?.data?.error || e.message));
        return () => { document.title = oldTitle; };
    }, [id]);

    if (err) return <div style={{ padding: 40, color: '#b91c1c', fontFamily: 'Arial' }}>Cannot print: {err}</div>;
    if (!jc) return <div style={{ padding: 40, fontFamily: 'Arial' }}>Loading…</div>;

    // Split spares (Part) vs sublet — insurance-parts view has both mixed; the
    // classic PDF layout keeps them in separate tables.
    const insParts = (ins?.parts || []).filter(p => p.LineType === 'Part');
    const labourItems = jc.LabourItems || [];
    const subletItems = jc.SubletItems || [];

    // Totals (per the PDF's calc):
    //   Labour + Sublet without PST — sum of Price-Disc for labour + PayableAmount for sublet
    //   16% PST                     — sum of TaxAmount on labour lines + sublet lines
    //   Parts Without GST           — sum of parts amounts (raw)
    //   18% GST                     — sum of parts TaxAmount
    //   Depreciation                — sum of DepAmount from insurance grid (parts side)
    //   Total Payable by Party      = (Labour+Sublet) + PST + Parts + GST - Depreciation
    const labourNet = labourItems.reduce((s, l) => s + (Number(l.Price)||0) - (Number(l.DiscAmt)||0), 0);
    const sublet    = subletItems.reduce((s, x) => s + (Number(x.PayableAmount)||0), 0);
    const pst       = labourItems.reduce((s, l) => s + (Number(l.TaxAmount)||0), 0)
                    + subletItems.reduce((s, x) => s + (Number(x.TaxAmount)||0), 0);
    // Parts figures pulled from insurance view when available (accurate,
    // includes GST separately). Falls back to jc.PartsItems.
    const partsRows = (insParts.length ? insParts : (jc.PartsItems || [])).map(invoicePart);
    const partsGross = partsRows.reduce((s,p)=>s+p.GrossAmount,0);
    const partsDiscount = partsRows.reduce((s,p)=>s+p.DiscountAmount,0);
    const partsNet  = partsRows.reduce((s, p) => s + (Number(p.TotalAmount)||0), 0);
    const gst       = partsRows.reduce((s, p) => s + (Number(p.TaxAmount)||0), 0);
    // Prefer the Insurance tab's own authoritative totals (depreciation +
    // under-insurance + CV4 — everything that's the CUSTOMER's share, not
    // the insurer's) over a client-side recompute that only ever summed the
    // per-part depreciation and silently missed under-insurance/CV4. Falls
    // back to the old parts-only sum if the /insurance fetch failed.
    const partsDepOnly = partsRows.reduce((s, p) => s + (Number(p.DepAmount)||0), 0);
    const dep        = ins?.totals ? Number(ins.totals.customerShareTotal) || 0 : partsDepOnly;
    // Depreciation Received / Balance — owner report 2026-08-07: a customer
    // paid their depreciation share and it never showed anywhere on this
    // invoice. The payment itself was posted correctly (Receive Payment >
    // JC Insurance Depreciation); it just was never surfaced on the print.
    const depPaid    = ins?.totals ? Number(ins.totals.depreciationPaid) || 0 : 0;
    const depBalance = ins?.totals ? Number(ins.totals.depreciationBalance) || 0 : dep;
    const totalPayable = (labourNet + sublet) + pst + partsNet + gst - dep;

    // Party name — for credit sales, prefer the linked party's name; falls
    // back to CustomerName for walk-in workshops that shouldn't really have
    // a credit invoice but the operator triggered it anyway.
    const partyName = (recipient?.source !== 'CUSTOMER' && recipient?.name) || jc.PartyName || jc.CustomerName || '';

    const exportInvoice = async (format) => {
        setExportBusy(format); setExportError(null);
        try {
            const invoice = {
                business: businessProfile || {},
                metadata: [
                    ['Customer Name', jc.CustomerName || jc.endUserName || '', 'Claim No', ins?.header?.InsClaimNo || ''],
                    ['Address', jc.Address || jc.CustomerAddress || '', 'Date', d(jc.FinalizedAt || jc.JobCardDate || jc.CreatedAt)],
                    ['Mobile', jc.CustomerPhone || jc.PhoneNo || '', 'Invoice #', jc.JobCardNo || jc.jobCode || ''],
                    ['Party / Insurance', partyName || ins?.header?.CompanyName || '', 'Surveyor Company', ins?.header?.CompanyName || ''],
                    ['Party NTN', recipient?.ntn || '', 'Surveyor Name', ins?.header?.SurveyorName || ''],
                ],
                vehicleHeaders: ['Vehicle','Registration #','Engine #','KM','Chassis #','Color'],
                vehicle: [jc.VersionCode || '', jc.VehicleRegNo || '', jc.EngineNo || '',
                    {value:jc.Odometer || jc.KiloMeter || jc.KM || '',format:'quantity'}, jc.ChasisNo || jc.ChassisNo || '', jc.VehicleColor || ''],
                sections: [
                    {title:'Jobs',headers:['Job Description','Total Amount'],wordWidths:[8000,2400],
                        rows:labourItems.map(l=>[l.Remarks || l.WorkDescription || l.Description || '',
                            (Number(l.Price)||0)-(Number(l.DiscAmt)||0)])},
                    {title:'Sublet',headers:['Description','Qty','Total Amount'],wordWidths:[7000,1000,2400],
                        rows:subletItems.map(s=>[s.Remarks || s.Description || '',{value:1,format:'quantity'},Number(s.PayableAmount)||0])},
                    {title:'Spares',headers:['Item Number','Description','Qty','Rate','Discount','Amount with GST','Dep %','Dep Amount'],
                        wordWidths:[1100,2600,600,1000,1000,1600,700,1800],
                        rows:[...partsRows.map(p=>[String(p.ItemNumber || ''),p.ItemName || '',
                            {value:Number(p.Qty)||0,format:'quantity'},Number(p.Rate)||0,p.DiscountAmount,
                            (Number(p.TotalAmount)||0)+(Number(p.TaxAmount)||0),
                            {value:Number(p.DepreciationPct)||0,format:'quantity'},Number(p.DepAmount)||0]),
                            ...(partsRows.length?[['','Spares Total','','',partsDiscount,partsNet+gst,'',dep]]:[])]},
                ],
                totals: [
                    ['Labour + Sublet without PST', labourNet + sublet],
                    ['16% PST',pst], ...(partsDiscount>0?[['Parts Before Discount',partsGross],['Less: Parts Discount',-partsDiscount]]:[]), ['Parts Without GST',partsNet], ['18% GST',gst],
                    [dep>0?'Less: Depreciation':'Depreciation',-dep],
                    ...(dep>0&&depBalance>0.01?[['Depreciation Received',depPaid],['Depreciation Balance',depBalance]]:[]),
                    ['Total Payable by Party',totalPayable],
                ],
                signatures:['Manager Service/Bodypaint','Accounts Manager'],
            };
            let logo=null;
            if(format==='word' && businessProfile?.LogoPath) {
                try {
                    const response=await axios.get('/uploads/'+businessProfile.LogoPath,{responseType:'arraybuffer'});
                    const bytes=new Uint8Array(response.data);
                    if(bytes[0]===0x89 && bytes[1]===0x50 && bytes[2]===0x4E && bytes[3]===0x47) {
                        const dimensions=bytes.length>=24?new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength):null;
                        logo={bytes,extension:'png',contentType:'image/png',width:dimensions?.getUint32(16),height:dimensions?.getUint32(20)};
                    } else if(bytes[0]===0xFF && bytes[1]===0xD8 && bytes[2]===0xFF) {
                        logo={bytes,extension:'jpg',contentType:'image/jpeg'};
                    }
                } catch { /* Company text remains available when the optional logo cannot load. */ }
            }
            const number=String(jc.JobCardNo || jc.jobCode || id).replace(/[\\/:*?"<>|]/g,'_');
            const word=format==='word';
            const bytes=word?buildCreditInvoiceWord(invoice,logo):buildCreditInvoiceExcel(invoice);
            downloadInvoiceFile(bytes, `Credit-Invoice-${number}.${word?'docx':'xlsx'}`,
                word?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        } catch(e) { setExportError(e.message || 'Could not export this invoice.'); }
        finally { setExportBusy(null); }
    };


    return (
        <div className="ci">
            <AppointmentBadge appointment={jc.Appointment} />

            <div className="no-print" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginBottom:16}}>
                <button className="btn" type="button" onClick={()=>window.print()} disabled={!!exportBusy}>Print Invoice</button>
                <button className="btn" type="button" onClick={()=>exportInvoice('word')} disabled={!!exportBusy}>
                    {exportBusy==='word'?'Exporting...':'Export Word'}
                </button>
                <button className="btn" type="button" onClick={()=>exportInvoice('excel')} disabled={!!exportBusy}>
                    {exportBusy==='excel'?'Exporting...':'Export Excel'}
                </button>
                {exportError && <span role="alert" style={{color:'#b91c1c'}}>{exportError}</span>}
            </div>

            {/* Shared business header (owner ask 2026-07-04) — same letterhead
                across every printed document. The invoice-style layout below
                (customer block, item table, totals, signatures) is preserved. */}
            <PrintBusinessHeader docTitle="Credit Invoice" showOnScreen />

            {/* Customer + invoice block */}
            <table className="cust">
                <tbody>
                    <tr>
                        <td className="lbl w-14">Customer Name</td>
                        <td className="val">{jc.CustomerName || jc.endUserName || '—'}</td>
                        <td className="lbl w-10" rowSpan={1}>Claim No</td>
                        <td className="val w-20">{ins?.header?.InsClaimNo || '—'}</td>
                    </tr>
                    <tr>
                        <td className="lbl">Address</td>
                        <td className="val">{jc.Address || jc.CustomerAddress || '—'}</td>
                        <td className="lbl">Date:</td>
                        {/* Finalize date, not the JC's creation/receipt date
                            (owner ask 2026-08-06) -- a credit invoice should
                            read as of when the claim was actually finalized. */}
                        <td className="val">{d(jc.FinalizedAt || jc.JobCardDate || jc.CreatedAt)}</td>
                    </tr>
                    <tr>
                        <td className="lbl">Mobile</td>
                        {/* Was missing entirely -- Address's old rowSpan={2}
                            silently occupied this cell's slot instead
                            (owner report 2026-08-08). */}
                        <td className="val">{jc.CustomerPhone || jc.PhoneNo || '—'}</td>
                        <td className="lbl">Inv #</td>
                        <td className="val invno">{jc.JobCardNo || '—'}</td>
                    </tr>
                    <tr>
                        {/* Owner correction 2026-08-08: "Party / Insurance" is
                            the actual credit party the bill is owed by (the
                            JC's own linked Party -- an insurer like IGI is
                            set up as a real Party record), NOT the free-text
                            CompanyName field on the Insurance Details form
                            (which staff have been using for something else,
                            e.g. a broker/intermediary name). BILL shows that
                            free-text field instead -- was backwards.
                            NOTE: dropped the old `jc.Status === 'Credit'`
                            gate on partyName -- jc.Status is actually the
                            PaymentType field (Cash/Credit/POS/...), not a
                            reliable literal-string match, and it was
                            silently falling through to CompanyName even
                            when a real Party was linked. A linked party
                            should always win when present. */}
                        <td className="lbl">Party / Insurance</td>
                        <td className="val">{partyName || ins?.header?.CompanyName || '—'}</td>
                        {/* Owner ask 2026-08-08: "BILL" renamed to "Surveyor
                            Company" -- CompanyName is the surveying/
                            inspection firm (e.g. DOVE INTER PRICE), distinct
                            from SurveyorName below which is the individual
                            surveyor (e.g. QASER) -- relabeled that row to
                            "Surveyor Name" so the two don't collide. */}
                        <td className="lbl">Surveyor Company</td>
                        <td className="val">{ins?.header?.CompanyName || '—'}</td>
                    </tr>
                    <tr>
                        <td className="lbl">Party NTN</td>
                        <td className="val">{recipient?.ntn || '-'}</td>
                        <td className="lbl">&nbsp;</td>
                        <td className="val">&nbsp;</td>
                    </tr>
                    <tr>
                        <td className="lbl">Surveyor Name</td>
                        <td className="val">
                            {ins?.header?.SurveyorName
                                ? <>{ins.header.SurveyorName}</>
                                : '—'}
                        </td>
                        <td className="lbl">&nbsp;</td>
                        <td className="val credit-flag">Credit</td>
                    </tr>
                </tbody>
            </table>

            {/* Vehicle row */}
            <table className="veh">
                <thead>
                    <tr>
                        <th>Vehicle</th>
                        <th>Registration #</th>
                        <th>Engine #</th>
                        <th>KM</th>
                        <th>Chasis #</th>
                        <th>Colour</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td>{jc.VersionCode || '—'}</td>
                        <td>{jc.VehicleRegNo || '—'}</td>
                        <td>{jc.EngineNo || '—'}</td>
                        <td>{jc.Odometer || jc.KiloMeter || jc.KM || '—'}</td>
                        <td>{jc.ChasisNo || jc.ChassisNo || '—'}</td>
                        <td>{jc.VehicleColor?.trim() || 'Not recorded'}</td>
                    </tr>
                </tbody>
            </table>

            {/* Jobs */}
            <div className="sec-lbl">Jobs</div>
            <table className="lines">
                <thead>
                    <tr><th style={{ textAlign: 'left' }}>JobDescription</th><th style={{ width: '18%', textAlign: 'right' }}>Total Amount</th></tr>
                </thead>
                <tbody>
                    {labourItems.length === 0 && <tr><td colSpan={2} className="empty">—</td></tr>}
                    {labourItems.map((l, i) => (
                        <tr key={i}>
                            <td>{l.Remarks || l.WorkDescription || l.Description || '—'}</td>
                            <td style={{ textAlign: 'right' }}>{fmt((Number(l.Price)||0) - (Number(l.DiscAmt)||0))}</td>
                        </tr>
                    ))}
                </tbody>
            </table>

            {/* Sublet */}
            <div className="sec-lbl">Sublet</div>
            <table className="lines">
                <thead>
                    <tr>
                        <th style={{ textAlign: 'left' }}>Description</th>
                        <th style={{ width: '10%', textAlign: 'right' }}>Qty</th>
                        <th style={{ width: '18%', textAlign: 'right' }}>Total Amount</th>
                    </tr>
                </thead>
                <tbody>
                    {subletItems.length === 0 && <tr><td colSpan={3} className="empty">—</td></tr>}
                    {subletItems.map((s, i) => (
                        <tr key={i}>
                            <td>{s.Remarks || s.Description || '—'}</td>
                            <td style={{ textAlign: 'right' }}>1</td>
                            <td style={{ textAlign: 'right' }}>{fmt(s.PayableAmount)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>

            {/* Spares */}
            <div className="sec-lbl">Spares</div>
            <table className="lines spares">
                <thead>
                    <tr>
                        <th>Item Number</th>
                        <th>Description</th>
                        <th style={{ textAlign: 'right' }}>Qty</th>
                        <th style={{ textAlign: 'right' }}>Rate</th>
                        <th style={{ textAlign: 'right' }}>Discount</th>
                        <th style={{ textAlign: 'right' }}>Amnt with GST</th>
                        <th style={{ textAlign: 'right' }}>Dep %</th>
                        <th style={{ textAlign: 'right' }}>Dep Amount</th>
                    </tr>
                </thead>
                <tbody>
                    {partsRows.length === 0 && <tr><td colSpan={8} className="empty">—</td></tr>}
                    {partsRows.map((p, i) => {
                        const withGst = (Number(p.TotalAmount)||0) + (Number(p.TaxAmount)||0);
                        return (
                            <tr key={i}>
                                <td>{p.ItemNumber || '—'}</td>
                                <td>{p.ItemName || '—'}</td>
                                <td style={{ textAlign: 'right' }}>{Number(p.Qty)||0}</td>
                                <td style={{ textAlign: 'right' }}>{fmt(p.Rate)}</td>
                                <td style={{ textAlign: 'right' }}>{fmt(p.DiscountAmount)}</td>
                                <td style={{ textAlign: 'right' }}>{fmt(withGst)}</td>
                                <td style={{ textAlign: 'right' }}>{Number(p.DepreciationPct||0).toFixed(1)}</td>
                                <td style={{ textAlign: 'right' }}>{fmt(p.DepAmount)}</td>
                            </tr>
                        );
                    })}
                    {partsRows.length > 0 && (
                        <tr className="row-totals">
                            <td colSpan={4} />
                            <td style={{ textAlign: 'right' }}>{fmt(partsDiscount)}</td>
                            <td style={{ textAlign: 'right' }}>{fmt(partsRows.reduce((s, p) => s + (Number(p.TotalAmount)||0) + (Number(p.TaxAmount)||0), 0))}</td>
                            <td />
                            <td style={{ textAlign: 'right' }}>{fmt(dep)}</td>
                        </tr>
                    )}
                </tbody>
            </table>

            {/* Totals block */}
            <table className="tot">
                <tbody>
                    {(() => {
                        // Depreciation is a deduction — always labeled "Less:" and
                        // shown as a negative so it reads as a subtraction from the
                        // total, not another line item being added in (owner ask
                        // 2026-08-08). The Received/Balance breakdown only adds
                        // information when something is still outstanding; when
                        // fully received it was just repeating the same number
                        // twice plus a redundant zero, so it collapses to one line.
                        const stillOwing = dep > 0 && depBalance > 0.01;
                        const rowCount = 6 + (stillOwing ? 2 : 0) + (partsDiscount > 0 ? 2 : 0); // includes the Total row below
                        return (
                            <>
                                <tr>
                                    <td rowSpan={rowCount} className="tot-blank" />
                                    <td className="tot-lbl">Labour + Sublet without PST</td>
                                    <td className="tot-val">{fmt(labourNet + sublet)}</td>
                                </tr>
                                <tr><td className="tot-lbl">16% PST</td><td className="tot-val">{fmt(pst)}</td></tr>
                                {partsDiscount > 0 && <><tr><td className="tot-lbl">Parts Before Discount</td><td className="tot-val">{fmt(partsGross)}</td></tr><tr><td className="tot-lbl">Less: Parts Discount</td><td className="tot-val">({fmt(partsDiscount)})</td></tr></>}
                                <tr><td className="tot-lbl">Parts Without GST</td><td className="tot-val">{fmt(partsNet)}</td></tr>
                                <tr><td className="tot-lbl">18% GST</td><td className="tot-val">{fmt(gst)}</td></tr>
                                <tr><td className="tot-lbl">{dep > 0 ? 'Less: Depreciation' : 'Depreciation'}</td><td className="tot-val">{dep > 0 ? `(${fmt(dep)})` : fmt(dep)}</td></tr>
                                {stillOwing && (
                                    <>
                                        <tr><td className="tot-lbl">Depreciation Received</td><td className="tot-val">{fmt(depPaid)}</td></tr>
                                        <tr><td className="tot-lbl">Depreciation Balance</td><td className="tot-val">{fmt(depBalance)}</td></tr>
                                    </>
                                )}
                            </>
                        );
                    })()}
                    <tr><td className="tot-lbl b"><b>Total Payble by Party</b></td><td className="tot-val b"><b>{fmt(totalPayable)}</b></td></tr>
                </tbody>
            </table>

            {/* Signature block */}
            <div className="sigs">
                <div><b>Manager Service/Bodypaint</b></div>
                <div><b>Accounts Manager</b></div>
            </div>

            <style>{`
                @page { size: A4 portrait; margin: 0; }
                html, body { width: 210mm; margin: 0; background: #fff; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                .ci { font-family: Arial, sans-serif; font-size: 10pt; padding: 10mm 12mm; box-sizing: border-box; max-width: 210mm; }
                .head { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
                .logo-cell { width: 90px; vertical-align: top; padding: 2px; }
                .logo-fallback { width: 78px; height: 60px; border: 1px solid #666; display: flex; flex-direction: column; align-items: center; justify-content: center; }
                .logo-fallback .lf-symbol { font-size: 24px; }
                .logo-fallback .lf-label { font-size: 7px; text-align: center; }
                .cmp-cell { text-align: center; vertical-align: top; }
                .cmp-name { font-size: 16pt; font-weight: 800; }
                .cmp-addr, .cmp-phone { font-size: 9pt; margin-top: 1px; }
                .cmp-tax { font-size: 9pt; margin-top: 3px; }
                .cust { width: 100%; border-collapse: collapse; margin-top: 6px; }
                .cust td { border: 1px solid #333; padding: 2px 6px; font-size: 9.5pt; }
                .cust .lbl { background: #e8edf2; font-weight: 600; width: 15%; }
                .cust .val { }
                .cust .val.invno { color: #b91c1c; font-weight: 800; font-size: 12pt; }
                .cust .val.credit-flag { color: #b91c1c; font-weight: 800; font-size: 11pt; }
                .veh { width: 100%; border-collapse: collapse; margin-top: 6px; }
                .veh th, .veh td { border: 1px solid #333; padding: 2px 6px; font-size: 9.5pt; }
                .veh th { background: #e8edf2; }
                .sec-lbl { font-size: 8pt; color: #64748b; margin-top: 6px; }
                .lines { width: 100%; border-collapse: collapse; margin-top: 2px; }
                .lines th, .lines td { border: 1px solid #333; padding: 2px 6px; font-size: 9pt; }
                .lines th { background: #e8edf2; }
                .lines .empty { text-align: center; color: #94a3b8; }
                .spares th, .spares td { font-size: 9pt; }
                .row-totals td { background: #e8edf2; font-weight: 700; }
                .tot { width: 100%; border-collapse: collapse; margin-top: 4px; }
                .tot td { border: 1px solid #333; padding: 3px 8px; font-size: 9.5pt; }
                .tot .tot-blank { border: 1px solid #333; }
                .tot .tot-lbl { background: #e8edf2; width: 22%; font-weight: 600; }
                .tot .tot-val { width: 12%; text-align: right; }
                .tot .b { background: #dcfce7; }
                .sigs { display: flex; gap: 40px; margin-top: 12px; }
                .sigs > div { flex: 1; text-align: center; border-top: 1px solid #000; padding-top: 4px; font-size: 10pt; }
                @media print { .no-print { display: none !important; } }
            `}</style>
        </div>
    );
}
