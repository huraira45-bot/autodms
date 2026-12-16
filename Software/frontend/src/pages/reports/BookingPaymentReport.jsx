import {TrackerInstallationDialog} from '../sales/TrackerInstallation';
import {useTrackerPermissions} from '../../context/useTrackerInstallationAccess';
import { useEffect, useState } from 'react';
import './BookingPaymentPrint.css';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Wallet } from 'lucide-react';
import ReportShell, { TH, TD, fmt } from './ReportShell';
import { formatDeliveryMonth } from '../../utils/deliveryMonth';

const control = { padding: 7, border: '1px solid #cbd5e1', borderRadius: 5, maxWidth: 220 };
const text = value => /^[=+\-@\t\r]/.test(String(value || '')) ? `'${value}` : (value || '');
const statusLabels = { complete: 'Complete', partial: 'Partial', unpaid: 'Unpaid', unpriced: 'Price not set', remaining: 'Balance remaining' };
function PaymentStatus({ value }) {
    const color = { complete: '#15803d', partial: '#b45309', unpaid: '#b91c1c', unpriced: '#64748b' }[value];
    return <span style={{ color, fontWeight: 600 }}>{statusLabels[value] || value}</span>;
}
function PaymentFilter({ title, value, onChange }) {
    return <label>{title} <select style={control} value={value || ''} onChange={e => onChange(e.target.value || undefined)}>
        <option value="">All payments</option>
        <option value="complete">Complete</option><option value="partial">Partial</option>
        <option value="unpaid">Unpaid</option><option value="remaining">Balance remaining (partial + unpaid)</option>
        <option value="unpriced">Price not set</option>
    </select></label>;
}

