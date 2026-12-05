import {useSalesAccess} from '../../context/useSalesAccess';
import VehicleFreightSlips from './VehicleFreightSlips';
import VehicleSwapDialog from './VehicleSwapDialog';
/**
 * Sales — Vehicle Inventory admin (per-VIN list).
 *
 * Receive (status flip): sales_master_settlement.
 * Allocate (link to a booking): handled from a separate "Allocation" page in Phase 3.
 *
 * Open-allocation vehicles auto-create their memo ledger row at creation time.
 */
import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { Truck, Plus, RefreshCw, Loader2, Search, Pencil, Trash2, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ErpControlPanel } from '../../components/erp';
import { useFeedback } from '../../context/FeedbackContext';
import {
    inputStyle, Field, Err, Actions, Shell, FlashMsg, Pill, Th, Td,
} from './VehicleModelsAdmin';

import SearchableSelect from '../../components/SearchableSelect';
import { fmtDT } from '../../utils/datetime';

const API = '/api';

const STATUS_STYLES = {
    AtMaster:  { bg: '#e2e8f0', col: '#475569' },
    InTransit: { bg: '#dbeafe', col: '#1e40af' },
    AtDealer:  { bg: '#fef3c7', col: '#92400e' },
    Allocated: { bg: '#fed7aa', col: '#9a3412' },
    Delivered: { bg: '#dcfce7', col: '#15803d' },
    Sold:      { bg: '#dcfce7', col: '#15803d' },
    Returned:  { bg: '#fee2e2', col: '#b91c1c' },
};

const STATUSES = ['AtMaster', 'InTransit', 'AtDealer', 'Allocated', 'Delivered', 'Returned'];

