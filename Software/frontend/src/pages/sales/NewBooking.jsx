import {useSalesAccess} from '../../context/useSalesAccess';
/**
 * Sales — New Booking form.
 *
 * Steps:
 *   1. Pick customer (existing Party or quick-create — quick-create deferred to v2)
 *   2. Pick Vehicle Variant (model first, then variant)
 *   3. Negotiated price (defaults to standard; any reduction triggers approval)
 *   4. Optional: Corporate PO number, Source Inquiry
 *   5. Submit → either advances to PendingPayment (no discount) or PendingApproval (with reason captured)
 *   6. Optional: drag in PBO / CNIC / other documents — uploaded to the booking
 *      right after it is created (owner ask 2026-09-14)
 */
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import axios from 'axios';
import { ArrowLeft, Loader2, Search, AlertTriangle, Car, User, UserPlus, XCircle, Headphones, Paperclip } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { inputStyle, Field, Err, FlashMsg, Shell, Actions } from './VehicleModelsAdmin';
import SearchableSelect from '../../components/SearchableSelect';
import BookingExecutiveField, { useSalesExecutives } from './BookingExecutiveField';
import { ErpControlPanel } from '../../components/erp';
import BookingDocumentDrop, { uploadBookingDocuments, validateDocumentItems } from './BookingDocumentDrop';
import CustomerIdentityWarnings, { CustomerIdentityWarningList } from './CustomerIdentityWarnings';

const API = '/api';
const fmtN = (n) => Number(n || 0).toLocaleString('en-PK');

