import React from 'react';
import './VehicleInventoryPrint.css';
import { Link } from 'react-router-dom';
import { ClipboardList, Truck, TrendingUp, Wallet } from 'lucide-react';
import VehicleStockStatusFilter, { stockStatusLabel } from './VehicleStockStatusFilter';
import VehicleStockTypeFilter, { stockTypeLabel } from './VehicleStockTypeFilter';
import ReportShell, { TH, TD, fmt, fmtInt, todayISO, PeriodControls } from './ReportShell';

const inventoryStatusLabel = value => value === 'AtDealer' ? 'At Dealership' : value;
const inventoryCsv = value => /^[=+\-@\t\r]/.test(String(value || '')) ? `'${value}` : value ?? '';

const firstOfMonthISO = () => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
};

// =====================================================================
// Booking Register
// =====================================================================
export function BookingRegister() {
    return <BookingRegisterView />;
}
export function CancelledBookingRegister() {
    return <BookingRegisterView cancelled />;
}
function BookingRegisterView({ cancelled = false }) {
    return (
        <ReportShell
            title={cancelled ? 'Cancelled Booking Register' : 'Booking Register'}
            subtitle={cancelled
                ? 'Cancelled bookings created in the selected period, with cancellation date and reason. Recorded payments are not a refund calculation.'
                : 'Bookings created in the selected period, excluding cancelled bookings — paid vs. outstanding.'}
            icon={ClipboardList}
            endpoint={cancelled ? 'sales/cancelled-booking-register' : 'sales/booking-register'}
            defaultParams={{ from: firstOfMonthISO(), to: todayISO() }}
            printFilterSummary={params => [`From ${params.from || 'any date'}`, `To ${params.to || 'any date'}`, params.search && `Search: ${params.search}`].filter(Boolean).join(' | ')}
            controls={props => <>
                <PeriodControls {...props} />
                <input type="search" aria-label="Search booking register" placeholder="Booking / DMS booking number / customer"
                    value={props.params.search || ''} onChange={event => props.updateParam('search', event.target.value || undefined)}
                    style={{ padding: 7, border: '1px solid #cbd5e1', borderRadius: 5, minWidth: 280 }} />
                {props.params.search && <button type="button" className="erp-btn" onClick={() => props.updateParam('search', undefined)}>Clear search</button>}
                <Link className="erp-btn" to={cancelled ? '/reports/sales/booking-register' : '/reports/sales/cancelled-booking-register'}>
                    {cancelled ? 'Booking Register' : 'Cancelled Booking Register'}
                </Link>
            </>}
        >
            {(data) => (
                <>
                    <SummaryBar items={[
                        { label: 'Bookings',    value: fmtInt(data.totals.count) },
                        { label: 'Negotiated',  value: 'PKR ' + fmt(data.totals.negotiated) },
                        { label: 'Discount',    value: 'PKR ' + fmt(data.totals.discount) },
                        { label: 'Paid',        value: 'PKR ' + fmt(data.totals.paid) },
                        ...(!cancelled ? [{ label: 'Outstanding', value: 'PKR ' + fmt(data.totals.outstanding), strong: true }] : []),
                    ]} />
                    {Object.keys(data.totals.byStatus || {}).length > 0 && (
                        <div className="card" style={{ display: 'flex', gap: 14, padding: 10, flexWrap: 'wrap' }}>
                            {Object.entries(data.totals.byStatus).map(([s, n]) => (
                                <span key={s} style={{ background: '#f1f5f9', borderRadius: 4,
                                    padding: '4px 10px', fontSize: '0.78rem', color: '#475569' }}>
                                    {s}: <strong>{n}</strong>
                                </span>
                            ))}
                        </div>
                    )}
                    <div className="card" style={{ overflowX: 'auto' }}>
                        <table style={tableStyle}>
                            <thead>
                                <tr style={trHeader}>
                                    <TH>Booking #</TH><TH>DMS booking number</TH><TH>Date</TH><TH>Customer</TH><TH>Vehicle</TH>
                                    <TH>Executive</TH><TH>Status</TH>
                                    {cancelled && <><TH>Cancelled on</TH><TH>Cancellation reason</TH></>}
                                    <TH align="right">Negotiated</TH><TH align="right">Discount</TH>
                                    <TH align="right">{cancelled ? 'Paid (booking)' : 'Paid'}</TH>{!cancelled && <TH align="right">Outstanding</TH>}
                                </tr>
                            </thead>
                            <tbody>
                                {data.rows.length === 0 && <Empty cols={cancelled ? 12 : 11}>No {cancelled ? 'cancelled ' : ''}bookings in this period.</Empty>}
                                {data.rows.map((r, i) => (
                                    <tr key={i} style={trBody}>
                                        <TD mono><Link to={`/sales/bookings/${r.BookingID}`}><strong>{r.BookingNo}</strong></Link></TD>
                                        <TD mono>{r.DMSBookingNumber || '—'}</TD>
                                        <TD>{r.BookedOn}</TD>
                                        <TD>{r.CustomerName}</TD>
                                        <TD>{r.Vehicle}</TD>
                                        <TD>{r.ExecutiveName}</TD>
                                        <TD><StatusPill v={r.Status} /></TD>
                                        {cancelled && <><TD>{r.CancelledAt || '—'}</TD><TD>{r.CancellationReason || '—'}</TD></>}
                                        <TD align="right" mono>{fmt(r.Negotiated)}</TD>
                                        <TD align="right" mono color={r.Discount > 0 ? '#a16207' : undefined}>{fmt(r.Discount)}</TD>
                                        <TD align="right" mono color="#15803d">{fmt(r.Paid)}</TD>
                                        {!cancelled && <TD align="right" mono color={r.Outstanding > 0 ? '#b91c1c' : undefined} bold>{fmt(r.Outstanding)}</TD>}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </ReportShell>
    );
}

// =====================================================================
// Vehicle Inventory
// =====================================================================
export function VehicleInventory() {
    return (
        <ReportShell
            title="Vehicle Inventory"
            subtitle="In stock means not delivered, including booked and allocated vehicles. Returned vehicles are excluded."
            icon={Truck}
            endpoint="sales/vehicle-inventory"
            superWide
            excelExport={data => ({
                filename: 'vehicle-inventory.csv',
                headers: ['Chassis', 'Brand', 'Model', 'Variant', 'Color', 'Status', 'Stock type', 'In Transit Date', 'At Dealership Date', 'Delivered Date', 'Standard Price', 'Days in Stock'],
                rows: data.rows.map(r => [r.ChasisNo, r.Brand, r.Model, r.Variant, r.Color, inventoryStatusLabel(r.StockPosition || r.Status), stockTypeLabel(r.AllocationType), r.InTransitAt || '', r.ReceivedAt || '', r.DeliveredAt || '', r.StandardPrice, r.DaysInStock ?? ''].map(inventoryCsv)),
            })}
            defaultParams={{ inStockOnly: '1' }}
            printFilterSummary={params => [stockStatusLabel(params.stockStatus), params.allocationType && stockTypeLabel(params.allocationType), params.inStockOnly === '1' && 'In stock only (not delivered)'].filter(Boolean).join(' | ')}
            controls={({ params, updateParam }) => <><VehicleStockStatusFilter params={params} updateParam={updateParam} /><VehicleStockTypeFilter params={params} updateParam={updateParam} /><label>
                <input type="checkbox" checked={params.inStockOnly === '1'} onChange={event => updateParam('inStockOnly', event.target.checked ? '1' : undefined)} /> In stock only (not delivered)
            </label></>}
        >
            {(data) => (
                <>
                    <p className="hint">Dates show recorded movements; a dash means the date was not recorded. Average Aging excludes vehicles without an In Transit Date. Clear In stock only to include delivered vehicles.</p>
                    <SummaryBar items={[
                        { label: 'Total vehicles', value: fmtInt(data.totals.total) },
                        { label: 'In stock',       value: fmtInt(data.totals.inStock) },
                        { label: 'Average Aging', value: data.totals.averageDaysInStock == null ? '—' : `${fmt(data.totals.averageDaysInStock)} days`, strong: true },
                        { label: 'Value in stock', value: 'PKR ' + fmt(data.totals.valueInStock), strong: true },
                    ]} />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <BreakdownCard title="By Status" data={Object.fromEntries(Object.entries(data.totals.byStatus).map(([key, count]) => [inventoryStatusLabel(key), count]))} />
                        <BreakdownCard title="By Model" data={data.totals.byModel} />
                    </div>
                    <div className="card vehicle-inventory-print" style={{ overflowX: 'auto' }}>
                        <table className="vehicle-inventory-table" style={tableStyle}>
                            <colgroup>
                                {['chassis', 'brand', 'model', 'variant', 'color', 'status', 'stock-type', 'date', 'date', 'date', 'price', 'days'].map((name, index) => <col key={index} className={`inventory-col-${name}`} />)}
                                <col className="inventory-col-remarks inventory-print-only" />
                            </colgroup>
                            <thead>
                                <tr style={trHeader}>
                                    <TH>Chassis</TH><TH>Brand</TH><TH>Model</TH><TH>Variant</TH>
                                    <TH>Color</TH>
                                    <TH>Status</TH><TH>Stock type</TH>
                                    <TH>In Transit Date</TH><TH>At Dealership Date</TH><TH>Delivered Date</TH>
                                    <TH align="right">Std Price</TH>
                                    <TH align="right">Days in Stock</TH>
                                    <th className="inventory-print-only">Remarks</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.rows.length === 0 && <Empty cols={13}>No vehicles match these filters.</Empty>}
                                {data.rows.map(r => (
                                    <tr key={r.ChasisNo} style={trBody}>
                                        <TD mono>{r.ChasisNo}</TD>
                                        <TD>{r.Brand}</TD>
                                        <TD mono>{r.Model}</TD>
                                        <TD>{r.Variant}</TD>
                                        <TD>{r.Color}</TD>
                                        <TD><StatusPill v={r.StockPosition || r.Status} />{r.Status === 'Allocated' && <div><small>Allocated — included in stock</small></div>}</TD><TD>{stockTypeLabel(r.AllocationType)}</TD>
                                        <TD>{r.InTransitAt || '—'}</TD><TD>{r.ReceivedAt || '—'}</TD><TD>{r.DeliveredAt || '—'}</TD>
                                        <TD align="right" mono>{fmt(r.StandardPrice)}</TD>
                                        <TD align="right" mono color={r.DaysInStock > 60 ? '#b91c1c' : '#475569'}>
                                            {r.DaysInStock ?? '—'}
                                        </TD>
                                        <td className="inventory-print-only inventory-remarks-cell"><div className="inventory-remarks-space" /></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </ReportShell>
    );
}

// =====================================================================
// Executive Performance
// =====================================================================
export function ExecutivePerformance() {
    return (
        <ReportShell
            title="Sales Executive Performance"
            subtitle="Per executive: bookings created, confirmed, cancelled, conversion %, revenue."
            icon={TrendingUp}
            endpoint="sales/executive-performance"
            defaultParams={{ from: firstOfMonthISO(), to: todayISO() }}
            controls={PeriodControls}
        >
            {(data) => (
                <>
                    <SummaryBar items={[
                        { label: 'Executives', value: fmtInt(data.totals.execs) },
                        { label: 'Bookings',   value: fmtInt(data.totals.bookings) },
                        { label: 'Confirmed',  value: fmtInt(data.totals.confirmed) },
                        { label: 'Cancelled',  value: fmtInt(data.totals.cancelled) },
                        { label: 'Negotiated', value: 'PKR ' + fmt(data.totals.negotiated) },
                        { label: 'Collected',  value: 'PKR ' + fmt(data.totals.collected), strong: true },
                    ]} />
                    <div className="card" style={{ overflowX: 'auto' }}>
                        <table style={tableStyle}>
                            <thead>
                                <tr style={trHeader}>
                                    <TH>Executive</TH>
                                    <TH align="right">Bookings</TH>
                                    <TH align="right">Confirmed</TH>
                                    <TH align="right">Cancelled</TH>
                                    <TH align="right">Conversion %</TH>
                                    <TH align="right">Negotiated</TH>
                                    <TH align="right">Collected</TH>
                                </tr>
                            </thead>
                            <tbody>
                                {data.rows.length === 0 && <Empty cols={7}>No sales-executive activity in this period.</Empty>}
                                {data.rows.map(r => (
                                    <tr key={r.ExeID || r.ExeName} style={trBody}>
                                        <TD>{r.ExeName}</TD>
                                        <TD align="right">{r.Bookings}</TD>
                                        <TD align="right" color="#15803d">{r.Confirmed}</TD>
                                        <TD align="right" color="#b91c1c">{r.Cancelled}</TD>
                                        <TD align="right" mono bold
                                            color={r.ConversionPct >= 50 ? '#15803d' : '#a16207'}>
                                            {fmt(r.ConversionPct)}%
                                        </TD>
                                        <TD align="right" mono>{fmt(r.NegotiatedRev)}</TD>
                                        <TD align="right" mono bold>{fmt(r.Collected)}</TD>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </ReportShell>
    );
}

// =====================================================================
// Customer Advances Aging
// =====================================================================
export function CustomerAdvancesAging() {
    return (
        <ReportShell
            title="Customer Advances Aging"
            subtitle="Outstanding booking deposits, aged in 30-day buckets."
            icon={Wallet}
            endpoint="sales/customer-advances-aging"
            defaultParams={{}}
            controls={() => null}
        >
            {(data) => (
                <>
                    <SummaryBar items={[
                        { label: 'Bookings', value: fmtInt(data.totals.bookings) },
                        { label: 'Total advance held', value: 'PKR ' + fmt(data.totals.paid), strong: true },
                    ]} />
                    {Object.keys(data.totals.byBucket || {}).length > 0 && (
                        <div className="card" style={{ display: 'flex', gap: 14, padding: 12, flexWrap: 'wrap' }}>
                            {['0-30', '31-60', '61-90', '90+'].map(b => {
                                const v = data.totals.byBucket[b];
                                if (!v) return null;
                                const colors = { '0-30': '#15803d', '31-60': '#a16207', '61-90': '#c2410c', '90+': '#b91c1c' };
                                return (
                                    <div key={b} style={{ flex: 1, minWidth: 130 }}>
                                        <div style={{ fontSize: '0.72rem', color: '#94a3b8', textTransform: 'uppercase' }}>{b} days</div>
                                        <div style={{ color: colors[b], fontWeight: 700, fontSize: '0.95rem' }}>
                                            PKR {fmt(v.amount)}
                                        </div>
                                        <div style={{ fontSize: '0.72rem', color: '#475569' }}>{v.count} bookings</div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    <div className="card" style={{ overflowX: 'auto' }}>
                        <table style={tableStyle}>
                            <thead>
                                <tr style={trHeader}>
                                    <TH>Booking #</TH><TH>Date</TH><TH>Customer</TH><TH>Vehicle</TH>
                                    <TH>Status</TH>
                                    <TH align="right">Negotiated</TH><TH align="right">Advance Paid</TH>
                                    <TH align="right">Age (days)</TH><TH>Bucket</TH>
                                </tr>
                            </thead>
                            <tbody>
                                {data.rows.length === 0 && <Empty cols={9}>No outstanding advances.</Empty>}
                                {data.rows.map((r, i) => (
                                    <tr key={i} style={trBody}>
                                        <TD mono>{r.BookingNo}</TD>
                                        <TD>{r.BookedOn}</TD>
                                        <TD>{r.Customer}</TD>
                                        <TD>{r.Vehicle}</TD>
                                        <TD><StatusPill v={r.Status} /></TD>
                                        <TD align="right" mono>{fmt(r.Negotiated)}</TD>
                                        <TD align="right" mono color="#15803d" bold>{fmt(r.Paid)}</TD>
                                        <TD align="right" mono color={r.AgeDays > 90 ? '#b91c1c' : '#475569'}>{r.AgeDays}</TD>
                                        <TD><BucketPill bucket={r.Bucket} /></TD>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </ReportShell>
    );
}

// =====================================================================
// Shared bits
// =====================================================================
const tableStyle = { width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' };
const trHeader   = { background: '#f8fafc', borderBottom: '2px solid #e2e8f0' };
const trBody     = { borderBottom: '1px solid #f1f5f9' };

function SummaryBar({ items }) {
    return (
        <div className="card report-summary-strip" style={{ display: 'flex', gap: 24, flexWrap: 'wrap', padding: 14 }}>
            {items.map(it => (
                <div key={it.label} className="rss-item">
                    <div className="rss-label" style={{ fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase' }}>{it.label}</div>
                    <div className="rss-value" style={{ fontWeight: it.strong ? 700 : 600, fontSize: it.strong ? '1.1rem' : '0.95rem',
                                  color: it.strong ? '#1e40af' : '#0f172a' }}>{it.value}</div>
                </div>
            ))}
        </div>
    );
}

function BreakdownCard({ title, data }) {
    const entries = Object.entries(data || {});
    if (!entries.length) return null;
    return (
        <div className="card" style={{ padding: 12 }}>
            <div style={{ fontWeight: 700, color: '#475569', marginBottom: 8, fontSize: '0.85rem' }}>{title}</div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {entries.sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                    <span key={k} style={{ background: '#f1f5f9', borderRadius: 4,
                        padding: '4px 10px', fontSize: '0.78rem', color: '#475569' }}>
                        {k}: <strong>{n}</strong>
                    </span>
                ))}
            </div>
        </div>
    );
}

function Empty({ cols, children }) {
    return (
        <tr>
            <td colSpan={cols} style={{ padding: 40, textAlign: 'center', color: '#94a3b8', fontStyle: 'italic' }}>
                {children}
            </td>
        </tr>
    );
}

function StatusPill({ v }) {
    const palette = {
        'Confirmed':     { bg: '#dcfce7', col: '#15803d' },
        'Delivered':     { bg: '#dcfce7', col: '#15803d' },
        'Closed':        { bg: '#dcfce7', col: '#15803d' },
        'PendingApproval': { bg: '#fef3c7', col: '#92400e' },
        'PendingPayment': { bg: '#fef3c7', col: '#92400e' },
        'Cancelled':     { bg: '#fee2e2', col: '#b91c1c' },
        'AtDealer':      { bg: '#dbeafe', col: '#1e40af' },
        'Allocated':     { bg: '#dbeafe', col: '#1e40af' },
    };
    const sty = palette[v] || { bg: '#f1f5f9', col: '#475569' };
    return (
        <span style={{ background: sty.bg, color: sty.col, padding: '2px 8px',
                       borderRadius: 99, fontSize: '0.72rem', fontWeight: 600 }}>{inventoryStatusLabel(v) || '—'}</span>
    );
}

function BucketPill({ bucket }) {
    const palette = {
        '0-30':  { bg: '#dcfce7', col: '#15803d' },
        '31-60': { bg: '#fef3c7', col: '#a16207' },
        '61-90': { bg: '#fed7aa', col: '#c2410c' },
        '90+':   { bg: '#fee2e2', col: '#b91c1c' },
    };
    const sty = palette[bucket] || { bg: '#f1f5f9', col: '#475569' };
    return (
        <span style={{ background: sty.bg, color: sty.col, padding: '2px 8px',
                       borderRadius: 99, fontSize: '0.72rem', fontWeight: 700 }}>{bucket}</span>
    );
}