export default function VehicleInventoryAdmin() {
    const salesAccess=useSalesAccess('inventory');
    const { hasModule } = useAuth();
    const { confirm: confirmAction } = useFeedback();
    const canCreate = salesAccess.allows('insert', hasModule('sales_admin_settings') || hasModule('sales_master_settlement'));
    const canUpdate = salesAccess.allows('edit', hasModule('sales_admin_settings') || hasModule('sales_master_settlement'));
    const canDelete = salesAccess.allows('delete', hasModule('sales_admin_settings'));

    const [rows, setRows] = useState([]);
    const [variants, setVariants] = useState([]);
    const [loading, setLoading] = useState(false);
    const [statusFilter, setStatusFilter] = useState('');
    const [allocFilter, setAllocFilter] = useState('');
    const [variantFilter, setVariantFilter] = useState('');
    const [search, setSearch] = useState('');
    const [editItem, setEditItem] = useState(null);
    const [swapItem,setSwapItem]=useState(null);
    const [showCreate, setShowCreate] = useState(false);
    const [msg, setMsg] = useState(null);

    const flash = (kind, text) => { setMsg({ kind, text }); setTimeout(() => setMsg(null), 4000); };

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const params = {};
            if (statusFilter) params.status = statusFilter;
            if (allocFilter) params.allocationType = allocFilter;
            if (variantFilter) params.variantId = variantFilter;
            if (search) params.search = search;
            const [vr, varr] = await Promise.all([
                axios.get(`${API}/sales/vehicles`, { params }),
                axios.get(`${API}/sales/variants`, { params: { activeOnly: 1 } }),
            ]);
            setRows(vr.data);
            setVariants(varr.data);
        } catch (e) { flash('err', e.response?.data?.error || e.message); }
        setLoading(false);
    }, [statusFilter, allocFilter, variantFilter, search]);
    useEffect(() => { const timer = window.setTimeout(load, 0); return () => window.clearTimeout(timer); }, [load]);

    const remove = async (v) => {
        const ok = await confirmAction({
            title: 'Delete chassis record?',
            message: `Delete chassis ${v.ChasisNo}? This only works when it is not linked to a booking.`,
            confirmLabel: 'Delete',
            tone: 'danger'
        });
        if (!ok) return;
        try { await axios.delete(`${API}/sales/vehicles/${v.VehicleID}`); flash('ok', 'Deleted'); load(); }
        catch (e) { flash('err', e.response?.data?.error || e.message); }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <ErpControlPanel
                title="Vehicle Inventory"
                subtitle="Stock by chassis and variant. Issued gate passes mark vehicles Delivered and lock their records."
                actions={
                    <>
                        {canCreate && (
                            <button type="button" className="erp-btn erp-btn-primary" onClick={() => setShowCreate(true)}>
                                <Plus size={14} /> Receive Chassis
                            </button>
                        )}
                        <button type="button" className="erp-btn erp-btn-sm" onClick={load} disabled={loading}>
                            {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                        </button>
                    </>
                }
            />

            {msg && <FlashMsg msg={msg} />}

            <div className="card" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'white', padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: 8, height: 38, minWidth: 220 }}>
                    <Search size={16} />
                    <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Chassis / engine / color…" style={{ border: 'none', outline: 'none', flex: 1, fontSize: '0.875rem' }} />
                </div>
                <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: '0.875rem' }}>
                    <option value="">All statuses</option>
                    {STATUSES.map(s => <option key={s} value={s}>{s === 'AtDealer' ? 'AtDealer (including allocated)' : s}</option>)}
                </select>
                <select value={allocFilter} onChange={e => setAllocFilter(e.target.value)} style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: '0.875rem' }}>
                    <option value="">All allocation types</option>
                    <option value="Booked">Booked</option>
                    <option value="OpenAllocation">Open Allocation</option>
                </select>
                <select value={variantFilter} onChange={e => setVariantFilter(e.target.value)} style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: '0.875rem' }}>
                    <option value="">All variants</option>
                    {variants.map(v => <option key={v.VariantID} value={v.VariantID}>{v.VariantCode}</option>)}
                </select>
                <div style={{ marginLeft: 'auto', color: '#64748b', fontSize: '0.85rem' }}>{rows.length} vehicles</div>
            </div>

            <div className="card" style={{ overflowX: 'auto' }}>
                {rows.length === 0 ? (
                    <div style={{ padding: 32, textAlign: 'center', color: '#64748b' }}>
                        <Truck size={32} style={{ opacity: 0.4 }} />
                        <div style={{ marginTop: 8 }}>{loading ? 'Loading…' : 'No vehicles match.'}</div>
                    </div>
                ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                        <thead>
                            <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
                                <Th>Chassis</Th><Th>Engine</Th><Th>Variant</Th><Th>Color</Th>
                                <Th>Allocation</Th><Th>Status</Th><Th>Booking</Th>
                                <Th>Location</Th><Th>Actions</Th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(v => {
                                const st = STATUS_STYLES[v.Status] || STATUS_STYLES.AtMaster;
                                const locked = !!v.IsDeliveryLocked;
                                return (
                                    <tr key={v.VehicleID} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                        <Td mono color="#475569">{v.ChasisNo}</Td>
                                        <Td mono color="#64748b">{v.EngineNo}</Td>
                                        <Td><strong>{v.VariantCode}</strong><div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{v.VariantName}</div></Td>
                                        <Td>{v.Color || '—'}</Td>
                                        <Td><Pill bg={v.AllocationType === 'OpenAllocation' ? '#fef3c7' : '#dbeafe'} col={v.AllocationType === 'OpenAllocation' ? '#92400e' : '#1e40af'}>{v.AllocationType === 'OpenAllocation' ? 'OPEN' : 'BOOKED'}</Pill></Td>
                                        <Td><Pill bg={st.bg} col={st.col}>{locked ? 'Delivered' : v.Status === 'Allocated' ? (v.RecordedStockPosition || 'AtDealer') : v.Status}</Pill>{!locked && v.Status === 'Allocated' && <div><small>Allocated — included in stock</small></div>}</Td>
                                        <Td mono color="#1e40af">{v.CurrentBookingNo || '—'}</Td>
                                        <Td style={{ fontSize: '0.78rem' }}>{v.Location || '—'}</Td>
                                        <Td>
                                            <div style={{ display: 'flex', gap: 4 }}>
                                                {locked && <span title="Delivered vehicles cannot be edited or deleted" style={{ display: 'inline-flex', gap: 4, color: '#64748b' }}><Lock size={14} /> Locked</span>}
                                                {canUpdate && !locked && v.AllocationType==='OpenAllocation' && !v.CurrentBookingID && (v.RecordedStockPosition||v.Status)==='AtDealer' && <button className="erp-btn erp-btn-sm" onClick={()=>setSwapItem(v)}>Swapped</button>}
                                                {canUpdate && !locked && <button className="btn-icon" onClick={() => setEditItem(v)} title="Edit"><Pencil size={14} /></button>}
                                                {canDelete && !locked && <button className="btn-icon" onClick={() => remove(v)} title="Delete" style={{ color: '#b91c1c' }}><Trash2 size={14} /></button>}
                                            </div>
                                        </Td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>

            {swapItem && <VehicleSwapDialog item={swapItem} onClose={()=>setSwapItem(null)} onSaved={()=>{setSwapItem(null);flash('ok','Vehicle marked Swapped');load();}}/>}
            {(showCreate || editItem) && (
                <VehicleEditor item={editItem} variants={variants}
                    onClose={() => { setShowCreate(false); setEditItem(null); }}
                    onSaved={() => { setShowCreate(false); setEditItem(null); flash('ok', 'Saved'); load(); }} />
            )}
        </div>
    );
}

function VehicleEditor({ item, variants, onClose, onSaved }) {
    const isNew = !item;
    const [variantId, setVariantId] = useState(item?.VariantID || '');
    const [chasis, setChasis] = useState(item?.ChasisNo || '');
    const [engine, setEngine] = useState(item?.EngineNo || '');
    const [color, setColor] = useState(item?.Color || '');
    const [year, setYear] = useState(item?.ManufactureYear || new Date().getFullYear());
    const [allocType, setAllocType] = useState(item?.AllocationType || 'Booked');
    const [status, setStatus] = useState(item?.Status || 'InTransit');
    const [freightSlipId,setFreightSlipId]=useState(null);
    const [freightBusy,setFreightBusy]=useState(false);
    const [location, setLocation] = useState(item?.Location || '');
    const [actualMovementAt, setActualMovementAt] = useState('');
    const [bookingSearch, setBookingSearch] = useState('');
    const [bookingId, setBookingId] = useState('');
    const [bookingOptions, setBookingOptions] = useState([]);
    const [searchingBookings, setSearchingBookings] = useState(false);
    const [earlierTransitAt, setEarlierTransitAt] = useState('');
    const physicalStage = item?.RecordedStockPosition || item?.ReceiptStage || item?.Status || 'AtMaster';
    const nextStage = physicalStage === 'AtMaster' ? 'InTransit' : physicalStage === 'InTransit' ? 'AtDealer' : null;
    const movement = !isNew && status !== item.Status && status !== physicalStage;
    const needsEarlierTransit = movement && status === 'AtDealer' && !item.InTransitAt;
    const needsBooking = !isNew && allocType === 'Booked' && !item.CurrentBookingID;
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    const save = async () => {
        if (freightBusy || busy) return;
        setBusy(true); setErr(null);
        try {
            if (isNew) {
                await axios.post(`${API}/sales/vehicles`, {
                    VariantID: Number(variantId), ChasisNo: chasis, EngineNo: engine,
                    Color: color || undefined, ManufactureYear: Number(year) || undefined,
                    AllocationType: allocType, Status: 'InTransit', Location: location || undefined,
                    ActualMovementAt: actualMovementAt, BookingID: allocType === 'Booked' ? Number(bookingId) : undefined,
                });
            } else {
                await axios.put(`${API}/sales/vehicles/${item.VehicleID}`, {
                    Color: color || null, ManufactureYear: Number(year) || null,
                    Status: status, Location: location || null,
                    ...(movement && status==='AtDealer'?{FreightSlipID:freightSlipId}:{}),
                    ...(movement ? { ActualMovementAt: actualMovementAt } : {}),
                    ...(needsEarlierTransit ? { InTransitAt: earlierTransitAt } : {}),
                });
            }
            onSaved();
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    const findBookings = async () => {
        setSearchingBookings(true); setErr(null); setBookingId('');
        try {
            const response = await axios.get(`${API}/sales/vehicles/booking-options`, { params: { variantId, search: bookingSearch } });
            setBookingOptions(response.data);
            if (!response.data.length) setErr('No unallocated bookings found for this variant and search.');
        } catch (error) { setErr(error.response?.data?.error || error.message); }
        setSearchingBookings(false);
    };

    const ready = !freightBusy && variantId && chasis && engine && (!isNew || (actualMovementAt && (allocType === 'OpenAllocation' || bookingId))) && (!movement || (actualMovementAt && (!needsEarlierTransit || earlierTransitAt) && !needsBooking && (status!=='AtDealer'||freightSlipId)));

    return (
        <Shell title={isNew ? 'Receive Chassis' : `Edit Vehicle #${item.VehicleID}`} onClose={onClose} width={560}>
            {err && <Err>{err}</Err>}
            <p style={{ fontSize: 13, color: '#475569' }}>
                New chassis start In Transit. Record At Dealer arrival afterwards.
                {allocType === 'Booked' ? ' Search and select the relevant booking here to allocate this chassis when saving.' : ' Open allocations can enter transit without a customer booking.'}
                {' '}Enter the actual Pakistan date and time for each movement.
            </p>
            <Field label="Variant *">
                <select value={variantId} onChange={e => { setVariantId(e.target.value); setBookingId(''); setBookingOptions([]); }} disabled={!isNew} style={inputStyle}>
                    <option value="">— Pick variant —</option>
                    {variants.map(v => <option key={v.VariantID} value={v.VariantID}>{v.VariantCode} — {v.VariantName}</option>)}
                </select>
            </Field>
            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Chassis Number *" flex><input value={chasis} onChange={e => setChasis(e.target.value)} disabled={!isNew} style={{ ...inputStyle, fontFamily: 'monospace' }} /></Field>
                <Field label="Engine Number *" flex><input value={engine} onChange={e => setEngine(e.target.value)} disabled={!isNew} style={{ ...inputStyle, fontFamily: 'monospace' }} /></Field>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Color" flex><input value={color} onChange={e => setColor(e.target.value)} placeholder="Pearl White" style={inputStyle} /></Field>
                <Field label="Manufacture Year" flex><input type="number" value={year} onChange={e => setYear(e.target.value)} style={inputStyle} /></Field>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Allocation Type *" flex>
                    <select value={allocType} onChange={e => { setAllocType(e.target.value); setBookingId(''); setBookingOptions([]); }} disabled={!isNew} style={inputStyle}>
                        <option value="Booked">Booked (ours — paid to Master)</option>
                        <option value="OpenAllocation">Open Allocation (Master's — memo-only)</option>
                    </select>
                </Field>
                <Field label="Status *" flex>
                    <select value={status} onChange={e => setStatus(e.target.value)} style={inputStyle}>
                        <option value={isNew ? 'InTransit' : item.Status}>{isNew ? 'In Transit' : physicalStage === 'Allocated' ? 'Allocated' : physicalStage}</option>
                        {!isNew && nextStage && <option value={nextStage} disabled={needsBooking}>{nextStage === 'InTransit' ? 'In Transit' : 'At Dealer'}{needsBooking ? ' - allocate booking first' : ''}</option>}
                    </select>
                </Field>
            </div>
            {isNew && allocType === 'Booked' && <>
                <Field label="Find booking by booking number, DMS number or customer *">
                    <div style={{ display: 'flex', gap: 8 }}>
                        <input value={bookingSearch} onChange={e => { setBookingSearch(e.target.value); setBookingId(''); }} placeholder="Booking / DMS number / customer name" style={inputStyle} />
                        <button type="button" className="btn-sm" onClick={findBookings} disabled={!variantId || bookingSearch.trim().length < 2 || searchingBookings}>{searchingBookings ? 'Searching...' : 'Find'}</button>
                    </div>
                </Field>
                <Field label="Allocate to booking *">
                    <SearchableSelect value={bookingId} onChange={setBookingId} title="Select relevant booking" placeholder="Find and select a booking"
                        options={bookingOptions.map(b => ({ id: b.BookingID, sub: b.BookingNo, label: `${b.DMSBookingNumber || 'No DMS number'} / ${b.CustomerName || ''}` }))} />
                    <small>Payment and required document checks still apply.</small>
                </Field>
            </>}
            {item && <div style={{ fontSize: 13, color: '#475569' }}>
                <div>In Transit: {fmtDT(item.InTransitAt) || 'Not recorded'}</div>
                <div>At Dealer: {fmtDT(item.ReceivedAt) || 'Not recorded'}</div>
            </div>}
            {(movement || isNew) && <Field label={status === 'InTransit' ? 'Actual in-transit date and time *' : 'Actual at-dealer arrival date and time *'}>
                <input type="datetime-local" required value={actualMovementAt} onChange={e => setActualMovementAt(e.target.value)} style={inputStyle} />
            </Field>}
            {needsEarlierTransit && <Field label="Actual earlier in-transit date and time *">
                <input type="datetime-local" required value={earlierTransitAt} onChange={e => setEarlierTransitAt(e.target.value)} style={inputStyle} />
                <small>This existing transit record has no saved dispatch date. Enter the actual earlier date.</small>
            </Field>}
            {!isNew&&<VehicleFreightSlips vehicleId={item.VehicleID} onSelect={setFreightSlipId} onBusyChange={setFreightBusy} disabled={busy} required={movement&&status==='AtDealer'}/>}
            <Field label="Location"><input value={location} onChange={e => setLocation(e.target.value)} placeholder="Showroom, yard, etc." style={inputStyle} /></Field>
            <Actions onCancel={onClose} onConfirm={save} confirmLabel={isNew ? 'Receive' : 'Save'} busy={busy} disabled={!ready} />
        </Shell>
    );
}