export default function NewBooking() {
    const salesAccess=useSalesAccess('bookings');
    const navigate = useNavigate();
    const { user } = useAuth();
    const executive = useSalesExecutives();
    const [searchParams] = useSearchParams();
    const inquiryId = searchParams.get('inquiryId');
    const [inquiry, setInquiry] = useState(null);

    const [models, setModels] = useState([]);
    const [variants, setVariants] = useState([]);
    const [modelId, setModelId] = useState('');
    const [variantId, setVariantId] = useState('');
    const [selectedVariant, setSelectedVariant] = useState(null);

    // Customer (party) search/pick
    const [partySearch, setPartySearch] = useState('');
    const [partyResults, setPartyResults] = useState([]);
    const [pickedParty, setPickedParty] = useState(null);
    const [partyFocused, setPartyFocused] = useState(false);
    const [partyLoading, setPartyLoading] = useState(false);
    const [showCreateCustomer, setShowCreateCustomer] = useState(false);

    const [negotiatedPrice, setNegotiatedPrice] = useState('');
    const [negotiationReason, setNegotiationReason] = useState('');
    const [corpPO, setCorpPO] = useState('');
    const [dmsBookingNumber, setDmsBookingNumber] = useState('');
    const [promisedMonth, setPromisedMonth] = useState('');

    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);
    const [msg, setMsg] = useState(null);

    // Documents dropped before the booking exists; uploaded once it is created.
    const [pendingDocs, setPendingDocs] = useState([]);
    const [scanBusy, setScanBusy] = useState(false);
    // Set when the booking was created but a document failed, so the form
    // can't be submitted a second time and create a duplicate booking.
    const [created, setCreated] = useState(null);

    useEffect(() => {
        (async () => {
            const r = await axios.get(`${API}/sales/models`, { params: { activeOnly: 1 } });
            setModels(r.data);
        })();
    }, []);

    // If we were navigated here from the Inquiry queue, fetch the inquiry once and
    // pre-fill the customer search field with the contact phone so the user can
    // pick (or create) the matching party row.
    useEffect(() => {
        if (!inquiryId) return;
        (async () => {
            try {
                const r = await axios.get(`${API}/sales/inquiries`, { params: { filter: 'all' } });
                const found = (r.data || []).find(x => String(x.InquiryID) === String(inquiryId));
                if (found) {
                    setInquiry(found);
                    if (found.ContactPhone) setPartySearch(found.ContactPhone);
                }
            } catch {}
        })();
    }, [inquiryId]);

    useEffect(() => {
        if (!modelId) { const timer=setTimeout(()=>{setVariants([]);setVariantId('');},0);return()=>clearTimeout(timer); }
        (async () => {
            const r = await axios.get(`${API}/sales/variants`, { params: { modelId, activeOnly: 1 } });
            setVariants(r.data);
        })();
    }, [modelId]);

    useEffect(() => {
        if (!variantId) {const timer=setTimeout(()=>setSelectedVariant(null),0);return()=>clearTimeout(timer);}
        const v = variants.find(x => x.VariantID === Number(variantId));
        const timer=setTimeout(()=>{setSelectedVariant(v);setNegotiatedPrice(v ? String(v.StandardPrice) : '');},0);return()=>clearTimeout(timer);
    }, [variantId, variants]);

    // Party search (debounced) — also fetches a default recent list when input is focused but empty
    useEffect(() => {
        if (pickedParty) return;
        const t = setTimeout(async () => {
            setPartyLoading(true);
            try {
                const params = { glCode: '201002' };
                if (partySearch && partySearch.length >= 1) params.search = partySearch;
                const r = await axios.get(`${API}/sales/customers/lookup`, { params });
                const rows = Array.isArray(r.data) ? r.data : (r.data.parties || []);
                // Filter to customer-side parties for the sales UX
                const customers = rows.filter(p => ['Customer', 'Both', 'CorporateCustomer'].includes(p.PartyType));
                setPartyResults(customers.slice(0, 15));
            } catch (e) { setPartyResults([]); }
            setPartyLoading(false);
        }, partySearch ? 250 : 0);
        return () => clearTimeout(t);
    }, [partySearch, pickedParty]);

    const discountAmount = selectedVariant && negotiatedPrice
        ? Math.max(0, selectedVariant.StandardPrice - Number(negotiatedPrice)) : 0;
    const discountPct = selectedVariant ? (discountAmount / selectedVariant.StandardPrice * 100) : 0;
    const needsApproval = discountAmount > 0;

    const ready = executive.valid && pickedParty && variantId && dmsBookingNumber.trim() && Number(negotiatedPrice) > 0 &&
                  Number(negotiatedPrice) <= (selectedVariant?.StandardPrice || 0) &&
                  (!needsApproval || negotiationReason.trim().length >= 5);

    const submit = async () => {
        if (!executive.valid) { setErr('Choose an enabled sales executive.'); return; }
        if (scanBusy) { setErr('Wait for document scanning to finish before saving the booking.'); return; }
        if (!dmsBookingNumber.trim()) { setErr('Enter the DMS booking number before saving.'); return; }
        const docProblems = validateDocumentItems(pendingDocs);
        if (docProblems.length) { setErr(docProblems.join(' ')); return; }
        setBusy(true); setErr(null);
        try {
            const body = {
                PartyID: pickedParty.PartyID,
                VehicleVariantID: Number(variantId),
                NegotiatedPrice: Number(negotiatedPrice),
                PromisedDeliveryMonth: promisedMonth || null,
                DMSBookingNumber: dmsBookingNumber.trim(),
                SalesExecutiveID: Number(executive.id),
            };
            if (corpPO) body.CorporatePONumber = corpPO;
            if (needsApproval) body.NegotiationReason = negotiationReason.trim();
            if (inquiryId) body.SourceInquiryID = Number(inquiryId);
            const r = await axios.post(`${API}/sales/bookings`, body);

            if (pendingDocs.length) {
                setMsg({ kind: 'ok', text: `Booking ${r.data.BookingNo} created — uploading ${pendingDocs.length} document(s)…` });
                const results = await uploadBookingDocuments(r.data.BookingID, pendingDocs,
                    (done, total) => setMsg({ kind: 'ok', text: `Booking ${r.data.BookingNo} created — uploading document ${done} of ${total}…` }));
                const failed = new Map(results.filter(x => !x.ok).map(x => [x.key, x.error]));
                if (failed.size) {
                    setCreated(r.data);
                    setPendingDocs(pendingDocs.filter(d => failed.has(d.key)).map(d => ({ ...d, error: failed.get(d.key) })));
                    setMsg({ kind: 'ok', text: `Booking ${r.data.BookingNo} created — ${r.data.Status}` });
                    setErr(`${failed.size} of ${results.length} document(s) did not upload. The booking is saved; open it to add them.`);
                    setBusy(false);
                    return;
                }
                setMsg({ kind: 'ok', text: `Booking ${r.data.BookingNo} created with ${results.length} document(s) — ${r.data.Status}` });
            } else {
                setMsg({ kind: 'ok', text: `Booking ${r.data.BookingNo} created — ${r.data.Status}` });
            }
            setTimeout(() => navigate(`/sales/bookings/${r.data.BookingID}`), 600);
        } catch (e) {
            setErr(e.response?.data?.error || e.message);
        }
        setBusy(false);
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 920, margin: '0 auto' }}>
            <ErpControlPanel
                title="New Vehicle Booking"
                subtitle="Pick customer + variant + price. Any discount triggers admin approval."
                actions={
                    <button type="button" className="erp-btn erp-btn-sm" onClick={() => navigate('/sales/bookings')}>
                        <ArrowLeft size={14} /> Back
                    </button>
                }
            />

            {msg && <FlashMsg msg={msg} />}
            {err && <Err>{err}</Err>}
            <div className="card"><BookingExecutiveField choice={executive} disabled={!salesAccess.allows('insert') || busy || Boolean(created)} /></div>

            {inquiry && (
                <div className="card" style={{ background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                        <Headphones size={20} style={{ color: '#1e40af', flexShrink: 0, marginTop: 2 }} />
                        <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 600, color: '#1e40af', fontSize: '0.9rem' }}>
                                Converting Inquiry #{inquiry.InquiryID}: {inquiry.Subject}
                            </div>
                            <div style={{ fontSize: '0.82rem', color: '#475569', marginTop: 4 }}>
                                <strong>{inquiry.ContactName}</strong> · {inquiry.ContactPhone}{inquiry.ContactEmail ? ` · ${inquiry.ContactEmail}` : ''}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 4 }}>{inquiry.Body}</div>
                            {inquiry.AssignmentNotes && (
                                <div style={{ marginTop: 6, padding: 6, background: 'white', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.78rem', color: '#475569', whiteSpace: 'pre-wrap' }}>
                                    <strong>Manager notes:</strong> {inquiry.AssignmentNotes}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <div className="card">
                <h3 style={{ marginTop: 0, fontSize: '1rem' }}><User size={16} style={{ display: 'inline', verticalAlign: 'middle' }} /> Customer</h3>
                {pickedParty ? (
                    <div style={{ padding: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                            <strong>{pickedParty.PartyName}</strong>
                            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                                {pickedParty.PartyType || 'Customer'}{pickedParty.PhoneOne ? ` · ${pickedParty.PhoneOne}` : ''}
                            </div>
                        </div>
                        <button className="btn-sm" onClick={() => { setPickedParty(null); setPartyResults([]); setPartySearch(''); }}>Change</button>
                    </div>
                ) : (
                    <div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: 6, height: 38, flex: 1 }}>
                                <Search size={16} />
                                <input
                                    value={partySearch}
                                    onChange={e => setPartySearch(e.target.value)}
                                    onFocus={() => setPartyFocused(true)}
                                    placeholder="Search by name, phone, CNIC, or NTN — or browse below"
                                    style={{ border: 'none', outline: 'none', flex: 1, fontSize: '0.875rem' }} />
                                {partyLoading && <Loader2 size={14} className="animate-spin" style={{ color: '#94a3b8' }} />}
                            </div>
                            <button type="button" onClick={() => setShowCreateCustomer(true)}
                                style={{ padding: '0 12px', height: 38, background: '#1e40af', color: 'white', border: 'none', borderRadius: 6, fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
                                <UserPlus size={14} /> New Customer
                            </button>
                        </div>
                        <div style={{ marginTop: 6, border: '1px solid #e2e8f0', borderRadius: 6, maxHeight: 260, overflowY: 'auto' }}>
                            {partyResults.length === 0 ? (
                                <div style={{ padding: 16, textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                                    {partyLoading ? 'Searching…' : (partySearch ? (
                                        <>
                                            No customer matches "<strong>{partySearch}</strong>".
                                            <button type="button" onClick={() => setShowCreateCustomer(true)}
                                                style={{ marginLeft: 8, padding: '4px 10px', background: '#1e40af', color: 'white', border: 'none', borderRadius: 4, fontSize: '0.78rem', cursor: 'pointer' }}>
                                                + Create "{partySearch}"
                                            </button>
                                        </>
                                    ) : 'No customers yet. Click "New Customer" to create one.')}
                                </div>
                            ) : (
                                <>
                                    {!partySearch && (
                                        <div style={{ padding: '6px 12px', fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600, background: '#f8fafc' }}>
                                            Recent customers
                                        </div>
                                    )}
                                    {partyResults.map(p => (
                                        <div key={p.PartyID} onClick={() => setPickedParty(p)}
                                            style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #f1f5f9' }}
                                            onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                                            <div style={{ fontWeight: 500 }}>{p.PartyName}</div>
                                            <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                                                {p.PartyType || 'Customer'}{p.PhoneOne ? ` · ${p.PhoneOne}` : ''}{p.CNIC ? ` · CNIC ${p.CNIC}` : ''}
                                            </div>
                                        </div>
                                    ))}
                                </>
                            )}
                        </div>
                    </div>
                )}
                <CustomerIdentityWarningList warnings={pickedParty?.IdentityWarnings} />
                {showCreateCustomer && (
                    <CreateCustomerModal
                        prefillName={partySearch}
                        onClose={() => setShowCreateCustomer(false)}
                        onCreated={(party) => {
                            setShowCreateCustomer(false);
                            setPickedParty(party);
                            setPartySearch('');
                        }} />
                )}
            </div>

            <div className="card">
                <h3 style={{ marginTop: 0, fontSize: '1rem' }}><Car size={16} style={{ display: 'inline', verticalAlign: 'middle' }} /> Vehicle</h3>
                <div style={{ display: 'flex', gap: 10 }}>
                    <Field label="Model" flex>
                        <SearchableSelect
                            value={modelId}
                            onChange={setModelId}
                            placeholder="— Pick model —"
                            title="Pick Model"
                            options={models.map(m => ({ id: m.ModelID, label: m.ModelName, sub: m.ModelCode }))}
                        />
                    </Field>
                    <Field label="Variant" flex>
                        <SearchableSelect
                            value={variantId}
                            onChange={setVariantId}
                            disabled={!modelId}
                            placeholder="— Pick variant —"
                            title="Pick Variant"
                            options={variants.map(v => ({ id: v.VariantID, label: v.VariantName, sub: v.VariantCode }))}
                        />
                    </Field>
                </div>

                {selectedVariant && (
                    <div style={{ padding: 12, background: '#f8fafc', borderRadius: 6, marginTop: 6, marginBottom: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: '#475569' }}>
                            <span>Standard Price</span>
                            <strong>PKR {fmtN(selectedVariant.StandardPrice)}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#94a3b8', marginTop: 4 }}>
                            <span>Std Master incentive · {selectedVariant.StandardIncentiveTaxTreatment}</span>
                            <span>PKR {fmtN(selectedVariant.StandardIncentiveAmount)}</span>
                        </div>
                    </div>
                )}

                <Field label={`Negotiated Price (PKR) ${selectedVariant ? `— Std: ${fmtN(selectedVariant.StandardPrice)}` : ''}`}>
                    <input type="number" value={negotiatedPrice} onChange={e => setNegotiatedPrice(e.target.value)} style={inputStyle} />
                </Field>

                {needsApproval && (
                    <div style={{ padding: 10, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6, marginTop: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', color: '#9a3412', fontWeight: 600 }}>
                            <AlertTriangle size={14} /> Discount: PKR {fmtN(discountAmount)} ({discountPct.toFixed(2)}%) — requires sales_admin_pricing approval before payment can be collected
                        </div>
                        <textarea rows={3} value={negotiationReason} onChange={e => setNegotiationReason(e.target.value)}
                            placeholder="Reason for the discount (mandatory, min 5 chars). Approver sees this verbatim."
                            style={{ ...inputStyle, marginTop: 8, resize: 'vertical' }} />
                    </div>
                )}

                <Field label="DMS booking number *">
                    <input required maxLength={100} value={dmsBookingNumber} onChange={e => setDmsBookingNumber(e.target.value)}
                        placeholder="e.g. 1005/70037183" autoComplete="off" style={inputStyle} />
                    <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 4 }}>Enter the booking number from Changan / Master Motors DMS.</div>
                </Field>
                <Field label="Corporate PO Number (optional)">
                    <input value={corpPO} onChange={e => setCorpPO(e.target.value)} placeholder="If part of a corporate purchase order" style={inputStyle} />
                </Field>
                <Field label="Promised delivery month (optional)">
                    <input type="month" value={promisedMonth} onChange={e => setPromisedMonth(e.target.value)} style={inputStyle} />
                </Field>
            </div>

            <div className="card">
                <h3 style={{ marginTop: 0, fontSize: '1rem' }}>
                    <Paperclip size={16} style={{ display: 'inline', verticalAlign: 'middle' }} /> Documents
                    <span style={{ fontWeight: 400, color: '#64748b', fontSize: '0.8rem' }}> — optional: PBO, CNIC, authority letter or anything else</span>
                </h3>
                <BookingDocumentDrop items={pendingDocs} onChange={setPendingDocs} disabled={!salesAccess.allows('insert') || busy || !!created} onScanBusyChange={setScanBusy} />
                <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 6 }}>
                    Uploaded to the booking as soon as it is created. A CNIC is needed before a vehicle can be allocated.
                </div>
            </div>

            {created && (
                <div className="card" style={{ background: '#fffbeb', border: '1px solid #fde68a' }}>
                    Booking <strong>{created.BookingNo}</strong> is saved.{' '}
                    <Link to={`/sales/bookings/${created.BookingID}`} style={{ color: '#1e40af', fontWeight: 600 }}>
                        Open the booking
                    </Link>{' '}
                    to add the documents that did not upload.
                </div>
            )}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn-sm" onClick={() => navigate('/sales/bookings')}>Cancel</button>
                <button onClick={submit} disabled={!salesAccess.allows('insert') || busy || scanBusy || !ready || !!created}
                    style={{ padding: '10px 20px', background: ready ? '#1e40af' : '#cbd5e1', color: 'white', border: 'none', borderRadius: 6, fontWeight: 600, cursor: ready ? 'pointer' : 'not-allowed' }}>
                    {busy ? <Loader2 size={14} className="animate-spin" /> : null}
                    {needsApproval ? 'Submit for approval' : 'Create booking'}
                </button>
            </div>
        </div>
    );
}

function CreateCustomerModal({ prefillName, onClose, onCreated }) {
    const [name, setName] = useState(prefillName || '');
    const [partyType, setPartyType] = useState('Customer');  // 'Customer' or 'Both' (corporate buyers)
    const [phone, setPhone] = useState('');
    const [cnic, setCnic] = useState('');
    const [ntn, setNtn] = useState('');
    const [address, setAddress] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    // Every party posts against its OWN L4 leaf under a party group; the group
    // itself (201002 CUSTOMER ADVANCES - VEHICLE PARTIES) cannot be posted
    // against directly, which is why each of the legacy vehicle customers has
    // its own 201002NNN account. This form used to send no PartyGLID at all and
    // so failed every save with "PartyGLID is required" while offering nothing
    // to fill in (owner report 2026-09-11).
    //
    // Default is now to open the next free sub-account under the vehicle-parties
    // group -- the same thing that was being done by hand in Chart of Accounts
    // before every booking -- with the option to point at an existing account
    // instead, for a customer who already has one.
    const VEHICLE_PARTY_GROUP = '201002';
    const [glMode, setGlMode] = useState('auto');   // 'auto' | 'existing'
    const [glAccounts, setGlAccounts] = useState([]);
    const [glId, setGlId] = useState('');

    useEffect(() => {
        if (glMode !== 'existing' || glAccounts.length) return;
        axios.get(`${API}/parties/coa-pickable`)
            .then(r => {
                const flat = [];
                for (const [group, list] of Object.entries(r.data?.groups || {})) {
                    for (const a of list) flat.push({ ...a, group });
                }
                setGlAccounts(flat);
            })
            .catch(() => setGlAccounts([]));
    }, [glMode, glAccounts.length]);

    const save = async () => {
        if (!name.trim()) { setErr('Name is required'); return; }
        if (glMode === 'existing' && !glId) { setErr('Pick the GL account this customer posts against, or switch back to opening a new one.'); return; }
        setBusy(true); setErr(null);
        try {
            const r = await axios.post(`${API}/sales/customers`, {
                PartyName: name.trim(),
                PartyType: partyType,
                PhoneOne: phone || null,
                CNIC: cnic || null,
                NTNNO: ntn || null,
                AddressOne: address || null,
                ...(glMode === 'existing'
                    ? { PartyGLID: glId }
                    : { GLParentCode: VEHICLE_PARTY_GROUP }),
            });
            const partyId = r.data?.PartyID;
            if (!partyId) throw new Error('Created but server did not return a PartyID.');
            // Fetch the full row so the booking form has name/phone/type to render
            const full = await axios.get(`${API}/parties/${partyId}`);
            onCreated({ ...full.data, IdentityWarnings: r.data.warnings || [] });
        } catch (e) { setErr(e.response?.data?.error || e.response?.data?.details || e.message); }
        setBusy(false);
    };

    return (
        <Shell title="Create New Customer" onClose={onClose} width={520}>
            {err && <Err>{err}</Err>}
            <Field label="Customer Name *"><input value={name} onChange={e => setName(e.target.value)} style={inputStyle} placeholder="Full name or company name" /></Field>
            <Field label="Type">
                <select value={partyType} onChange={e => setPartyType(e.target.value)} style={inputStyle}>
                    <option value="Customer">Individual Customer</option>
                    <option value="Both">Corporate Customer (AR/AP both)</option>
                </select>
            </Field>
            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Phone" flex><input value={phone} onChange={e => setPhone(e.target.value)} style={inputStyle} placeholder="03001234567" /></Field>
                <Field label="CNIC" flex><input value={cnic} onChange={e => setCnic(e.target.value)} style={inputStyle} placeholder="00000-0000000-0" /></Field>
            </div>
            <Field label="NTN (for corporates)"><input value={ntn} onChange={e => setNtn(e.target.value)} style={inputStyle} /></Field>
            <CustomerIdentityWarnings cnic={cnic} ntn={ntn} />
            <Field label="Address"><textarea rows={2} value={address} onChange={e => setAddress(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} /></Field>

            {/* GL account. Every party posts against its own leaf; without this
                the save was rejected with no way to answer it. */}
            <Field label="GL Account *">
                <select value={glMode} onChange={e => { setGlMode(e.target.value); setErr(null); }} style={inputStyle}>
                    <option value="auto">Open a new sub-account under {VEHICLE_PARTY_GROUP} — Customer Advances, Vehicle Parties</option>
                    <option value="existing">Use an account that already exists</option>
                </select>
            </Field>

            {glMode === 'auto' ? (
                <div style={{ fontSize: 12, color: '#64748b', marginTop: -6, marginBottom: 10 }}>
                    The next free code under {VEHICLE_PARTY_GROUP} is assigned automatically and
                    named after the customer — the same account you would otherwise open by hand
                    in Chart of Accounts.
                </div>
            ) : (
                <Field label="Existing GL Account">
                    {/* Hundreds of accounts qualify, so a plain <select> meant
                        scrolling blind. SearchableSelect filters as you type and
                        keeps the parent group as a section header, so it is clear
                        whether you are picking a receivable or something else. */}
                    <SearchableSelect
                        value={glId}
                        onChange={id => { setGlId(id || ''); setErr(null); }}
                        options={glAccounts.map(a => ({
                            id: a.GLCAID,
                            label: a.GLTitle,
                            sub: a.GLCode,
                            group: a.group,
                        }))}
                        placeholder={glAccounts.length ? 'Search by account code or name…' : 'Loading accounts…'}
                        title="Which GL account does this customer post against?"
                        disabled={!glAccounts.length}
                    />
                </Field>
            )}

            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Create Customer" busy={busy} disabled={!name.trim()} />
        </Shell>
    );
}
