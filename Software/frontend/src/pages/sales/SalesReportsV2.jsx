import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Loader2, BarChart3, Clock, TrendingUp, Scale } from 'lucide-react';
import { useFeedback } from '../../context/FeedbackContext';
import { useAuth } from '../../context/AuthContext';
import { ErpControlPanel } from '../../components/erp';
import CustomerVehicleBalances from '../reports/CustomerVehicleBalances';

const fmt = (n) => Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt  = (d) => d ? new Date(d).toLocaleDateString('en-PK') : '';

const todayISO = () => new Date().toISOString().slice(0, 10);
const monthStartISO = () => { const d = new Date(); d.setDate(1); return d.toISOString().slice(0, 10); };
const REPORT_TABS = [
    ['pipeline', 'Booking Pipeline', BarChart3, 'report:booking_pipeline'],
    ['miAging', 'Master Invoice Aging', Clock, 'report:master_invoice_aging'],
    ['incAging', 'Incentive Receivable Aging', TrendingUp, 'report:incentive_receivable_aging'],
    ['bvrRecon', 'Booking Account Reconciliation', Scale, 'report:booking_account_reconciliation'],
    ['customerBalances', 'Customer Balance Payments', Scale, 'report:booking_register'],
];

export default function SalesReportsV2() {
    const { notify } = useFeedback();
    const { hasModule, hasPermission, user } = useAuth();
    const individual=user?.groupId!==1&&user?.permissions?.includes('sales_individual_access');
    const [searchParams, setSearchParams] = useSearchParams();
    const allowedTabs = REPORT_TABS.filter(([, , , permission]) => individual ? hasPermission(permission==='report:booking_register'?'report:customer_balances':permission) : hasModule('sales_reports') || hasPermission(permission));
    const tab = String(allowedTabs.find(([key]) => key === searchParams.get('tab'))?.[0] || allowedTabs[0]?.[0] || '');
    const setTab = key => setSearchParams({ tab: key });
    const [from, setFrom] = useState(monthStartISO());
    const [to, setTo]     = useState(todayISO());
    const [pipeline, setPipeline] = useState(null);
    const [miAging, setMiAging]   = useState(null);
    const [incAging, setIncAging] = useState(null);
    const [bvrRecon, setBvrRecon] = useState(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        if (!tab || tab === 'customerBalances') return;
        setBusy(true);
        try {
            if (tab === 'pipeline') {
                const r = await axios.get('/api/reports/sales/booking-pipeline', { params: { from, to } });
                setPipeline(r.data);
            } else if (tab === 'miAging') {
                const r = await axios.get('/api/reports/sales/master-invoice-aging');
                setMiAging(r.data);
            } else if (tab === 'incAging') {
                const r = await axios.get('/api/reports/sales/incentive-receivable-aging');
                setIncAging(r.data);
            } else if (tab === 'bvrRecon') {
                const r = await axios.get('/api/reports/sales/booking-account-reconciliation');
                setBvrRecon(r.data);
            }
        } catch (err) { notify(err.response?.data?.error || err.message, 'error'); }
        setBusy(false);
    }, [tab, from, to, notify]);

    useEffect(() => { const timer=setTimeout(load,0); return()=>clearTimeout(timer); }, [load]);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <ErpControlPanel
                title={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><BarChart3 size={16} /> Sale Module Reports</span>}
                subtitle="Booking pipeline, aging and account reconciliation."
                actions={<Link className="btn" to="/module/sales-reports">All sale reports</Link>}
            />
            {!tab && <div className="card">You do not have permission to view these reports.</div>}
            <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
                {allowedTabs.map(([key,label,Icon]) => (
                    <button key={key} onClick={() => setTab(key)}
                        style={{ padding: '8px 14px', background: tab===key?'#1e40af':'#f1f5f9', color: tab===key?'white':'#475569', border:'none', borderRadius: 6, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Icon size={14} /> {label}
                    </button>
                ))}
            </div>

            {tab === 'customerBalances' && <CustomerVehicleBalances />}

            {tab === 'pipeline' && (
                <>
                    <div className="card" style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
                        <label>From <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={input} /></label>
                        <label>To <input type="date" value={to} onChange={e => setTo(e.target.value)} style={input} /></label>
                    </div>
                    {busy ? <Loader2 className="spin" /> : pipeline && (
                        <div className="card">
                            <h3 style={{ marginTop: 0 }}>Funnel — {dt(pipeline.from)} → {dt(pipeline.to)}</h3>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                {pipeline.stages.map((s, i) => {
                                    const max = pipeline.stages[0].count || 1;
                                    const width = Math.max(20, (s.count / max) * 100);
                                    return (
                                        <div key={s.stage} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                            <div style={{ width: 130, fontWeight: 600, color: '#475569' }}>{s.stage}</div>
                                            <div style={{ flex: 1, height: 28, background: '#f1f5f9', borderRadius: 4, position: 'relative' }}>
                                                <div style={{ width: `${width}%`, height: '100%', background: '#1e40af', borderRadius: 4 }} />
                                                <div style={{ position: 'absolute', top: 4, left: 8, color: 'white', fontWeight: 700, fontSize: '0.85rem' }}>{s.count}</div>
                                            </div>
                                            <div style={{ width: 100, textAlign: 'right', fontWeight: 600, color: s.conversion == null ? '#94a3b8' : s.conversion >= 50 ? '#15803d' : '#b45309' }}>
                                                {s.conversion != null ? `${s.conversion}%` : '—'}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            {pipeline.cancelled > 0 && (
                                <div style={{ marginTop: 14, padding: 10, background: '#fee2e2', color: '#991b1b', borderRadius: 6, fontSize: '0.85rem' }}>
                                    <strong>{pipeline.cancelled}</strong> bookings cancelled in this window (not part of the funnel above).
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {tab === 'miAging' && (
                busy ? <Loader2 className="spin" /> : miAging && (
                    <>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 16 }}>
                            {['0-7 days','8-14 days','15-30 days','30+ days'].map(b => (
                                <Tile key={b} label={b} value={miAging.buckets[b] || 0} color={b==='30+ days'?'#b91c1c':b==='15-30 days'?'#b45309':'#1e40af'} />
                            ))}
                        </div>
                        <div className="card">
                            <h3 style={{ marginTop: 0 }}>{miAging.total} bookings waiting for Master invoice</h3>
                            <table style={tbl}>
                                <thead><tr style={{ background: '#f1f5f9', textAlign: 'left' }}>
                                    <th style={th}>Booking</th>
                                    <th style={th}>Customer</th>
                                    <th style={th}>Variant</th>
                                    <th style={th}>Chassis</th>
                                    <th style={th}>Aging from</th>
                                    <th style={{...th, textAlign:'right'}}>Days</th>
                                    <th style={th}>Bucket</th>
                                </tr></thead>
                                <tbody>
                                    {miAging.rows.map(r => (
                                        <tr key={r.BookingID} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                            <td style={td}>{r.BookingNo}</td>
                                            <td style={td}>{r.PartyName || '—'}</td>
                                            <td style={td}>{r.VariantName || '—'}</td>
                                            <td style={{...td, fontFamily: 'monospace'}}>{r.AllocatedChasisNo || '—'}</td>
                                            <td style={{...td, color: '#64748b'}}>{dt(r.AllocatedAt)}{r.AllocationDateEstimated ? ' *' : ''}</td>
                                            <td style={{...td, textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: r.DaysSinceAlloc > 30 ? '#b91c1c' : '#1e40af'}}>{r.DaysSinceAlloc}</td>
                                            <td style={td}>{r.Bucket}</td>
                                        </tr>
                                    ))}
                                    {miAging.rows.length === 0 && <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Nothing waiting for Master invoice.</td></tr>}
                                </tbody>
                            </table>
                            <p className="hint">* Booking date used where an allocation history date is unavailable.</p>
                        </div>
                    </>
                )
            )}

            {tab === 'incAging' && (
                busy ? <Loader2 className="spin" /> : incAging && (
                    <>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 16 }}>
                            {['0-30 days','31-60 days','61-90 days','90+ days'].map(b => (
                                <Tile key={b} label={b} value={`PKR ${fmt(incAging.buckets[b] || 0)}`} color={b==='90+ days'?'#b91c1c':b==='61-90 days'?'#b45309':'#1e40af'} />
                            ))}
                            <Tile label="Total Outstanding" value={`PKR ${fmt(incAging.total)}`} color="#7c3aed" />
                        </div>
                        <div className="card">
                            <h3 style={{ marginTop: 0 }}>{incAging.rows.length} open Master incentive accruals</h3>
                            <table style={tbl}>
                                <thead><tr style={{ background: '#f1f5f9', textAlign: 'left' }}>
                                    <th style={th}>Accrual</th>
                                    <th style={th}>Booking</th>
                                    <th style={th}>Category</th>
                                    <th style={th}>Chassis</th>
                                    <th style={th}>Accrued</th>
                                    <th style={{...th, textAlign:'right'}}>Outstanding</th>
                                    <th style={{...th, textAlign:'right'}}>Days</th>
                                    <th style={th}>Bucket</th>
                                </tr></thead>
                                <tbody>
                                    {incAging.rows.map(r => (
                                        <tr key={r.AccrualID} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                            <td style={td}>#{r.AccrualID}</td>
                                            <td style={td}>{r.BookingNo || '—'}</td>
                                            <td style={td}>{r.IncentiveCategory}</td>
                                            <td style={{...td, fontFamily: 'monospace'}}>{r.ChasisNo || '—'}</td>
                                            <td style={{...td, color: '#64748b'}}>{dt(r.AccruedAt)}</td>
                                            <td style={{...td, textAlign: 'right', fontFamily: 'monospace', fontWeight: 700}}>PKR {fmt(r.Outstanding)}</td>
                                            <td style={{...td, textAlign: 'right', color: r.DaysSinceAccrued > 90 ? '#b91c1c' : '#1e40af'}}>{r.DaysSinceAccrued}</td>
                                            <td style={td}>{r.Bucket}</td>
                                        </tr>
                                    ))}
                                    {incAging.rows.length === 0 && <tr><td colSpan={8} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>No open Master incentives.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                    </>
                )
            )}
            {tab === 'bvrRecon' && (
                busy ? <Loader2 className="spin" /> : bvrRecon && (
                    <>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 16 }}>
                            <Tile label="Sum of Pending Bookings" value={`PKR ${fmt(bvrRecon.sumOfBookings)}`} color="#1e40af" />
                            <Tile label="GL Account Balance" value={`PKR ${fmt(bvrRecon.glBalance)}`} color="#1e40af" />
                            <Tile label="Difference" value={`PKR ${fmt(bvrRecon.difference)}`} color={bvrRecon.reconciled ? '#15803d' : '#b91c1c'} />
                        </div>
                        {!bvrRecon.reconciled && (
                            <div style={{ marginBottom: 16, padding: 10, background: '#fee2e2', color: '#991b1b', borderRadius: 6, fontSize: '0.85rem' }}>
                                Doesn't reconcile — PKR {fmt(Math.abs(bvrRecon.difference))} on the GL account isn't explained by any currently pending-delivery booking below. Check for a delivered booking that didn't settle to zero, or a posting with no BookingID tag.
                            </div>
                        )}
                        <div className="card">
                            <h3 style={{ marginTop: 0 }}>{bvrRecon.rows.length} bookings pending delivery</h3>
                            <p style={{ marginTop: -8, color: '#64748b', fontSize: '0.82rem' }}>
                                Booking Variant Receivable — Dr'd when we pay Master for an allocated chassis, Cr'd back to zero at delivery. A nonzero balance here means Master's been paid but the vehicle hasn't been delivered yet.
                            </p>
                            <table style={tbl}>
                                <thead><tr style={{ background: '#f1f5f9', textAlign: 'left' }}>
                                    <th style={th}>Booking</th>
                                    <th style={th}>Status</th>
                                    <th style={th}>Customer</th>
                                    <th style={th}>Chassis</th>
                                    <th style={{...th, textAlign:'right'}}>Paid to Master</th>
                                    <th style={{...th, textAlign:'right'}}>Settled at Delivery</th>
                                    <th style={{...th, textAlign:'right'}}>Outstanding</th>
                                </tr></thead>
                                <tbody>
                                    {bvrRecon.rows.map(r => (
                                        <tr key={r.BookingID} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                            <td style={td}>{r.BookingNo}</td>
                                            <td style={td}>{r.Status}</td>
                                            <td style={td}>{r.PartyName || '—'}</td>
                                            <td style={{...td, fontFamily: 'monospace'}}>{r.ChasisNo || '—'}</td>
                                            <td style={{...td, textAlign: 'right', fontFamily: 'monospace'}}>{fmt(r.PaidToMaster)}</td>
                                            <td style={{...td, textAlign: 'right', fontFamily: 'monospace'}}>{fmt(r.SettledAtDelivery)}</td>
                                            <td style={{...td, textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: r.Outstanding > 0 ? '#1e40af' : '#94a3b8'}}>{fmt(r.Outstanding)}</td>
                                        </tr>
                                    ))}
                                    {bvrRecon.rows.length === 0 && <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>No bookings pending delivery.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                    </>
                )
            )}
            <style>{`.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        </div>
    );
}

function Tile({ label, value, color }) {
    return (
        <div className="card" style={{ padding: 12, borderLeft: `4px solid ${color}` }}>
            <div style={{ fontSize: '0.72rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#0f172a' }}>{value}</div>
        </div>
    );
}

const tbl = { width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' };
const th  = { padding: 8, fontWeight: 600, fontSize: '0.74rem', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.4 };
const td  = { padding: 8 };
const input = { padding: 6, border: '1px solid #cbd5e1', borderRadius: 6, marginLeft: 6 };