export default function BookingPaymentReport() {
    const installationPermissions=useTrackerPermissions();
    const [installation,setInstallation]=useState(null);
    const [reloadAfterInstallation,setReloadAfterInstallation]=useState(null);
    const [options, setOptions] = useState({ models: [], variants: [], salespeople: [] });
    const [optionsError, setOptionsError] = useState('');
    const [retry, setRetry] = useState(0);
    const [loadingOptions, setLoadingOptions] = useState(true);
    useEffect(() => {
        const abort = new AbortController();
        setLoadingOptions(true); setOptionsError('');
        axios.get('/api/reports/sales/booking-payments/options', { signal: abort.signal })
            .then(({ data }) => setOptions(data))
            .catch(error => { if (!abort.signal.aborted) setOptionsError(error.response?.data?.error || error.message); })
            .finally(() => { if (!abort.signal.aborted) setLoadingOptions(false); });
        return () => abort.abort();
    }, [retry]);

    const filterSummary = params => [
        params.from && `Booked from ${params.from}`, params.to && `to ${params.to}`,
        params.promisedMonth && `Promised month: ${formatDeliveryMonth(params.promisedMonth)}`,
        params.modelId && `Model: ${options.models.find(m => String(m.ModelID) === params.modelId)?.ModelName || params.modelId}`,
        params.variantId && `Variant: ${options.variants.find(v => String(v.VariantID) === params.variantId)?.VariantName || params.variantId}`,
        params.salespersonId && `Salesperson: ${options.salespeople.find(s => String(s.SalespersonID) === params.salespersonId)?.SalespersonName || params.salespersonId}`,
        params.customerPayment && `Customer: ${statusLabels[params.customerPayment]}`,
        params.masterPayment && `Master: ${statusLabels[params.masterPayment]}`,
        params.search && `Search: ${params.search}`,
    ].filter(Boolean).join(' | ') || 'All non-cancelled bookings; current payment position';

    return <>
        {optionsError && <div className="erp-alert danger no-print">Cannot load booking filters: {optionsError} <button type="button" className="erp-btn" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
        <ReportShell title="Booking Payment Status" icon={Wallet} endpoint="sales/booking-payments" defaultParams={{}} superWide
            subtitle="Filter by promised month, model, variant, salesperson and customer / Master payment status. Current vehicle amounts, excluding premium and cancelled bookings."
            printFilterSummary={filterSummary}
            controls={({ params, updateParam }) => <>
                <Link className="erp-btn" to="/module/sales-reports">All sale reports</Link>
                <label>Booking from <input type="date" style={control} value={params.from || ''} onChange={e => updateParam('from', e.target.value || undefined)} /></label>
                <label>To <input type="date" style={control} value={params.to || ''} onChange={e => updateParam('to', e.target.value || undefined)} /></label>
                <label>Promised month <input aria-label="Promised month" type="month" style={control} value={params.promisedMonth || ''} onChange={e => updateParam('promisedMonth', e.target.value || undefined)} /></label>
                <label>Model <select disabled={loadingOptions} style={control} value={params.modelId || ''} onChange={e => { updateParam('modelId', e.target.value || undefined); updateParam('variantId', undefined); }}>
                    <option value="">All models</option>
                    {options.models.map(m => <option key={m.ModelID} value={m.ModelID}>{m.ModelName || `Model #${m.ModelID}`}</option>)}
                </select></label>
                <label>Variant <select disabled={loadingOptions} style={control} value={params.variantId || ''} onChange={e => updateParam('variantId', e.target.value || undefined)}>
                    <option value="">All variants</option>
                    {options.variants.filter(v => !params.modelId || String(v.ModelID) === params.modelId).map(v => <option key={v.VariantID} value={v.VariantID}>{v.VariantName || `Variant #${v.VariantID}`}</option>)}
                </select></label>
                <label>Salesperson <select disabled={loadingOptions} style={control} value={params.salespersonId || ''} onChange={e => updateParam('salespersonId', e.target.value || undefined)}>
                    <option value="">All salespeople</option>
                    {options.salespeople.map(s => <option key={s.SalespersonID} value={s.SalespersonID}>{s.SalespersonName || `Employee #${s.SalespersonID}`}</option>)}
                </select></label>
                <PaymentFilter title="Customer payment" value={params.customerPayment} onChange={value => updateParam('customerPayment', value)} />
                <PaymentFilter title="Master payment" value={params.masterPayment} onChange={value => updateParam('masterPayment', value)} />
                <input aria-label="Search bookings" placeholder="Booking / DMS booking number / customer / phone / chassis" style={control} value={params.search || ''} onChange={e => updateParam('search', e.target.value || undefined)} />
                <button type="button" className="erp-btn" onClick={() => ['from', 'to', 'promisedMonth', 'modelId', 'variantId', 'salespersonId', 'customerPayment', 'masterPayment', 'search'].forEach(key => updateParam(key, undefined))}>Clear filters</button>
            </>}
            excelExport={data => ({ filename: 'booking-payment-status.csv',
                headers: ['Booking', 'DMS booking number', 'Booking date', 'Promised month', 'Customer', 'Phone', 'Model', 'Variant', 'Chassis', 'Salesperson', 'Booking status', 'Historical', 'Vehicle price', 'Customer paid / settled', 'Customer balance', 'Customer overpaid', 'Customer payment status', 'Master due', 'Master paid / approved', 'Master balance', 'Master overpaid', 'Master payment status', 'Master posted remittances', 'Historical Master approved', 'Historical approval used', 'Customer recorded receipts', 'Customer historical settlement', 'Master historical settlement', 'Settlement confirmed by', 'Settlement confirmed at', 'Insurance', 'Registration', 'Tracker', 'Tracker installation', 'Tracker company', 'Installer name', 'Installation date', 'Installation mobile'],
                rows: data.rows.map(r => [
                    ...[r.BookingNo, r.DMSBookingNumber, r.BookingDate, r.PromisedDeliveryMonth, r.CustomerName, r.Phone, r.ModelName, r.VariantName, r.ChasisNo, r.SalespersonName, r.Status, r.IsHistorical ? 'Yes' : 'No'].map(text),
                    r.VehiclePrice, r.VehiclePaid, r.CustomerRemaining, r.CustomerOverpaid, statusLabels[r.CustomerPaymentStatus],
                    r.MasterDue, r.MasterPaid, r.MasterRemaining, r.MasterOverpaid, statusLabels[r.MasterPaymentStatus], r.MasterLedgerRemitted, r.HistoricalMasterApprovedAmount, r.MasterApprovalUsed ? 'Yes' : 'No', r.CustomerRecordedPaid, r.CustomerSettlementApproved, r.MasterSettlementApproved, text(r.SettlementConfirmedBy), text(r.SettlementConfirmedAt),r.InsuranceDone?'Done':'Not done',r.RegistrationDone?'Done':'Not done',r.TrackerDone?'Done':'Not done',r.TrackerInstalled?'Installed':'Not installed',text(r.TrackerCompany),text(r.TrackerInstallerName),text(r.TrackerInstalledOn),text(r.TrackerMobileNumber),
                ]),
            })}>
            {(data,{reload}) => <>
                <div className="card booking-payments-summary" style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
                    <span>Bookings: <strong>{data.totals.count}</strong></span>
                    <span>Vehicle price: <strong>{fmt(data.totals.VehiclePrice)}</strong></span>
                    <span>Customer received: <strong>{fmt(data.totals.VehiclePaid)}</strong></span>
                    <span>Customer balance: <strong style={{ color: '#b45309' }}>{fmt(data.totals.CustomerRemaining)}</strong></span>
                    <span>Master due: <strong>{fmt(data.totals.MasterDue)}</strong></span>
                    <span>Master paid / approved: <strong>{fmt(data.totals.MasterPaid)}</strong></span>
                    <span>Master balance: <strong style={{ color: '#b45309' }}>{fmt(data.totals.MasterRemaining)}</strong></span>
                </div>
                <div className="card booking-payments-print" style={{ overflowX: 'auto' }}><table className="booking-payments-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <colgroup>{['booking', 'customer', 'vehicle', 'salesperson', 'amount', 'amount', 'amount', 'payment-status', 'amount', 'amount', 'amount', 'payment-status', 'service', 'service', 'service', 'installation'].map((name, index) => <col key={index} className={`payment-col-${name}`} />)}<col className="payment-col-remarks booking-payment-print-only" /><col className="booking-payment-actions" /></colgroup>
                    <thead><tr><TH>Booking / date</TH><TH>Customer</TH><TH>Model / variant</TH><TH>Salesperson</TH><TH align="right">Vehicle price</TH><TH align="right">Customer paid / settled</TH><TH align="right">Customer balance</TH><TH><span className="booking-payment-long-label">Customer payment</span><span className="booking-payment-short-label">Cust. status</span></TH><TH align="right">Master due</TH><TH align="right">Paid to Master</TH><TH align="right">Master balance</TH><TH><span className="booking-payment-long-label">Master payment</span><span className="booking-payment-short-label">Master status</span></TH><TH><span className="booking-payment-long-label">Insurance</span><span className="booking-payment-short-label">Insur.</span></TH><TH><span className="booking-payment-long-label">Registration</span><span className="booking-payment-short-label">Reg.</span></TH><TH>Tracker</TH><TH><span className="booking-payment-long-label">Tracker installation</span><span className="booking-payment-short-label">Installed</span></TH><th className="booking-payment-print-only">Remarks</th><th className="booking-payment-actions">Action</th></tr></thead>
                    <tbody>{!data.rows.length && <tr><td colSpan={18} style={{ padding: 24, textAlign: 'center' }}>No bookings match these filters.</td></tr>}
                        {data.rows.map(r => <tr key={r.BookingID} data-booking-id={r.BookingID} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <TD><Link to={`/sales/bookings/${r.BookingID}`}>{r.BookingNo}</Link><div><small>DMS: {r.DMSBookingNumber || '—'}</small></div><div>{r.BookingDate}</div><small>{r.Status}{r.IsHistorical ? ' | Historical' : ''}</small><div><small>Promised: {formatDeliveryMonth(r.PromisedDeliveryMonth)}</small></div></TD>
                            <TD>{r.CustomerName}<div>{r.Phone}</div></TD>
                            <TD>{r.ModelName}<div>{r.VariantName}</div><small>{r.ChasisNo || 'Not allocated'}</small></TD>
                            <TD>{r.SalespersonName || 'Unassigned'}</TD>
                            <TD align="right">{fmt(r.VehiclePrice)}</TD><TD align="right">{fmt(r.VehiclePaid)}{r.CustomerSettlementUsed && <div><small>Historical settlement *</small></div>}</TD>
                            <TD align="right" bold>{fmt(r.CustomerRemaining)}{r.CustomerOverpaid > 0 && <div><small>Excess: {fmt(r.CustomerOverpaid)}</small></div>}</TD>
                            <TD><PaymentStatus value={r.CustomerPaymentStatus} /></TD>
                            <TD align="right">{fmt(r.MasterDue)}</TD>
                            <TD align="right">{fmt(r.MasterPaid)}{r.MasterApprovalUsed && <div><small>Historical approval *</small></div>}{r.MasterSettlementUsed && <div><small>Historical settlement *</small></div>}</TD>
                            <TD align="right" bold>{fmt(r.MasterRemaining)}{r.MasterOverpaid > 0 && <div><small>Excess: {fmt(r.MasterOverpaid)}</small></div>}</TD>
                            <TD><PaymentStatus value={r.MasterPaymentStatus} /></TD>
                            <TD>{r.InsuranceDone?'Done':'Not done'}</TD><TD>{r.RegistrationDone?'Done':'Not done'}</TD><TD>{r.TrackerDone?'Done':'Not done'}</TD>
                            <TD><span style={{color:r.TrackerInstalled?'#15803d':'#64748b',fontWeight:600}}>{r.TrackerInstalled?'Installed':'Not installed'}</span>{r.TrackerInstalled&&<div><small>{r.TrackerInstalledOn}</small></div>}</TD>
                            <td className="booking-payment-print-only"><div className="payment-remarks-space" /></td>
                            <td className="booking-payment-actions">{(r.TrackerInstalled||installationPermissions.insert)&&<button className="erp-btn" onClick={()=>{setInstallation(r);setReloadAfterInstallation(()=>reload);}}>{r.TrackerInstalled?'Tracker details':'Tracker installation'}</button>}</td>
                        </tr>)}
                    </tbody>
                </table></div>
                <p className="booking-payments-notes" style={{ fontSize: 12, color: '#64748b' }}>Insurance, Registration and Tracker show Done only when the service BRV is Posted. Tracker installation is recorded separately. All amounts are PKR. Customer paid / settled uses recorded vehicle payments or explicit owner-confirmed historical settlement totals; premium is separate. Master due uses the agreed Master amount or applicable vehicle rate. Posted direct pay orders count; voided remittances are deducted. Delivery settlement entries do not remove amounts already sent. * Historical approvals count toward Master payment without posting a voucher; Excel lists those approvals and posted remittances separately. Owner-confirmed historical settlements can clear report balances without creating ledger vouchers; these rows are labelled Historical settlement, and Excel shows the recorded receipts, approved settlement totals and confirming user separately. Date filters select bookings; payment figures show their current position.</p>
            </>}
        </ReportShell>
        {installation&&<TrackerInstallationDialog booking={installation} onClose={()=>setInstallation(null)} onSaved={async()=>{setInstallation(null);await reloadAfterInstallation?.();}}/>}
    </>;
}
