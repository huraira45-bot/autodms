import {useSalesAccess} from '../../context/useSalesAccess';
/**
 * Sales — Booking Detail page.
 *
 * Shows the full booking: header card, payment list + record-payment form,
 * negotiation history, state-transition timeline.
 * Allocation + Master invoice + delivery actions get their own panels (Phase 3+).
 */
import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import {
    ArrowLeft, Loader2, RefreshCw, Plus, DollarSign, Ban, Car,
    User, Briefcase, Clock, Link2, FileCheck2, Send, AlertTriangle,
    Upload, Trash2, Paperclip, Printer, CreditCard, X, CalendarDays,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import {
    inputStyle, Field, Err, Actions, Shell, FlashMsg, Pill, Th, Td,
} from './VehicleModelsAdmin';
import SearchableSelect from '../../components/SearchableSelect';
import BookingExecutiveField, { useSalesExecutives } from './BookingExecutiveField';
import { printGatePass } from '../../utils/gatePassPrint';
import BookingDocumentDrop from './BookingDocumentDrop';
import { HistoricalPaymentModal, LinkMasterVoucherModal } from './HistoricalPaymentModals';
import { HistoricalVoucherReferencesModal } from './HistoricalVoucherReferences';
import { HistoricalMasterApprovalModal } from './HistoricalMasterApproval';
import BookingDiscountModal from './BookingDiscountModal';
import MasterAgreedAmountModal from './MasterAgreedAmountModal';
import MasterInvoiceUploadModal from './MasterInvoiceUploadModal';
import ScanDocumentsButton from './ScanDocumentsButton';
import BookingDeliveryMonthModal from './BookingDeliveryMonthModal';
import BookingDateModal from './BookingDateModal';
import EditSalesCustomerModal from './EditSalesCustomerModal';
import { CustomerIdentityWarningList } from './CustomerIdentityWarnings';
import { formatDeliveryMonth } from '../../utils/deliveryMonth';
import { masterAmountDue } from '../../utils/salesMasterAmount';
import { ErpControlPanel } from '../../components/erp';

const API = '/api';
const fmtN = (n) => Number(n || 0).toLocaleString('en-PK');

const STATUS_STYLE = {
    Draft:                { bg: '#e2e8f0', col: '#475569', label: 'Draft' },
    PendingBookingPayment: { bg: '#fef3c7', col: '#92400e', label: 'Pending Booking Payment' },
    BookingConfirmed:     { bg: '#dbeafe', col: '#1e40af', label: 'Booking Confirmed' },
    PendingApproval:      { bg: '#fef3c7', col: '#92400e', label: 'Pending Discount Approval' },
    PendingPayment:       { bg: '#dbeafe', col: '#1e40af', label: 'Pending Payment' },
    Allocated:            { bg: '#fed7aa', col: '#9a3412', label: 'Allocated' },
    MasterInvoicePending: { bg: '#fef3c7', col: '#b45309', label: 'Awaiting Master Invoice' },
    MasterInvoicePosted:  { bg: '#e0e7ff', col: '#3730a3', label: 'Master Invoice Posted' },
    ReadyForDelivery:     { bg: '#dbeafe', col: '#1e40af', label: 'Ready for Delivery' },
    DeliveryApproved:     { bg: '#dcfce7', col: '#15803d', label: 'Delivery Approved' },
    GatePassIssued:       { bg: '#dcfce7', col: '#15803d', label: 'Gate Pass Issued' },
    Closed:               { bg: '#dcfce7', col: '#15803d', label: 'Closed' },
    Cancelled:            { bg: '#fee2e2', col: '#b91c1c', label: 'Cancelled' },
};

export default function BookingDetail() {
    const salesAccess=useSalesAccess('bookings');
    const serviceAccess=useSalesAccess('booking_services');
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasModule, user } = useAuth();
    const { confirm: confirmAction } = useFeedback();
    const [data, setData] = useState(null);
    const [documents, setDocuments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [msg, setMsg] = useState(null);
    const [showUploadDoc, setShowUploadDoc] = useState(false);
    const [showPayment, setShowPayment] = useState(false);
    // A historical booking records its payments without posting anything, and
    // each one is linked to a voucher already in the ledger afterwards — two
    // separate steps (owner ask 2026-09-18).
    const [showHistPayment, setShowHistPayment] = useState(false);
    const [showVoucherReferences, setShowVoucherReferences] = useState(false);
    const [showMasterApproval, setShowMasterApproval] = useState(false);
    const [showDiscount, setShowDiscount] = useState(false);
    const [showMasterAgreement, setShowMasterAgreement] = useState(false);
    const [showCancel, setShowCancel] = useState(false);
    // Imported historical bookings can arrive without a date — the owner's
    // August sheet had none — so it is filled in here afterwards.
    const [showBookingDate, setShowBookingDate] = useState(false);
    const [showDeliveryMonth, setShowDeliveryMonth] = useState(false);
    const [showAllocate, setShowAllocate] = useState(false);
    const [showPayMaster, setShowPayMaster] = useState(false);
    const [showChangeCustomer, setShowChangeCustomer] = useState(false);
    const [showEditCustomer, setShowEditCustomer] = useState(false);
    const [customerWarnings, setCustomerWarnings] = useState([]);
    const [showSwapVehicle, setShowSwapVehicle] = useState(false);
    const [showMasterInvoice, setShowMasterInvoice] = useState(false);
    const [showMasterInvoiceUpload, setShowMasterInvoiceUpload] = useState(false);
    const [showGatePass, setShowGatePass] = useState(false);
    const [showExecutive, setShowExecutive] = useState(false);

    const flash = (kind, text) => { setMsg({ kind, text }); setTimeout(() => setMsg(null), 4000); };

    const [voidReqs, setVoidReqs] = useState([]);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [r, d, vv] = await Promise.all([
                axios.get(`${API}/sales/bookings/${id}`),
                axios.get(`${API}/sales/bookings/${id}/documents`),
                // Open void requests on this booking's payments. Readers who
                // are not allowed to see the queue simply get none.
                axios.get(`${API}/sales/payment-voids`, { params: { bookingId: id } }).catch(() => ({ data: [] })),
            ]);
            setData(r.data);
            setDocuments(d.data);
            setVoidReqs(vv.data || []);
        } catch (e) { flash('err', e.response?.data?.error || e.message); }
        setLoading(false);
    }, [id]);
    useEffect(() => { const timer=setTimeout(load,0); return()=>clearTimeout(timer); }, [load]);

    const hasDoc = (type) => documents.some(d => d.DocType === type && !d.DeletedAt);
    // Same roles the server accepts for POST /bookings/:id/documents.
    const canUploadDocs = !data?.IsPermanentlyLocked && salesAccess.allows('edit', (hasModule('sales_executive') || hasModule('sales_agm') || hasModule('sales_gm')));

    // Owner ask 2026-09-18: a payment recorded by mistake is not undone on the
    // spot. It is requested here, the Accounts Manager approves it, and an
    // admin executes it from Sales › Payment Voids — the same three stages as
    // a booking cancellation. Nothing changes until that last step.
    const [voidFor, setVoidFor] = useState(null);
    const [voidReason, setVoidReason] = useState('');
    const [voidBusy, setVoidBusy] = useState(false);
    const [voidErr, setVoidErr] = useState(null);
    const canRequestVoid = salesAccess.allows('edit') && (!data?.BookingMonthLocked && !data?.IsPermanentlyLocked && (hasModule('sales_executive') || hasModule('sales_agm') || hasModule('sales_gm') || hasModule('sales_admin_settings')));

    const [masterVoidFor, setMasterVoidFor] = useState(null);
    const [masterVoidReason, setMasterVoidReason] = useState('');
    const [masterVoidBusy, setMasterVoidBusy] = useState(false);
    const [masterVoidErr, setMasterVoidErr] = useState(null);
    const closeMasterVoid = () => {
        if (masterVoidBusy) return;
        setMasterVoidFor(null); setMasterVoidReason(''); setMasterVoidErr(null);
    };
    const submitMasterVoid = async () => {
        if (masterVoidBusy || !masterVoidFor) return;
        const reason = masterVoidReason.trim();
        if (reason.length < 5) {
            setMasterVoidErr('Enter a reason of at least 5 characters.');
            return;
        }
        setMasterVoidBusy(true); setMasterVoidErr(null);
        try {
            const { data: result } = await axios.post(
                `${API}/sales/bookings/${id}/master-payments/${masterVoidFor.VoucherID}/void`,
                { Reason: reason }
            );
            setMasterVoidFor(null); setMasterVoidReason('');
            flash('ok', result.message || (result.requiresApproval
                ? 'Void requested. The Accounts Manager approves it, then an admin completes the void.'
                : 'Master payment voided. You can make a new payment for the remaining amount.'));
            await load();
        } catch (e) {
            setMasterVoidErr(e.response?.data?.error || e.message);
        } finally { setMasterVoidBusy(false); }
    };

    const openVoidFor = (paymentId) => voidReqs.find(v => v.PaymentID === paymentId && ['Pending', 'AMApproved'].includes(v.Status));
    const closeVoid = () => { setVoidFor(null); setVoidReason(''); setVoidErr(null); };
    const submitVoid = async () => {
        setVoidBusy(true); setVoidErr(null);
        try {
            await axios.post(`${API}/sales/bookings/${id}/payments/${voidFor.PaymentID}/void-request`,
                             { Reason: voidReason.trim() });
            closeVoid();
            flash('ok', 'Void requested — the Accounts Manager has to approve it, then an admin executes it. Nothing has changed yet.');
            load();
        } catch (e) { setVoidErr(e.response?.data?.error || e.message); }
        setVoidBusy(false);
    };

    if (loading) return <div style={{ padding: 40, textAlign: 'center' }}><Loader2 className="animate-spin" /></div>;
    if (!data) return <div style={{ padding: 40, color: '#dc2626' }}>Booking not found</div>;

    const sty = STATUS_STYLE[data.Status] || { bg: '#e2e8f0', col: '#475569', label: data.Status || 'Unknown' };
    // NegotiatedPrice = vehicle set price (paid to Master).
    // PremiumAmount   = dealer's additive markup (kept).
    // Customer total  = NegotiatedPrice + PremiumAmount.
    const vehicleRemaining = (data.NegotiatedPrice || 0) - (data.AmountPaidToDate || 0);
    const paidPct = data.NegotiatedPrice > 0 ? (data.AmountPaidToDate / data.NegotiatedPrice * 100) : 0;

    // The booking's paid total is a running figure kept on the booking, not
    // read from the ledger. Unfinalizing a payment's voucher takes the money
    // out of the books and leaves this total untouched, so the booking goes on
    // claiming it (owner report 2026-10-02, BRV-2010). The server now says
    // what is really posted; when the two disagree, say so rather than show a
    // figure that is not in the books.
    const paidInGL = Number(data.AmountPaidInGL ?? data.AmountPaidToDate ?? 0);
    const notInGL = data.PaymentsNotInGL || [];
    const paidMismatch = !data.IsExtremeHistorical && Math.abs(paidInGL - Number(data.AmountPaidToDate || 0)) > 0.01;
    const canPay = salesAccess.allows('edit') && ((data.IsExtremeHistorical && data.Status !== 'Cancelled') || ['PendingBookingPayment', 'BookingConfirmed', 'PendingPayment', 'Allocated', 'MasterInvoicePending', 'MasterInvoicePosted', 'ReadyForDelivery'].includes(data.Status));
    const canDiscount = salesAccess.allows('edit') && (hasModule('sales_admin_pricing') && !data.DeliveryVoucherID && !data.DeliveredAt && !data.GatePassIssuedAt
        && ['PendingBookingPayment', 'BookingConfirmed', 'PendingPayment', 'Allocated', 'MasterInvoicePending', 'MasterInvoicePosted', 'ReadyForDelivery', 'DeliveryApproved'].includes(data.Status));
    const canManageReferences = salesAccess.allows('edit') && (data.IsHistorical && !data.IsExtremeHistorical && (hasModule('sales_admin_settings') || hasModule('sales_gm')));
    const canSetBookingDate = !data.BookingMonthLocked && !data.IsPermanentlyLocked && user?.groupId === 1 && user.permissions?.includes('sales_booking_date');
    const canCancel = salesAccess.allows('delete') && (data.IsPermanentlyLocked ? false : data.IsExtremeHistorical && data.Status !== 'Closed' ? false : data.Status === 'Closed' ? user?.groupId === 1
        : !['Cancelled', 'GatePassIssued', 'Delivered'].includes(data.Status) &&
          (hasModule('sales_executive') || hasModule('sales_agm') || hasModule('sales_gm') || hasModule('sales_admin_pricing')));
    const canAllocate = salesAccess.allows('edit') && (!data.IsExtremeHistorical && (['BookingConfirmed', 'PendingPayment', 'MasterInvoicePending'].includes(data.Status)
        || (data.IsHistorical && data.Status === 'PendingBookingPayment' && Number(data.AmountPaidToDate) > 0))
        && !data.AllocatedVehicleID && (hasModule('sales_agm') || hasModule('sales_gm') || hasModule('sales_admin_settings')));
    // Pay Master: shown whenever there's vehicle-money pending forward to Master.
    // Premium is additive on top of the set price and stays with the dealer,
    // so wholesale due = NegotiatedPrice (the set price itself).
    // Owner decision 2026-09-11: what Master is owed is the VARIANT'S defined
    // rate, not the booking's negotiated price. Master's price for a chassis is
    // Master's price; a discount given to the customer comes out of our own
    // premium, never out of Master's amount. Falls back to the negotiated price
    // only when the variant carries no rate.
    const definedRate = masterAmountDue(data);
    const wholesaleDue   = Math.max(0, definedRate);
    const masterPaidSoFar = Number(data.AmountPaidToMaster || 0);
    const masterStillOwed = Math.round((wholesaleDue - masterPaidSoFar) * 100) / 100;

    // Pay Master leaves a DRAFT voucher now (owner ask 2026-10-02), and the
    // paid figure counts posted vouchers only -- so a booking that has been
    // paid but not yet posted still reads as owing, and kept offering the
    // button. Pressing it again would raise a SECOND voucher for the same
    // money (owner report, BK-2026-0179). While a draft is sitting there the
    // button is withheld and the screen says what is actually needed: someone
    // has to post it.
    const masterDrafts = (data.masterPayments || []).filter(m => m.Status === 'Draft' && !m.ReversesVoucherID);
    const masterDraftTotal = masterDrafts.reduce((t, m) => t + Number(m.TotalAmount || 0), 0);

    const canVoidMasterPayment = salesAccess.allows('edit') && (!data.BookingMonthLocked && (hasModule('sales_master_settlement') || hasModule('sales_admin_settings'))
        && !['Closed', 'Delivered', 'GatePassIssued'].includes(data.Status));

    const canApproveHistoricalMaster = salesAccess.allows('edit') && (data.IsHistorical && !data.IsExtremeHistorical
        && (hasModule('sales_admin_settings') || hasModule('sales_gm'))
        && !['Closed', 'Cancelled', 'Delivered', 'GatePassIssued'].includes(data.Status));
    const canPayMaster = salesAccess.allows('edit') && (!data.IsExtremeHistorical && (data.AmountPaidToDate || 0) > 0
        && (data.IsHistorical || masterStillOwed > 0.01)
        && masterDrafts.length === 0
        && !['Closed', 'Cancelled', 'Delivered', 'GatePassIssued'].includes(data.Status)
        && (data.IsHistorical ? (hasModule('sales_gm') || hasModule('sales_admin_settings'))
            : (hasModule('sales_master_settlement') || hasModule('sales_admin_settings'))));

    // Admin-only, and the server refuses it anyway once anything has posted.
    const canChangeCustomer = salesAccess.allows('edit') && (!data.IsPermanentlyLocked && !data.IsExtremeHistorical && (hasModule('sales_admin_settings') || hasModule('admin_unfinalize')));

    // The issued gate pass permanently locks the delivered chassis.
    const canSwapVehicle = salesAccess.allows('edit') && (!!data.AllocatedVehicleID
        && !data.VehicleDeliveryLocked && !data.GatePassIssuedAt
        && !['GatePassIssued','Delivered','Closed'].includes(data.Status)
        && (hasModule('sales_admin_settings') || hasModule('admin_unfinalize')));

    const canPostMasterInvoice = salesAccess.allows('edit') && (!data.IsPermanentlyLocked && data.AllocatedVehicleID
        && data.MasterInvoiceDocumentID && !data.IsHistorical && !data.MasterIncentiveAlreadyAccrued
        && ['Allocated','MasterInvoicePending','MasterInvoicePosted','ReadyForDelivery','DeliveryApproved','GatePassIssued','Delivered','Closed'].includes(data.Status)
        && hasModule('sales_master_settlement'));
    const canUploadMasterInvoice = salesAccess.allows('edit') && (!data.IsPermanentlyLocked && data.Status !== 'Cancelled' && !data.MasterInvoiceDocumentID
        && ['sales_master_settlement', 'sales_admin_settings', 'sales_gm'].some(role => hasModule(role)));

    // Owner ask 2026-09-11: the executive is stamped from whoever created the
    // booking and was never changeable. It drives "my bookings" and the
    // incentive workings, so a booking entered by the wrong person paid the
    // wrong person. Managers can reassign while the booking is live.
    const canChangeExecutive = salesAccess.allows('edit') && (!['Closed', 'Cancelled'].includes(data.Status)
        && (hasModule('sales_agm') || hasModule('sales_gm') || hasModule('sales_admin_settings')));

    // Gate Pass available immediately after allocation — no Master Invoice prerequisite.
    const canIssueGatePass = salesAccess.allows('edit') && (!data.IsExtremeHistorical && data.AllocatedVehicleID
        && ['Allocated', 'MasterInvoicePosted', 'ReadyForDelivery'].includes(data.Status)
        && (hasModule('sales_agm') || hasModule('sales_gm') || hasModule('sales_admin_settings')));

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1100, margin: '0 auto' }}>
            <ErpControlPanel
                title={
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        {data.BookingNo}
                        <Pill bg={sty.bg} col={sty.col}>{sty.label}</Pill>
                        {data.IsHistorical && <Pill bg="#f1f5f9" col="#475569">{data.IsExtremeHistorical ? 'Extreme Historical Booking' : 'Historical record'}</Pill>}
                        {data.IsHistorical && !data.BookingDate && <Pill bg="#fef3c7" col="#92400e">No booking date</Pill>}
                    </span>
                }
                subtitle={`${data.PartyName} · ${data.VariantCode} ${data.VariantName}`
                    + (data.DMSBookingNumber ? ` · DMS booking number: ${data.DMSBookingNumber}` : '')
                    + (data.IsExtremeHistorical ? ' ? plain data entry; no accounting or voucher matching' : data.IsHistorical
                        ? (data.BookingDate
                            ? ` · booked ${new Date(data.BookingDate).toLocaleDateString()}, entered afterwards — payments link to vouchers already in the ledger`
                            : ' · the date of the deal has not been recorded yet — payments link to vouchers already in the ledger')
                        : '')}
                actions={
                    <>
                        <button type="button" className="erp-btn erp-btn-sm" onClick={() => navigate('/sales/bookings')}>
                            <ArrowLeft size={14} /> Back
                        </button>
                        {canSetBookingDate && (
                            <button type="button"
                                    className={`erp-btn erp-btn-sm${data.BookingDate ? '' : ' erp-btn-primary'}`}
                                    onClick={() => setShowBookingDate(true)}>
                                <CalendarDays size={14} /> Change booking date
                            </button>
                        )}
                        {canDiscount && (
                            <button type="button" className="erp-btn erp-btn-sm" onClick={() => setShowDiscount(true)}>
                                Give discount
                            </button>
                        )}
                        {salesAccess.allows('edit') && !data.IsPermanentlyLocked && ['sales_executive', 'sales_agm', 'sales_gm', 'sales_admin_settings'].some(role => hasModule(role)) && (
                            <button type="button" className="erp-btn erp-btn-sm" onClick={() => setShowDeliveryMonth(true)}>
                                <CalendarDays size={14} /> Promised month
                            </button>
                        )}
                        {canDiscount && <button type="button" className="erp-btn erp-btn-sm" onClick={() => setShowMasterAgreement(true)}>
                            Master agreed amount
                        </button>}
                        {canCancel && (
                            <button type="button" className="erp-btn erp-btn-sm erp-btn-danger" onClick={() => setShowCancel(true)}>
                                <Ban size={14} /> {data.Status === 'Closed' ? 'Cancel closed booking' : 'Cancel'}
                            </button>
                        )}
                        <button type="button" className="erp-btn erp-btn-sm" onClick={load}>
                            <RefreshCw size={14} />
                        </button>
                    </>
                }
            />

            {data.BookingMonthLocked && <div role="status" style={{ padding: '12px 16px', background: '#eff6ff', border: '1px solid #93c5fd', borderRadius: 6 }}>
                <strong>Booking month locked.</strong> New bookings in this month, date changes, payment void requests and document deletion require Admin to unlock the month. You can upload new documents and continue allocation, Pay to Master and automatic voucher processing.
            </div>}

            {data.IsPermanentlyLocked && <div role="status" style={{ padding: '12px 16px', background: '#fff7ed', border: '1px solid #fdba74', borderRadius: 6 }}>
                <strong>Permanently locked.</strong> Booking details, payments, linked vouchers, documents and vehicle allocation cannot be changed, including by administrators.
            </div>}

            {msg && <FlashMsg msg={msg} />}
            <CustomerIdentityWarningList warnings={customerWarnings} />

            {notInGL.length > 0 && (
                <div style={{ padding: '11px 14px', borderRadius: 6, marginBottom: 12, fontSize: '0.84rem',
                              background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}>
                    <strong>This booking counts money that is not in the books.</strong>
                    {' '}{notInGL.map(p => `${p.VoucherNo || 'a voucher'} (${p.VoucherStatus}, ${fmtN(p.Amount)})`).join(', ')}
                    {notInGL.length === 1 ? ' is' : ' are'} no longer posted, but the payment is still counted —
                    so the booking shows {fmtN(data.AmountPaidToDate)} while {fmtN(paidInGL)} is actually in the GL.
                    <div style={{ marginTop: 5 }}>
                        Unfinalizing a voucher does not correct the booking. Either post it again, or void the
                        payment on this page, which does correct the total.
                    </div>
                </div>
            )}

            {/* Header card */}
            <div className="card">
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 24 }}>
                    <Block icon={User} title="Customer">
                        <div style={{ fontWeight: 600 }}>{data.PartyName}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{data.PartyType}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{data.PhoneOne}</div>
                        {data.CorporatePONumber && <div style={{ marginTop: 6, fontSize: '0.78rem' }}>PO: <strong>{data.CorporatePONumber}</strong></div>}
                        {!data.IsExtremeHistorical && <CustomerCoaPill partyId={data.PartyID} onLinked={load} />}
                        {!data.IsPermanentlyLocked && !data.IsExtremeHistorical && (user?.groupId === 1 || hasModule('sales_admin_settings')) && <button type="button" className="erp-btn erp-btn-sm" style={{ marginTop: 8 }} onClick={() => setShowEditCustomer(true)}>Edit customer details</button>}
                        {/* A booking taken against the wrong customer used to need
                            someone running a script (owner ask 2026-10-02). */}
                        {canChangeCustomer && (
                            <button onClick={() => setShowChangeCustomer(true)}
                                    style={{ marginTop: 8, fontSize: '0.74rem', background: 'none',
                                             border: '1px solid #cbd5e1', borderRadius: 4,
                                             padding: '3px 8px', cursor: 'pointer', color: '#475569' }}>
                                Change customer
                            </button>
                        )}
                    </Block>
                    <Block icon={Car} title="Vehicle">
                        <div style={{ fontWeight: 600 }}>{data.BrandName} · {data.ModelCode}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{data.VariantCode} {data.VariantName}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Wholesale PKR {fmtN(data.WholesalePrice)}</div>
                        <div style={{ fontSize: '0.8rem', marginTop: 6 }}>Promised delivery: <strong>{formatDeliveryMonth(data.PromisedDeliveryMonth)}</strong></div>
                        {data.AllocatedChasisNo && (
                            <div style={{ marginTop: 6, padding: 6, background: '#dcfce7', borderRadius: 4, fontSize: '0.78rem' }}>
                                Chassis: <strong style={{ fontFamily: 'monospace' }}>{data.AllocatedChasisNo}</strong>
                                {data.AllocatedColor && <span> · {data.AllocatedColor}</span>}
                            </div>
                        )}
                                            {canSwapVehicle && (
                            <button onClick={() => setShowSwapVehicle(true)}
                                    style={{ marginTop: 8, fontSize: '0.74rem', background: 'none',
                                             border: '1px solid #cbd5e1', borderRadius: 4,
                                             padding: '3px 8px', cursor: 'pointer', color: '#475569' }}>
                                Change vehicle
                            </button>
                        )}
                    </Block>
                    <Block icon={Briefcase} title="Sales Executive">
                        <div style={{ fontWeight: 600 }}>{(data.SalesExecutiveName || '').trim() || '—'}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>Created {new Date(data.CreatedAt).toLocaleString()}</div>
                        {canChangeExecutive && (
                            <button type="button" onClick={() => setShowExecutive(true)}
                                style={{ marginTop: 6, background: 'none', border: 'none', padding: 0,
                                         color: '#1d4ed8', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>
                                Change executive
                            </button>
                        )}
                    </Block>
                </div>

                {/* Money row */}
                <div style={{ marginTop: 16, padding: 14, background: '#f8fafc', borderRadius: 8, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 16 }}>
                    <Stat label="Set Price (Vehicle)" value={fmtN(data.NegotiatedPrice)} color="#1e40af" />
                    {data.MasterIncentiveRateID && <Stat label="Master incentive (booking)" value={fmtN(data.MasterIncentiveAmount)} color="#1e40af" sub={data.Status === 'Cancelled' ? 'Incentive reversed / draft voided' : 'Accounts finalizes the incentive voucher'} />}
                    {Number(data.DiscountAmount) > 0 && <Stat label="Discount given" value={fmtN(data.DiscountAmount)} color="#b91c1c" />}
                    {data.PremiumAmount > 0 && <Stat label="Premium (on top)" value={fmtN(data.PremiumAmount)} color="#7c3aed" sub="+ additive" />}
                    <Stat label="Customer Total" value={fmtN((data.NegotiatedPrice || 0) + (data.PremiumAmount || 0))} color="#0f172a" sub="vehicle + premium" />
                    <Stat label="Vehicle Paid" value={fmtN(data.AmountPaidToDate)}
                          color={paidMismatch ? '#b45309' : '#15803d'}
                          sub={paidMismatch
                              ? `only ${fmtN(paidInGL)} is in the books`
                              : `${paidPct.toFixed(1)}% of set price`} />
                    <Stat label={vehicleRemaining < 0 ? 'Vehicle Overpaid' : 'Vehicle Remaining'} value={fmtN(Math.abs(vehicleRemaining))} color={vehicleRemaining > 0 ? '#b45309' : '#94a3b8'} />
                    <Stat label="Paid to Master" value={fmtN(data.AmountPaidToMaster)} color="#0e7490"
                          sub={`of ${fmtN(definedRate)} ${data.MasterAgreedAmount ? 'agreed Master amount' : 'due to Master'}`} />
                </div>

                {/* Progress bar */}
                <div style={{ marginTop: 10, height: 8, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(100, paidPct)}%`, height: '100%', background: paidPct >= 100 ? '#15803d' : '#1e40af', transition: 'width .3s' }} />
                </div>
            </div>

            {/* Workflow actions row */}
            {(canAllocate || canPayMaster || canPostMasterInvoice || canUploadMasterInvoice || canIssueGatePass
              || masterDrafts.length > 0 || canManageReferences || canApproveHistoricalMaster) && (
                <div className="card" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>Next steps:</div>
                    {canManageReferences && <button className="btn-sm" onClick={() => setShowVoucherReferences(true)}><Link2 size={14} /> Voucher references</button>}
                    {canApproveHistoricalMaster && <button className="btn-sm" onClick={() => setShowMasterApproval(true)}>Approve Master payment</button>}
                    {data.IsHistorical && Number(data.HistoricalMasterApprovedAmount)>0 && <span style={{ fontSize: '0.8rem', color: '#166534' }}>Master payment approved: PKR {fmtN(data.HistoricalMasterApprovedAmount)} · voucher matching optional</span>}
                    {canAllocate && (
                        <button onClick={() => setShowAllocate(true)}
                            style={{ padding: '8px 14px', background: '#1e40af', color: 'white', border: 'none', borderRadius: 6, fontWeight: 600, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <Link2 size={14} /> Allocate Vehicle
                        </button>
                    )}
                    {masterDrafts.length > 0 && (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8,
                                      padding: '7px 12px', borderRadius: 6, fontSize: '0.8rem',
                                      background: '#fef3c7', border: '1px solid #fcd34d', color: '#92400e' }}>
                            Paid to Master — {masterDrafts.map(m => m.VoucherNo).join(', ')} is waiting to be
                            posted ({fmtN(masterDraftTotal)}). It counts once the voucher is posted.
                        </div>
                    )}

                    {canPayMaster && (
                        <button onClick={() => setShowPayMaster(true)}
                            title={data.IsHistorical
                                ? 'This money left the bank before DealerDesk — match it to the voucher already in the ledger'
                                : 'Post the payment forwarded to Master Motors'}
                            style={{ padding: '8px 14px', background: '#0e7490', color: 'white', border: 'none', borderRadius: 6, fontWeight: 600, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            {data.IsHistorical
                                ? <><Link2 size={14} /> Match Master Payment</>
                                : <><CreditCard size={14} /> Pay Master Motors</>}
                        </button>
                    )}
                    {canUploadMasterInvoice && <button className="erp-btn erp-btn-primary" onClick={() => setShowMasterInvoiceUpload(true)}>
                        <FileCheck2 size={14} /> Record Master Invoice
                    </button>}
                    {canPostMasterInvoice && (
                        <button onClick={() => setShowMasterInvoice(true)}
                            style={{ padding: '8px 14px', background: '#7c3aed', color: 'white', border: 'none', borderRadius: 6, fontWeight: 600, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <FileCheck2 size={14} /> Process Master Incentive
                        </button>
                    )}
                    {canIssueGatePass && (
                        <button onClick={() => setShowGatePass(true)}
                            style={{ padding: '8px 14px', background: '#15803d', color: 'white', border: 'none', borderRadius: 6, fontWeight: 600, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <Send size={14} /> Issue Gate Pass
                        </button>
                    )}
                </div>
            )}

            {data.GatePassIssuedAt && data.Status !== 'Cancelled' && serviceAccess.allows('insert') && <div className="card"><strong>Customer services after delivery</strong><div style={{display:'flex',gap:10,marginTop:10,flexWrap:'wrap'}}>{['Insurance','Tracker','Registration'].map(service=><Link className="erp-btn" key={service} to={`/sales/booking-services?bookingId=${data.BookingID}&service=${service}`}>{service}</Link>)}</div></div>}
            {/* Documents panel */}
            {data.MasterInvoiceDocumentID && <div className="card" style={{border:'1px solid #bbf7d0',background:'#f0fdf4'}}>
                <strong>Master invoice uploaded ✓</strong>
                {data.IsHistorical && <div style={{fontSize:12,marginTop:4}}>Historical booking — invoice record only; no Master incentive accrual.</div>}
                <div style={{marginTop:6}}>Invoice <strong>{data.MasterInvoiceNo}</strong> · Date {String(data.MasterInvoiceDate).slice(0,10)} · {data.MasterInvoiceRecordedByName}</div>
                <a href={`/${data.MasterInvoiceFilePath}`} target="_blank" rel="noreferrer" style={{display:'inline-block',marginTop:6,color:'#1e40af',textDecoration:'underline'}}>
                    View / download {data.MasterInvoiceFileName}
                </a>
            </div>}
            <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <h3 style={{ margin: 0, fontSize: '1rem' }}>
                        <Paperclip size={16} style={{ display: 'inline', verticalAlign: 'middle' }} /> Documents ({documents.filter(d => !d.DeletedAt).length})
                    </h3>
                    {canUploadDocs && (
                        <button className="btn" onClick={() => setShowUploadDoc(true)}>
                            <Upload size={14} /> Upload Document
                        </button>
                    )}
                </div>

                {/* Required-doc checklist */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    {['ProofOfPayment', 'PBO', 'CNIC', 'AuthorityLetter', 'VehicleDeliveryAcceptance'].map(t => {
                        const has = hasDoc(t);
                        // CNIC is always required to allocate (customer KYC).
                        // PBO is CONDITIONAL — it is the order raised with Master
                        // for a specific unit, so an open-allocation vehicle has
                        // none and does not need one (owner 2026-09-11).
                        const required    = t === 'CNIC' || t === 'VehicleDeliveryAcceptance';
                        const conditional = t === 'PBO';
                        const tone = has ? 'ok' : required ? 'bad' : conditional ? 'warn' : 'idle';
                        const sty = {
                            ok:   { bg: '#dcfce7', col: '#15803d', bd: '#bbf7d0', mark: '✓' },
                            bad:  { bg: '#fef2f2', col: '#b91c1c', bd: '#fecaca', mark: '✕' },
                            warn: { bg: '#fffbeb', col: '#b45309', bd: '#fde68a', mark: '!' },
                            idle: { bg: '#f1f5f9', col: '#64748b', bd: '#e2e8f0', mark: '○' },
                        }[tone];
                        return (
                            <div key={t} title={conditional && !has
                                    ? 'Needed only when allocating a Booked vehicle — an open-allocation unit has no PBO.'
                                    : undefined}
                                 style={{
                                padding: '6px 10px', borderRadius: 6, fontSize: '0.78rem', fontWeight: 600,
                                background: sty.bg, color: sty.col, border: '1px solid ' + sty.bd,
                                display: 'flex', alignItems: 'center', gap: 6,
                            }}>
                                {sty.mark} {t==='VehicleDeliveryAcceptance'?'Vehicle Delivery Acceptance Certificate':t}
                                {!has && required    && <span style={{ fontSize: '0.7rem' }}>{t==='VehicleDeliveryAcceptance'?'(required for gate pass)':'(required for allocation)'}</span>}
                                {!has && conditional && <span style={{ fontSize: '0.7rem' }}>(only for booked units)</span>}
                            </div>
                        );
                    })}
                </div>

                {canUploadDocs && (
                    <div style={{ marginBottom: 12 }}>
                        <BookingDocumentDrop
                            bookingId={id}
                            types={['PBO', 'CNIC', 'AuthorityLetter', 'ProofOfPayment', 'VehicleDeliveryAcceptance', 'Other']}
                            onUploaded={(results) => {
                                const ok = results.filter(x => x.ok).length;
                                if (ok) flash('ok', `${ok} document${ok === 1 ? '' : 's'} uploaded`);
                                if (ok) load();
                            }} />
                    </div>
                )}

                {documents.filter(d => !d.DeletedAt).length === 0 ? (
                    <div style={{ padding: 16, color: '#94a3b8', textAlign: 'center', fontSize: '0.85rem' }}>No documents uploaded yet.</div>
                ) : (
                    <table style={{ width: '100%', fontSize: '0.82rem' }}>
                        <thead><tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <Th>Type</Th><Th>Description</Th><Th>File</Th><Th>Uploaded</Th><Th>Actions</Th>
                        </tr></thead>
                        <tbody>
                            {documents.filter(d => !d.DeletedAt).map(d => (
                                <tr key={d.DocumentID} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <Td>
                                        <Pill bg={d.DocType === 'ProofOfPayment' ? '#dcfce7' : d.DocType === 'PBO' || d.DocType === 'CNIC' ? '#dbeafe' : '#f1f5f9'}
                                              col={d.DocType === 'ProofOfPayment' ? '#15803d' : d.DocType === 'PBO' || d.DocType === 'CNIC' ? '#1e40af' : '#475569'}>{d.DocType}</Pill>
                                    </Td>
                                    <Td>{d.Description}</Td>
                                    <Td>
                                        <a href={`/${d.FilePath}`} target="_blank" rel="noreferrer"
                                            style={{ color: '#1e40af', textDecoration: 'underline', fontSize: '0.78rem' }}>
                                            {d.OriginalFileName} ({Math.round(d.SizeBytes / 1024)} KB)
                                        </a>
                                    </Td>
                                    <Td style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                                        {d.UploadedByName}<br />{new Date(d.UploadedAt).toLocaleDateString()}
                                    </Td>
                                    <Td>
                                        <button className="btn-icon" title={data.BookingMonthLocked ? "Admin must unlock this booking month before deleting documents" : "Delete document"} disabled={!salesAccess.allows('delete') || data.BookingMonthLocked || data.IsPermanentlyLocked}
                                            onClick={async () => {
                                                const ok = await confirmAction({
                                                    title: 'Delete document?',
                                                    message: `Delete this ${d.DocType} document from the booking record?`,
                                                    confirmLabel: 'Delete',
                                                    tone: 'danger'
                                                });
                                                if (!ok) return;
                                                try { await axios.delete(`${API}/sales/bookings/${id}/documents/${d.DocumentID}`); flash('ok', 'Deleted'); load(); }
                                                catch (e) { flash('err', e.response?.data?.error || e.message); }
                                            }}
                                            style={{ color: '#b91c1c' }}><Trash2 size={14} /></button>
                                    </Td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {data.IsExtremeHistorical && <div className="card">
                <strong>Extreme Historical Booking ? plain data entry</strong>
                <p>No vouchers, ledger entries or incentives are created for this booking.</p>
                {data.HistoricalVoucherReference && <p>Old voucher reference: {data.HistoricalVoucherReference}</p>}
                {data.HistoricalEntryNotes && <p style={{ whiteSpace: 'pre-wrap' }}>{data.HistoricalEntryNotes}</p>}
            </div>}

            {/* Two-column: payments | timeline */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <h3 style={{ margin: 0, fontSize: '1rem' }}><DollarSign size={16} style={{ display: 'inline', verticalAlign: 'middle' }} /> Payments ({data.payments?.length || 0})</h3>
                        {canPay && (data.IsHistorical
                            ? <button className="btn" onClick={() => setShowHistPayment(true)}><Plus size={14} /> Record payment</button>
                            : <button className="btn" onClick={() => setShowPayment(true)}><Plus size={14} /> Record</button>)}
                    </div>
                    {data.payments?.length === 0 ? (
                        <div style={{ padding: 20, color: '#94a3b8', textAlign: 'center', fontSize: '0.85rem' }}>No payments yet</div>
                    ) : (
                        <table style={{ width: '100%', fontSize: '0.82rem' }}>
                            <thead><tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                                <Th>Date</Th><Th>Path</Th><Th>Mode</Th><Th align="right">Amount</Th><Th>Voucher</Th>
                                {canRequestVoid && <Th></Th>}
                            </tr></thead>
                            <tbody>
                                {data.payments?.map(p => {
                                  const voided = p.Status === 'Reversed';
                                  const vreq = openVoidFor(p.PaymentID);
                                  // A finalized voucher is never voided — that correction goes through unfinalize.
                                  // A linked voucher is exempt: it was already in the ledger, and voiding a
                                  // historical payment only removes the link.
                                  // A REVERSED voucher is not "finalized" for this
                                  // purpose: the GL correction has already been made,
                                  // and the payment still needs taking off the booking.
                                  // Treating it as finalized left the row showing
                                  // "Finalized" with nothing to click, while the money
                                  // stayed counted (owner report 2026-10-02, BRV-2010).
                                  const finalizedVoucher = !p.IsLinkedVoucher && !!p.VoucherStatus
                                      && p.VoucherStatus !== 'Draft' && p.VoucherStatus !== 'Reversed';
                                  const reversedVoucher = !p.IsLinkedVoucher && p.VoucherStatus === 'Reversed';
                                  return (
                                    <tr key={p.PaymentID} style={{ borderBottom: '1px solid #f1f5f9', opacity: voided ? 0.65 : 1 }}>
                                        <Td style={{ fontSize: '0.75rem' }}>{new Date(p.ReceivedAt).toLocaleString()}</Td>
                                        <Td>{p.PaymentPath}</Td>
                                        <Td>{p.PaymentMode}</Td>
                                        <Td align="right" style={{ fontWeight: 600, color: voided ? '#94a3b8' : '#15803d', textDecoration: voided ? 'line-through' : 'none' }}>{fmtN(p.Amount)}</Td>
                                        <Td>
                                            {voided ? (
                                                <span title={p.ReversalReason || 'Voided'}
                                                      style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b91c1c' }}>Voided</span>
                                            ) : p.VoucherID ? (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                                    <a href={`/vouchers/${p.PaymentMode === 'Cash' ? 'crv' : 'brv'}?id=${p.VoucherID}&print=1`}
                                                       target="_blank" rel="noreferrer"
                                                       title={p.IsLinkedVoucher ? `${p.VoucherNo} — already in the ledger, linked to this payment` : `Print ${p.VoucherNo}`}
                                                       style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0f766e', textDecoration: 'none', fontSize: '0.75rem', fontWeight: 600 }}>
                                                        <Printer size={12} /> {p.VoucherNo || 'Print'}
                                                    </a>
                                                    {p.IsLinkedVoucher && (
                                                        <span title="Already in the ledger before this booking was entered — linked, not posted by DealerDesk"
                                                              style={{ fontSize: '0.68rem', color: '#94a3b8' }}>linked</span>
                                                    )}
                                                </span>
                                            ) : data.IsExtremeHistorical ? (<span style={{ color: '#64748b', fontSize: 12 }}>Plain record</span>) : data.IsHistorical ? (
                                                <Link to={`/sales/historical-links?bookingId=${data.BookingID}`}
                                                      title="Link this payment to the voucher already posted in the ledger"
                                                      style={{ color: '#b45309', fontSize: '0.72rem', fontWeight: 700, textDecoration: 'none' }}>
                                                    Not linked →
                                                </Link>
                                            ) : (
                                                <span style={{ color: '#94a3b8', fontSize: '0.72rem' }} title="GL voucher was not posted (system accounts may not be mapped)">—</span>
                                            )}
                                        </Td>
                                        {canRequestVoid && (
                                            <Td align="right">
                                                {vreq ? (
                                                    <Link to="/sales/payment-voids"
                                                          title={`Requested by ${vreq.ProposerName}: ${vreq.ProposalReason}`}
                                                          style={{ fontSize: '0.7rem', fontWeight: 700, textDecoration: 'none',
                                                                   color: vreq.Status === 'Pending' ? '#92400e' : '#1e40af' }}>
                                                        {vreq.Status === 'Pending' ? 'Void: awaiting AM' : 'Void: awaiting admin'}
                                                    </Link>
                                                ) : finalizedVoucher ? (
                                                    <span title={`Voucher ${p.VoucherNo} is finalized (${p.VoucherStatus}). A finalized voucher cannot be voided — request an unfinalize for it instead.`}
                                                          style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 600 }}>
                                                        Finalized
                                                    </span>
                                                ) : !voided && (
                                                    <button type="button" onClick={() => { setVoidFor(p); setVoidReason(''); setVoidErr(null); }}
                                                            title={reversedVoucher
                                                                ? `${p.VoucherNo} has already been reversed in the ledger. Voiding takes the payment off the booking so it stops being counted.`
                                                                : 'Ask for this payment to be voided — it was recorded by mistake'}
                                                            style={{ background: 'none', border: `1px solid ${reversedVoucher ? '#fcd34d' : '#fecaca'}`, color: reversedVoucher ? '#92400e' : '#b91c1c', borderRadius: 6, padding: '2px 8px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                                                        {reversedVoucher ? 'Void (reversed)' : 'Request void'}
                                                    </button>
                                                )}
                                            </Td>
                                        )}
                                    </tr>
                                  );
                                })}
                            </tbody>
                        </table>
                    )}

                    {/* Money forwarded to Master Motors against this booking.
                        Pay Master writes no payment row of its own — the
                        voucher is the record — so these come from the vouchers
                        themselves (owner ask 2026-09-18). */}
                    {data.masterPayments?.length > 0 && (
                        <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px dashed #cbd5e1' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
                                <h4 style={{ margin: 0, fontSize: '0.85rem', color: '#0e7490' }}>
                                    Paid to Master ({data.masterPayments.length})
                                </h4>
                                <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                                    {/* Only what actually reached the GL. This used to add up
                                        every row, so a reversal was counted as a second payment
                                        and -- now Pay Master leaves a draft -- an unposted one
                                        looked paid. */}
                                    Total PKR {fmtN(data.masterPayments
                                        .filter(m => m.CountsAsPaid)
                                        .reduce((s, m) => s + Number(m.TotalAmount || 0), 0))}
                                    {data.masterPayments.some(m => !m.CountsAsPaid) && (
                                        <span style={{ fontWeight: 400, color: '#92400e', marginLeft: 8 }}>
                                            · {data.masterPayments.filter(m => !m.CountsAsPaid).length} not counted
                                            (draft or reversed)
                                        </span>
                                    )}
                                </span>
                            </div>
                            <table style={{ width: '100%', fontSize: '0.82rem' }}>
                                <thead><tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                                    <Th>Date</Th><Th>Mode</Th><Th align="right">Amount</Th><Th>Voucher</Th><Th>Void</Th>
                                </tr></thead>
                                <tbody>
                                    {data.masterPayments.map(m => {
                                        const isCash = m.VoucherType === 'CPV';
                                        const openVoid = ['PENDING', 'AM_APPROVED'].includes(m.VoidRequestStatus);
                                        const canVoidRow = canVoidMasterPayment && !m.ReversesVoucherID
                                            && ['Draft', 'Posted'].includes(m.Status);
                                        return (
                                            <tr key={m.VoucherID} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                                <Td style={{ fontSize: '0.75rem' }}>{new Date(m.VoucherDate).toLocaleString()}</Td>
                                                <Td>{isCash ? 'Cash' : 'Bank'}</Td>
                                                <Td align="right" style={{ fontWeight: 600, color: '#0e7490' }}>{fmtN(m.TotalAmount)}</Td>
                                                <Td>
                                                    <a href={`/vouchers/${isCash ? 'cpv' : 'bpv'}?id=${m.VoucherID}&print=1`}
                                                       target="_blank" rel="noreferrer"
                                                       title={m.Remarks || `Print ${m.VoucherNo}`}
                                                       style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0f766e', textDecoration: 'none', fontSize: '0.75rem', fontWeight: 600 }}>
                                                        <Printer size={12} /> {m.VoucherNo}
                                                    </a>
                                                    {m.Status && m.Status !== 'Posted' && (
                                                        <span style={{ marginLeft: 6, fontSize: '0.7rem', color: '#92400e' }}>{m.Status}</span>
                                                    )}
                                                </Td>
                                                <Td align="right">
                                                    {openVoid ? (
                                                        <span title="The Accounts Manager approves the request, then an admin completes it from Unfinalize Requests."
                                                              style={{ fontSize: '0.7rem', fontWeight: 700,
                                                                       color: m.VoidRequestStatus === 'PENDING' ? '#92400e' : '#1e40af' }}>
                                                            {m.VoidRequestStatus === 'PENDING' ? 'Void: awaiting AM' : 'Void: awaiting admin'}
                                                        </span>
                                                    ) : canVoidRow ? (
                                                        <button type="button"
                                                                onClick={() => { setMasterVoidFor(m); setMasterVoidReason(''); setMasterVoidErr(null); }}
                                                                title={m.Status === 'Posted'
                                                                    ? 'Request approval to reverse this Master Motors payment'
                                                                    : 'Void this draft Master Motors payment so a new payment can be made'}
                                                                style={{ background: 'none', border: '1px solid #fecaca', color: '#b91c1c',
                                                                         borderRadius: 6, padding: '2px 8px', fontSize: '0.72rem',
                                                                         fontWeight: 700, cursor: 'pointer' }}>
                                                            {m.Status === 'Posted' ? 'Request Void' : 'Void'}
                                                        </button>
                                                    ) : null}
                                                </Td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {masterVoidFor && (
                        <Shell title={`${masterVoidFor.Status === 'Posted' ? 'Request void' : 'Void'} Master payment ${masterVoidFor.VoucherNo}`} onClose={closeMasterVoid}>
                            {masterVoidErr && <Err>{masterVoidErr}</Err>}
                            <div style={{ padding: 10, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6,
                                          marginBottom: 12, fontSize: '0.82rem', color: '#9a3412' }}>
                                {masterVoidFor.Status === 'Posted' ? (
                                    <>
                                        This payment of PKR {fmtN(masterVoidFor.TotalAmount)} is posted.
                                        The <strong>Accounts Manager</strong> must approve the void, then an <strong>admin</strong>
                                        {' '}completes it from <strong>Unfinalize Requests</strong>.
                                        The payment stays counted until its voucher is reversed.
                                        Once completed, <strong>Make Payment to Master Motors</strong> becomes available for the remaining amount.
                                    </>
                                ) : (
                                    <>
                                        This removes draft voucher <strong>{masterVoidFor.VoucherNo}</strong> for PKR {fmtN(masterVoidFor.TotalAmount)}.
                                        You can then use <strong>Make Payment to Master Motors</strong> to create a replacement payment.
                                    </>
                                )}
                            </div>
                            <Field label="Why should this Master payment be voided? *">
                                <textarea rows={3} value={masterVoidReason}
                                          onChange={e => { setMasterVoidReason(e.target.value); setMasterVoidErr(null); }}
                                          style={{ ...inputStyle, resize: 'vertical' }} disabled={masterVoidBusy}
                                          placeholder="e.g. wrong bank account or entered twice" />
                            </Field>
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                                <button className="btn-sm" onClick={closeMasterVoid} disabled={masterVoidBusy}>Cancel</button>
                                <button className="btn" disabled={masterVoidBusy || masterVoidReason.trim().length < 5}
                                        onClick={submitMasterVoid} style={{ background: '#b91c1c' }}>
                                    {masterVoidBusy ? 'Submitting...' : masterVoidFor.Status === 'Posted' ? 'Send for approval' : 'Void Master Payment'}
                                </button>
                            </div>
                        </Shell>
                    )}

                    {voidFor && (
                        <Shell title={`Request void — payment of PKR ${fmtN(voidFor.Amount)}`} onClose={closeVoid}>
                            {voidErr && <Err>{voidErr}</Err>}
                            <div style={{ padding: 10, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6, marginBottom: 12, fontSize: '0.82rem', color: '#9a3412' }}>
                                Nothing changes yet. The request goes to the <strong>Accounts Manager</strong> for approval,
                                and an <strong>admin</strong> executes it from Sales › Payment Voids. Only then is the payment
                                marked Voided and the booking's paid total reduced by PKR {fmtN(voidFor.Amount)}
                                {/* A reversed voucher is NOT removed -- it is posted history, and the
                                    ledger has already been corrected. Saying it would be deleted was
                                    wrong and alarming. */}
                                {voidFor.VoucherStatus === 'Reversed'
                                    ? `. ${voidFor.VoucherNo} has already been reversed in the ledger and stays exactly as it is — this only takes the payment off the booking.`
                                    : voidFor.VoucherNo ? `, and draft voucher ${voidFor.VoucherNo} removed.` : '.'}
                                {voidFor.VoucherStatus !== 'Reversed' && (
                                    <> A voucher that has already been posted cannot be voided — that one needs an unfinalize.</>
                                )}
                            </div>
                            <Field label="Why should this payment be voided? *">
                                <textarea rows={3} value={voidReason} onChange={e => setVoidReason(e.target.value)}
                                          style={{ ...inputStyle, resize: 'vertical' }}
                                          placeholder="e.g. entered twice by mistake" />
                            </Field>
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                                <button className="btn-sm" onClick={closeVoid}>Cancel</button>
                                <button className="btn" disabled={voidBusy || voidReason.trim().length < 5}
                                        onClick={submitVoid} style={{ background: '#b91c1c' }}>
                                    {voidBusy ? 'Sending…' : 'Send for approval'}
                                </button>
                            </div>
                        </Shell>
                    )}
                </div>

                <div className="card">
                    <h3 style={{ marginTop: 0, fontSize: '1rem' }}><Clock size={16} style={{ display: 'inline', verticalAlign: 'middle' }} /> Activity Timeline</h3>
                    <div style={{ maxHeight: 400, overflowY: 'auto' }}>
                        {data.transitions?.map(t => (
                            <div key={t.TransitionID} style={{ padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                                <div style={{ fontSize: '0.85rem' }}>
                                    <span style={{ color: '#94a3b8' }}>{t.FromState}</span> →{' '}
                                    <strong>{t.ToState}</strong>
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: 2 }}>
                                    {t.ActorName} {t.ActorRole && `(${t.ActorRole})`} · {new Date(t.At).toLocaleString()}
                                </div>
                                {t.Reason && <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: 4 }}>{t.Reason}</div>}
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Negotiations history if any */}
            {data.negotiations?.length > 0 && (
                <div className="card">
                    <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Discount History</h3>
                    <table style={{ width: '100%', fontSize: '0.82rem' }}>
                        <thead><tr style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <Th>Proposed</Th><Th align="right">Standard</Th><Th align="right">Proposed Price</Th>
                            <Th align="right">Discount</Th><Th>Status</Th><Th>Reason / Decision</Th>
                        </tr></thead>
                        <tbody>
                            {data.negotiations.map(n => (
                                <tr key={n.RequestID} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <Td style={{ fontSize: '0.75rem' }}>{new Date(n.ProposedAt).toLocaleString()}<div style={{ color: '#94a3b8' }}>by {n.ProposerName}</div></Td>
                                    <Td align="right">{fmtN(n.StandardPrice)}</Td>
                                    <Td align="right" style={{ fontWeight: 600 }}>{fmtN(n.ProposedPrice)}</Td>
                                    <Td align="right" style={{ color: '#b91c1c' }}>{fmtN(n.DiscountAmount)}<div style={{ fontSize: '0.7rem' }}>{Number(n.DiscountPct).toFixed(2)}%</div></Td>
                                    <Td>
                                        <span style={{ color: n.Status === 'Approved' ? '#15803d' : n.Status === 'Rejected' ? '#b91c1c' : '#b45309', fontWeight: 600, fontSize: '0.78rem' }}>{n.Status}</span>
                                        {n.ApproverName && <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>by {n.ApproverName}</div>}
                                    </Td>
                                    <Td style={{ fontSize: '0.78rem', maxWidth: 320 }}>{n.Reason || n.ApproverComments}</Td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {showPayment && (
                <PaymentModal booking={data}
                    onClose={() => setShowPayment(false)}
                    onSaved={() => { setShowPayment(false); flash('ok', 'Payment recorded'); load(); }} />
            )}

            {showHistPayment && (
                <HistoricalPaymentModal booking={data}
                    onClose={() => setShowHistPayment(false)}
                    onSaved={(text) => { setShowHistPayment(false); flash('ok', text || 'Payment recorded'); load(); }} />
            )}


            {showBookingDate && (
                <BookingDateModal booking={data}
                    onClose={() => setShowBookingDate(false)}
                    onSaved={() => { setShowBookingDate(false); flash('ok', 'Booking date saved'); load(); }} />
            )}
            {showDeliveryMonth && <BookingDeliveryMonthModal booking={data}
                onClose={() => setShowDeliveryMonth(false)}
                onSaved={() => { setShowDeliveryMonth(false); flash('ok', 'Promised delivery month saved'); load(); }} />}
            {showCancel && (
                <CancelModal booking={data}
                    onClose={() => setShowCancel(false)}
                    onSaved={() => { setShowCancel(false); flash('ok', 'Cancelled'); load(); }} />
            )}
            {showAllocate && (
                <AllocateModal booking={data}
                    onClose={() => setShowAllocate(false)}
                    onSaved={() => { setShowAllocate(false); flash('ok', 'Vehicle allocated'); load(); }} />
            )}
            {showSwapVehicle && (
                <SwapVehicleModal
                    booking={data}
                    onClose={() => setShowSwapVehicle(false)}
                    onDone={(msg) => { setShowSwapVehicle(false); flash('ok', msg); load(); }}
                />
            )}

            {showEditCustomer && <EditSalesCustomerModal bookingId={id} onClose={() => setShowEditCustomer(false)}
                onDone={result => { setShowEditCustomer(false); setCustomerWarnings(result.warnings || []); flash('ok', result.message); load(); }} />}
            {showChangeCustomer && (
                <ChangeCustomerModal
                    booking={data}
                    onClose={() => setShowChangeCustomer(false)}
                    onDone={(msg) => { setShowChangeCustomer(false); flash('ok', msg); load(); }}
                />
            )}

            {showVoucherReferences && data.IsHistorical && <HistoricalVoucherReferencesModal booking={data} onClose={() => setShowVoucherReferences(false)} />}
            {showDiscount && <BookingDiscountModal booking={data} onClose={() => setShowDiscount(false)}
                onSaved={message => { setShowDiscount(false); flash('ok', message); load(); }} />}
            {showMasterAgreement && <MasterAgreedAmountModal booking={data} onClose={() => setShowMasterAgreement(false)}
                onSaved={message => { setShowMasterAgreement(false); flash('ok', message); load(); }} />}
            {showMasterApproval && <HistoricalMasterApprovalModal booking={data} onClose={() => setShowMasterApproval(false)}
                onSaved={message => { setShowMasterApproval(false); flash('ok',message); load(); }} />}
            {showPayMaster && data.IsHistorical && (
                <LinkMasterVoucherModal booking={data} stillOwed={masterStillOwed}
                    onClose={() => setShowPayMaster(false)}
                    onSaved={(msg) => { setShowPayMaster(false); flash('ok', msg); load(); }} />
            )}
            {showPayMaster && !data.IsHistorical && (
                <PayMasterModal booking={data}
                    onClose={() => setShowPayMaster(false)}
                    onSaved={(out) => { setShowPayMaster(false); flash('ok', `Master paid — voucher ${out.VoucherNo}`); load(); }} />
            )}
            {showMasterInvoice && (
                <MasterInvoiceModal booking={data}
                    onClose={() => setShowMasterInvoice(false)}
                    onSaved={(out) => { setShowMasterInvoice(false); flash('ok', `Master incentive processed${out.IncentiveAccrued?.total ? ` — accrued PKR ${Number(out.IncentiveAccrued.total).toLocaleString()}` : ''}`); load(); }} />
            )}
            {showMasterInvoiceUpload && <MasterInvoiceUploadModal booking={data}
                onClose={() => setShowMasterInvoiceUpload(false)}
                onSaved={() => { setShowMasterInvoiceUpload(false); flash('ok','Master invoice uploaded and recorded'); load(); }} />}
            {showGatePass && (
                <GatePassModal booking={data}
                    onClose={() => setShowGatePass(false)}
                    onSaved={() => { setShowGatePass(false); flash('ok', 'Gate pass issued — booking closed'); load(); }} />
            )}
            {showExecutive && (
                <ChangeExecutiveModal booking={data}
                    onClose={() => setShowExecutive(false)}
                    onSaved={(name) => { setShowExecutive(false); flash('ok', `Sales executive changed to ${name}`); load(); }} />
            )}
            {showUploadDoc && (
                <UploadDocModal bookingId={id}
                    onClose={() => setShowUploadDoc(false)}
                    onSaved={() => { setShowUploadDoc(false); flash('ok', 'Document uploaded'); load(); }} />
            )}
        </div>
    );
}

function UploadDocModal({ bookingId, onClose, onSaved }) {
    const [docType, setDocType] = useState('PBO');
    const [description, setDescription] = useState('');
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [scanBusy, setScanBusy] = useState(false);
    const [err, setErr] = useState(null);

    const DOC_TYPES = [
        { value: 'PBO', label: 'PBO (Purchase Booking Order)', hint: 'Required for allocation' },
        { value: 'CNIC', label: 'CNIC (Customer ID Card)', hint: 'Required for allocation' },
        { value:'VehicleDeliveryAcceptance',label:'Vehicle Delivery Acceptance Certificate',hint:'Mandatory before issuing the vehicle gate pass' },
        { value: 'AuthorityLetter', label: 'Authority Letter', hint: 'For corporate bookings' },
        { value: 'ProofOfPayment', label: 'Proof of Payment', hint: 'Tip: prefer attaching via the Payment form so it links to the payment row' },
        { value: 'Other', label: 'Other', hint: 'Any other supporting document' },
    ];
    const save = async () => {
        if (scanBusy || busy) return;
        if (!file) { setErr('File is required.'); return; }
        if (description.trim().length < 5) { setErr('Description is required (min 5 chars).'); return; }
        setBusy(true); setErr(null);
        try {
            const fd = new FormData();
            fd.append('DocType', docType);
            fd.append('Description', description.trim());
            fd.append('file', file);
            await axios.post(`${API}/sales/bookings/${bookingId}/documents`, fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            onSaved();
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    const selectedHint = DOC_TYPES.find(d => d.value === docType)?.hint;

    return (
        <Shell title="Upload Booking Document" onClose={onClose}>
            {err && <Err>{err}</Err>}
            <p style={{ fontSize: '0.85rem', color: '#475569' }}>
                Attach supporting paperwork. <strong>PBO</strong> and <strong>CNIC</strong> are mandatory before this booking can be allocated.
            </p>
            <Field label="Document Type *">
                <select value={docType} onChange={e => setDocType(e.target.value)} style={inputStyle}>
                    {DOC_TYPES.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
                {selectedHint && <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 4 }}>{selectedHint}</div>}
            </Field>
            <Field label="Description * (min 5 chars)">
                <input value={description} onChange={e => setDescription(e.target.value)}
                    placeholder={docType === 'PBO' ? 'e.g. Signed PBO dated 16-May-2026' : docType === 'CNIC' ? 'e.g. CNIC front & back — 35202-XXXXXXX-X' : 'Briefly describe this document'}
                    style={inputStyle} />
            </Field>
            <ScanDocumentsButton disabled={busy} format="pdf" onScanned={files => setFile(files[0] || null)} onBusyChange={setScanBusy} />
            <Field label="File (JPG / PNG / WEBP / PDF, max 10 MB) *">
                <input type="file" disabled={busy || scanBusy} accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={e => setFile(e.target.files?.[0] || null)} style={inputStyle} />
                {file && <div style={{ fontSize: '0.78rem', color: '#15803d', marginTop: 4 }}>✓ {file.name} ({Math.round(file.size / 1024)} KB)</div>}
            </Field>
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Upload" busy={busy}
                disabled={scanBusy || !file || description.trim().length < 5} />
        </Shell>
    );
}

function AllocateModal({ booking, onClose, onSaved }) {
    const [vehicles, setVehicles] = useState([]);
    const [vehicleId, setVehicleId] = useState('');
    const [notes, setNotes] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);
    const [loading, setLoading] = useState(true);
    const [readiness, setReadiness] = useState(null);

    useEffect(() => {
        (async () => {
            try {
                const [ready, veh] = await Promise.all([
                    axios.get(`${API}/sales/bookings/${booking.BookingID}/allocation-readiness`),
                    axios.get(`${API}/sales/vehicles`, { params: { variantId: booking.VehicleVariantID } }),
                ]);
                setReadiness(ready.data);
                setVehicles(veh.data.filter(v => !v.CurrentBookingID && !v.IsDeliveryLocked && ['AtMaster','InTransit','AtDealer'].includes(v.Status)));
            } catch (e) { setErr(e.response?.data?.error || e.message); }
            setLoading(false);
        })();
    }, [booking.BookingID, booking.VehicleVariantID]);

    const save = async () => {
        if (!vehicleId) return;
        setBusy(true); setErr(null);
        try {
            await axios.post(`${API}/sales/bookings/${booking.BookingID}/allocate`, { VehicleID: Number(vehicleId), Notes: notes });
            onSaved();
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    const blocking = readiness && !readiness.ready;

    return (
        <Shell title="Allocate Vehicle" onClose={onClose}>
            {err && <Err>{err}</Err>}
            {loading ? <Loader2 className="animate-spin" /> : (
                <>
                    {/* Readiness banner */}
                    {blocking ? (
                        <div style={{ padding: 12, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, fontSize: '0.85rem', color: '#b91c1c', marginBottom: 12 }}>
                            <div style={{ fontWeight: 600, marginBottom: 6 }}>
                                <AlertTriangle size={14} style={{ display: 'inline', verticalAlign: 'middle' }} /> Cannot allocate yet — blocking issues:
                            </div>
                            <ul style={{ margin: 0, paddingLeft: 20 }}>
                                {readiness.blockingReasons?.map((r, i) => <li key={i}>{r}</li>)}
                            </ul>
                            <div style={{ marginTop: 8, padding: 8, background: 'white', borderRadius: 4, color: '#475569', fontSize: '0.78rem' }}>
                                <div>Paid to date: <strong>PKR {fmtN(readiness.paidAmount)}</strong></div>
                                {readiness.minimumRequired > 0 && (
                                    <div>Minimum required: <strong>PKR {fmtN(readiness.minimumRequired)}</strong></div>
                                )}
                                {readiness.missingDocuments?.length > 0 && (
                                    <div>Missing documents: <strong>{readiness.missingDocuments.join(', ')}</strong> — upload from the Documents panel above.</div>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div style={{ padding: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, fontSize: '0.85rem', color: '#15803d', marginBottom: 12 }}>
                            ✓ Booking is ready for allocation. Pick an unallocated chassis for variant <strong>{booking.VariantCode}</strong>.
                        </div>
                    )}

                    {vehicles.length === 0 ? (
                        <div style={{ padding: 14, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6, fontSize: '0.85rem', color: '#9a3412' }}>
                            No unallocated chassis available for this variant. Receive a new one via <Link to="/sales/inventory" style={{ color: '#1e40af', textDecoration: 'underline' }}>Vehicle Inventory</Link>.
                        </div>
                    ) : (
                        <>
                            <Field label="Chassis *">
                                <SearchableSelect
                                    value={vehicleId}
                                    onChange={setVehicleId}
                                    disabled={blocking}
                                    placeholder="— Pick chassis —"
                                    title="Pick Chassis / Vehicle"
                                    options={vehicles.map(v => ({
                                        id: v.VehicleID,
                                        label: `${v.Color || 'no color'} · ${v.AllocationType} · ${v.RecordedStockPosition || v.Status} · ${v.Location || ''}`.trim(),
                                        sub: v.ChasisNo,
                                    }))}
                                />
                            </Field>
                            <Field label="Notes (optional)">
                                <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} disabled={blocking} style={{ ...inputStyle, resize: 'vertical' }} />
                            </Field>
                        </>
                    )}
                </>
            )}
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Allocate" busy={busy} disabled={!vehicleId || blocking} />
        </Shell>
    );
}

function PayMasterModal({ booking, onClose, onSaved }) {
    // Wholesale due = full NegotiatedPrice (premium is additive, stays with us).
    const masterDue = masterAmountDue(booking);
    const remaining = Math.max(0, masterDue - (booking.AmountPaidToMaster || 0));
    const [amount, setAmount] = useState(String(remaining || ''));
    const [mode, setMode]     = useState('Bank');
    const [bankId, setBankId] = useState('');
    const [reference, setRef] = useState('');
    const [notes, setNotes]   = useState('');
    const [banks, setBanks]   = useState([]);
    const [busy, setBusy]     = useState(false);
    const [err, setErr]       = useState(null);

    useEffect(() => {
        axios.get(`${API}/accounts/banks`).then(r => setBanks(r.data || [])).catch(() => {});
    }, []);

    const save = async () => {
        if (!(Number(amount) > 0))             { setErr('Amount must be > 0'); return; }
        if (mode === 'Bank' && !bankId)        { setErr('Pick a bank'); return; }
        setBusy(true); setErr(null);
        try {
            const r = await axios.post(`${API}/sales/bookings/${booking.BookingID}/pay-master`, {
                Amount: Number(amount), Mode: mode,
                BankAccountGLCAID: mode === 'Bank' ? Number(bankId) : undefined,
                Reference: reference || undefined, Notes: notes || undefined,
            });
            onSaved(r.data);
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    return (
        <Shell title="Pay Master Motors" onClose={onClose}>
            {err && <Err>{err}</Err>}
            <p style={{ fontSize: '0.85rem', color: '#475569' }}>
                Posts <strong>Dr Booking Variant Receivable / Cr {mode === 'Cash' ? 'Cash' : 'Bank'}</strong> against booking {booking.BookingNo}. This is the cash you forward to Master for this chassis.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Amount (PKR) *" flex><input type="number" value={amount} onChange={e => setAmount(e.target.value)} style={inputStyle} /></Field>
                <Field label="Mode" flex>
                    <select value={mode} onChange={e => setMode(e.target.value)} style={inputStyle}>
                        <option value="Bank">Bank</option>
                        <option value="Cash">Cash</option>
                    </select>
                </Field>
            </div>
            {mode === 'Bank' && (
                <Field label="From bank *">
                    <SearchableSelect
                        value={bankId}
                        onChange={setBankId}
                        placeholder="— Pick a bank —"
                        title="Pick Bank"
                        options={banks.map(b => ({ id: b.GLCAID, label: b.GLTitle, sub: b.GLCode }))}
                    />
                </Field>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Reference / Cheque #" flex><input value={reference} onChange={e => setRef(e.target.value)} style={inputStyle} /></Field>
            </div>
            <Field label="Notes (optional)"><textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} /></Field>
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Pay Master" busy={busy} disabled={!(Number(amount) > 0) || (mode === 'Bank' && !bankId)} />
        </Shell>
    );
}

function MasterInvoiceModal({ booking, onClose, onSaved }) {
    const [invoiceNo, setInvoiceNo] = useState(booking.MasterInvoiceNo || '');
    const [invoiceDate, setInvoiceDate] = useState(booking.MasterInvoiceDate?.slice(0,10) || new Date().toISOString().slice(0, 10));
    const [wholesale, setWholesale] = useState(booking.WholesalePrice || '');
    const [notes, setNotes] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    const save = async () => {
        if (!invoiceNo.trim() || !invoiceDate) return;
        setBusy(true); setErr(null);
        try {
            const r = await axios.post(`${API}/sales/bookings/${booking.BookingID}/post-master-invoice`, {
                MasterInvoiceNo: invoiceNo.trim(),
                MasterInvoiceDate: invoiceDate,
                WholesalePrice: wholesale ? Number(wholesale) : undefined,
                Notes: notes || undefined,
            });
            onSaved(r.data);
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    return (
        <Shell title="Process Master Incentive" onClose={onClose}>
            {err && <Err>{err}</Err>}
            <p style={{ fontSize: '0.85rem', color: '#475569' }}>
                Processes Master incentive accrual against the uploaded invoice (Dr Master Incentive Receivable / Cr Master Incentive Income). Invoice number and date must match the saved file record. Historical bookings do not accrue Master incentives.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Master Invoice # *" flex><input value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} placeholder="MCI-2026-XXXX" style={inputStyle} /></Field>
                <Field label="Invoice Date *" flex><input type="date" value={invoiceDate} onChange={e => setInvoiceDate(e.target.value)} style={inputStyle} /></Field>
            </div>
            <Field label={`Wholesale Price (PKR) — default ${Number(booking.WholesalePrice || 0).toLocaleString('en-PK')}`}>
                <input type="number" value={wholesale} onChange={e => setWholesale(e.target.value)} style={inputStyle} />
            </Field>
            <Field label="Notes (optional)"><textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} /></Field>
            <div style={{ padding: 8, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: '0.78rem', color: '#475569', marginBottom: 10 }}>
                <strong>Std Master incentive on this variant:</strong> PKR {Number(booking.StandardIncentiveAmount || 0).toLocaleString('en-PK')} · {booking.StandardIncentiveTaxTreatment}
            </div>
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Post Invoice" busy={busy} disabled={!invoiceNo || !invoiceDate} />
        </Shell>
    );
}

function GatePassModal({ booking, onClose, onSaved }) {
    const [readiness, setReadiness] = useState(null);
    const [gatePassNo, setGatePassNo] = useState('');
    const [notes, setNotes] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    useEffect(() => {
        (async () => {
            try {
                const r = await axios.get(`${API}/sales/bookings/${booking.BookingID}/delivery-readiness`);
                setReadiness(r.data);
            } catch (e) { setErr(e.response?.data?.error || e.message); }
        })();
    }, [booking.BookingID]);

    const save = async () => {
        setBusy(true); setErr(null);
        try {
            const r = await axios.post(`${API}/sales/bookings/${booking.BookingID}/issue-gate-pass`, {
                GatePassNumber: gatePassNo || undefined,
                Notes: notes || undefined,
            });
            // Owner ask 2026-09-11: print the pass the moment it is issued —
            // the gate needs the slip in hand, not a trip to the Gate Pass
            // screen to hunt for it. Same A5 template that screen prints.
            if (r.data?.GatePass) {
                try {
                    await printGatePass({
                        ...r.data.GatePass,
                        RONumber:          booking.BookingNo,
                        BusinessUnit:      'Vehicle Sales',
                        CustomerCell:      booking.PhoneOne,
                        VehicleColour:     booking.AllocatedColor,
                        ServiceAdvisorName: booking.SalesExecutiveName,
                        PaymentMode:       r.data.FullyPaid ? 'Paid in Full' : 'Partial',
                        TimeIn:            booking.CreatedAt,
                    });
                } catch { /* the pass IS issued — a failed print must not look like a failed delivery */ }
            }
            onSaved();
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    return (
        <Shell title="Issue Gate Pass" onClose={onClose}>
            {err && <Err>{err}</Err>}
            {!readiness ? <Loader2 className="animate-spin" /> : (
                <>
                    {readiness.ready ? (
                        <div style={{ padding: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, fontSize: '0.85rem', color: '#15803d', marginBottom: 12 }}>
                            ✅ Ready for delivery. Customer paid {readiness.paidPercentage}% of negotiated price.
                        </div>
                    ) : (
                        <div style={{ padding: 10, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, fontSize: '0.85rem', color: '#b91c1c', marginBottom: 12 }}>
                            <div style={{ fontWeight: 600, marginBottom: 6 }}><AlertTriangle size={14} style={{ display: 'inline' }} /> Cannot issue gate pass — blocking issues:</div>
                            <ul style={{ margin: 0, paddingLeft: 20 }}>
                                {readiness.blockingReasons.map((r, i) => <li key={i}>{r}</li>)}
                            </ul>
                            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 8 }}>Paid: {readiness.paidPercentage}%. For partial delivery: GM Sales must enable + Finance must co-sign (use the API directly for now; UI in a follow-up).</div>
                        </div>
                    )}

                    {/* Master remittance position — the reconciliation that must
                        balance chassis-wise before the vehicle can leave. */}
                    {readiness.masterRemittance?.enforceable && (
                        <div style={{ padding: 10, borderRadius: 6, fontSize: '0.82rem', marginBottom: 12,
                                      background: readiness.masterRemittance.shortfall > 0 ? '#fffbeb' : '#f0fdf4',
                                      border: '1px solid ' + (readiness.masterRemittance.shortfall > 0 ? '#fde68a' : '#bbf7d0'),
                                      color: readiness.masterRemittance.shortfall > 0 ? '#78350f' : '#15803d' }}>
                            <div style={{ fontWeight: 700, marginBottom: 4 }}>
                                Master remittance{readiness.masterRemittance.ChasisNo ? ` — chassis ${readiness.masterRemittance.ChasisNo}` : ''}
                            </div>
                            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                                <span>Defined rate: <strong>PKR {fmtN(readiness.masterRemittance.definedRate)}</strong></span>
                                <span>Sent to Master: <strong>PKR {fmtN(readiness.masterRemittance.remitted)}</strong></span>
                                {readiness.masterRemittance.shortfall > 0
                                    ? <span>Still to send: <strong>PKR {fmtN(readiness.masterRemittance.shortfall)}</strong></span>
                                    : <span><strong>Reconciled ✓</strong></span>}
                            </div>
                            {readiness.masterRemittance.shortfall > 0 && (
                                <div style={{ marginTop: 6 }}>
                                    Pay Master the balance first — otherwise this amount is left stranded
                                    on the customer&rsquo;s account after delivery.
                                </div>
                            )}
                        </div>
                    )}
                    <Field label="Gate Pass # (optional — auto-generated if blank)">
                        <input value={gatePassNo} onChange={e => setGatePassNo(e.target.value)} placeholder="GP-2026-XXXX" style={inputStyle} />
                    </Field>
                    <Field label="Notes (optional)"><textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} /></Field>
                </>
            )}
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Issue Gate Pass" busy={busy} disabled={!readiness?.ready} />
        </Shell>
    );
}

function PaymentModal({ booking, onClose, onSaved }) {
    const [path, setPath] = useState('Direct');
    const [mode, setMode] = useState('Cash');
    const [amount, setAmount] = useState('');
    const [premium, setPremium] = useState('0');
    const [refField, setRefField] = useState('');
    const [chequeDate, setChequeDate] = useState('');
    const [bankAccountId, setBankAccountId] = useState('');
    // The customer's issuing bank — free text, not one of our COA accounts.
    const [payOrderBank, setPayOrderBank] = useState('');
    const [bankLoadErr, setBankLoadErr] = useState(null);
    const [banks, setBanks] = useState([]);
    const [proofFile, setProofFile] = useState(null);
    const [proofDescription, setProofDescription] = useState('');
    const [busy, setBusy] = useState(false);
    const [scanBusy, setScanBusy] = useState(false);
    const [err, setErr] = useState(null);

    const remaining = (booking.NegotiatedPrice || 0) - (booking.AmountPaidToDate || 0);

    // Mode options depend on path
    const modeOptions = path === 'Direct' ? ['Cash', 'BankTransfer', 'Cheque', 'POS'] : ['PayOrder'];
    useEffect(() => { const timer=setTimeout(()=>{if (!modeOptions.includes(mode)) setMode(modeOptions[0]);},0); return()=>clearTimeout(timer); }, [path]);

    // Load active banks once for the bank dropdown (BankTransfer / Cheque / POS).
    // The failure used to be swallowed, so a 403 looked identical to "no banks
    // are configured" — which sent the 2026-09-11 report chasing the wrong
    // thing. Keep the reason and show it.
    useEffect(() => {
        (async () => {
            try {
                const r = await axios.get(`${API}/accounts/banks`);
                setBanks(r.data || []);
                setBankLoadErr(null);
            } catch (e) {
                setBanks([]);
                setBankLoadErr(e.response?.status === 403
                    ? 'Your role is not allowed to read the bank list. Ask an admin to grant it.'
                    : (e.response?.data?.error || 'Could not load bank accounts.'));
            }
        })();
    }, []);

    // Modes that require a bank to be selected
    // Owner report 2026-09-11: the Pay Order path demanded one of OUR bank
    // accounts, which is wrong twice over. The pay order is made out to Master,
    // so the money never reaches a dealership bank — postDirectPayOrderVoucher
    // debits BOOKING_VARIANT_RECEIVABLE and never reads BankAccountID at all.
    // And the bank that actually matters here is the CUSTOMER'S issuing bank,
    // which is not in our chart of accounts. That belongs in PayOrderBankName,
    // free text the backend already accepts but which this form never sent — so
    // that half of the voucher narration has always come out blank.
    const needsBank = ['BankTransfer', 'Cheque', 'POS'].includes(mode) && path !== 'PayOrder';

    // Reset bank when switching to Cash
    useEffect(() => { const timer=setTimeout(()=>{if (!needsBank) setBankAccountId('');},0); return()=>clearTimeout(timer); }, [needsBank]);

    const save = async () => {
        if (scanBusy || busy) return;
        setBusy(true); setErr(null);
        try {
            const fd = new FormData();
            fd.append('PaymentPath', path);
            fd.append('PaymentMode', path === 'PayOrder' ? 'PayOrder' : mode);
            fd.append('Amount', String(Number(amount)));
            fd.append('PremiumPortion', String(Number(premium) || 0));
            if (needsBank && bankAccountId) fd.append('BankAccountID', String(Number(bankAccountId)));
            if (mode === 'Cheque')   { fd.append('ChequeNumber', refField); fd.append('ChequeDate', chequeDate); }
            if (mode === 'POS')      fd.append('POSTransactionRef', refField);
            if (path === 'PayOrder') {
                fd.append('PayOrderNumber', refField);
                if (payOrderBank.trim()) fd.append('PayOrderBankName', payOrderBank.trim());
            }
            if (proofDescription)    fd.append('ProofDescription', proofDescription);
            fd.append('proof', proofFile);
            await axios.post(`${API}/sales/bookings/${booking.BookingID}/payments`, fd, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            onSaved();
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    const ready = !scanBusy && Number(amount) > 0 && proofFile && (!needsBank || bankAccountId)
        && (mode !== 'Cheque' || (refField && chequeDate));
    const overage = Number(amount) + Number(premium) > remaining;

    return (
        <Shell title="Record Payment" onClose={onClose}>
            {err && <Err>{err}</Err>}
            <div style={{ padding: 10, background: '#f8fafc', borderRadius: 6, marginBottom: 12, fontSize: '0.85rem' }}>
                <div>Remaining: <strong>PKR {fmtN(remaining)}</strong></div>
            </div>
            <Field label="Payment Path">
                <div style={{ display: 'flex', gap: 6 }}>
                    {['Direct', 'PayOrder'].map(p => (
                        <button key={p} type="button" onClick={() => setPath(p)}
                            style={{ flex: 1, padding: 8, border: '2px solid ' + (path === p ? '#1e40af' : '#cbd5e1'), background: path === p ? '#dbeafe' : 'white', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}>
                            {p === 'Direct' ? 'Direct to us' : 'Pay Order → Master'}
                        </button>
                    ))}
                </div>
            </Field>
            <Field label="Mode">
                <select value={mode} onChange={e => setMode(e.target.value)} style={inputStyle}>
                    {modeOptions.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
            </Field>

            {/* Bank dropdown — appears whenever the payment lands in a bank (transfer / cheque / POS / pay-order) */}
            {needsBank && (
                <Field label={mode === 'POS' ? 'POS terminal bank account *' : mode === 'Cheque' ? 'Bank account this cheque is deposited into *' : path === 'PayOrder' ? 'Bank that issued the Pay Order *' : 'Bank account receiving the transfer *'}>
                    <SearchableSelect
                        value={bankAccountId}
                        onChange={setBankAccountId}
                        placeholder="— Pick a bank account —"
                        title="Pick Bank Account"
                        options={banks.map(b => ({ id: b.GLCAID, label: b.GLTitle, sub: b.GLCode }))}
                    />
                    {banks.length === 0 && (
                        <div style={{ fontSize: '0.72rem', color: '#b45309', marginTop: 4 }}>
                            {bankLoadErr
                                ? bankLoadErr
                                : <>No active bank accounts. Admin must mark COA leaf accounts as banks under <strong>Accounting › Banks</strong> first.</>}
                        </div>
                    )}
                </Field>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
                <Field label="Vehicle Amount (PKR) *" flex>
                    <input type="number" value={amount} onChange={e => setAmount(e.target.value)} style={inputStyle} />
                </Field>
                <Field label="Premium (additive — over set price)" flex>
                    <input type="number" value={premium} onChange={e => setPremium(e.target.value)} style={inputStyle} />
                </Field>
            </div>
            <div style={{ padding: 8, background: '#f0f9ff', borderLeft: '3px solid #1e40af', borderRadius: 4, fontSize: '0.78rem', color: '#1e3a8a', marginBottom: 10 }}>
                Total received from customer: <strong>PKR {fmtN(Number(amount || 0) + Number(premium || 0))}</strong>
                {Number(premium || 0) > 0 && ` (vehicle ${fmtN(Number(amount || 0))} + premium ${fmtN(Number(premium || 0))})`}
            </div>
            {(mode === 'Cheque' || mode === 'POS' || path === 'PayOrder') && (
                <Field label={mode === 'Cheque' ? 'Cheque number *' : path === 'PayOrder' ? 'Pay Order #' : 'POS transaction ref'}>
                    <input value={refField} onChange={e => setRefField(e.target.value)} style={inputStyle} />
                </Field>
            )}
            {path === 'PayOrder' && (
                <Field label="Issuing bank (optional)">
                    <input value={payOrderBank} onChange={e => setPayOrderBank(e.target.value)}
                           style={inputStyle} placeholder="e.g. HBL — the bank the customer's pay order is drawn on" />
                    <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 4 }}>
                        Recorded on the voucher narration. The pay order is made out to Master,
                        so no dealership bank account is involved.
                    </div>
                </Field>
            )}
            {mode === 'Cheque' && (
                <Field label="Cheque date *">
                    <input type="date" value={chequeDate} onChange={e => setChequeDate(e.target.value)} style={inputStyle} />
                </Field>
            )}

            <ScanDocumentsButton disabled={busy} format="pdf" onScanned={files => setProofFile(files[0] || null)} onBusyChange={setScanBusy} />
            {/* MANDATORY proof-of-payment upload */}
            <Field label="Proof of payment (JPG / PNG / PDF) *">
                <input type="file" disabled={busy || scanBusy} accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={e => setProofFile(e.target.files?.[0] || null)} style={inputStyle} />
                {proofFile && <div style={{ fontSize: '0.78rem', color: '#15803d', marginTop: 4 }}>✓ {proofFile.name} ({Math.round(proofFile.size / 1024)} KB)</div>}
            </Field>
            <Field label="Proof description (optional — auto-generated if blank)">
                <input value={proofDescription} onChange={e => setProofDescription(e.target.value)} placeholder="e.g. 'Bank deposit slip — HBL'" style={inputStyle} />
            </Field>

            {overage && <Err>Amount + premium exceeds remaining balance. Consider splitting.</Err>}
            {!proofFile && Number(amount) > 0 && <div style={{ padding: 8, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6, fontSize: '0.78rem', color: '#9a3412', marginBottom: 10 }}>Upload required: a picture of the receipt / bank slip is mandatory before this payment can be saved.</div>}
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Record" busy={busy} disabled={!ready} />
        </Shell>
    );
}

function CancelModal({ booking, onClose, onSaved }) {
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);
    const closed = booking.Status === 'Closed';

    const save = async () => {
        if (!reason.trim()) return;
        setBusy(true); setErr(null);
        try {
            await axios.post(`${API}/sales/bookings/${booking.BookingID}/${closed ? 'cancel-closed' : 'cancel'}`, { Reason: reason.trim() });
            onSaved();
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    return (
        <Shell title={`${closed ? 'Cancel closed booking' : 'Cancel'} ${booking.BookingNo}`} onClose={onClose}>
            {err && <Err>{err}</Err>}
            <p style={{ fontSize: '0.85rem', color: '#475569' }}>
                {closed
                    ? 'This marks the booking Cancelled and reverses its posted Master incentive (or voids its draft). Customer payments, staff incentives, vehicle allocation and delivery history stay unchanged. No refund is created. Your name and reason are audited.'
                    : 'Reason mandatory. Any pending discount approval gets withdrawn. Recorded payments are NOT auto-refunded — handle refund manually via Accounts.'}
            </p>
            <Field label="Reason *">
                <textarea rows={3} maxLength={closed ? 500 : undefined} value={reason} onChange={e => setReason(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
            </Field>
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Confirm Cancel" busy={busy} disabled={reason.trim().length < 5} />
        </Shell>
    );
}

function Block({ icon: Icon, title, children }) {
    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--primary)', fontWeight: 600, fontSize: '0.85rem', marginBottom: 8, borderBottom: '1px solid #e2e8f0', paddingBottom: 6 }}>
                <Icon size={14} /> {title}
            </div>
            {children}
        </div>
    );
}

function Stat({ label, value, color = '#475569', sub }) {
    return (
        <div>
            <div style={{ fontSize: '0.7rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>{label}</div>
            <div style={{ fontWeight: 700, fontSize: '1.2rem', color }}>{value}</div>
            {sub && <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{sub}</div>}
        </div>
    );
}

function CustomerCoaPill({ partyId, onLinked }) {
    const { hasModule } = useAuth();
    // Same roles the link endpoint itself accepts.
    const canRelink = hasModule('sales_admin_settings') || hasModule('finance_coa') || hasModule('crm_parties');
    const [status, setStatus] = useState(null);
    const [showModal, setShowModal] = useState(false);

    const load = useCallback(async () => {
        if (!partyId) return;
        try {
            const r = await axios.get(`${API}/sales/parties/${partyId}/coa-status`);
            setStatus(r.data);
        } catch { /* silent — UI just shows nothing */ }
    }, [partyId]);

    useEffect(() => { const timer=setTimeout(load,0); return()=>clearTimeout(timer); }, [load]);

    if (!partyId || !status) return null;

    return (
        <>
            <div style={{ marginTop: 8 }}>
                {status.linked ? (
                    /* Clickable for an admin, so a customer linked to the wrong
                       account can be moved (owner ask 2026-10-02). It used to be
                       a static badge: once an account was set, nothing on this
                       screen could change it. */
                    <div onClick={canRelink ? () => setShowModal(true) : undefined}
                         title={canRelink ? 'Change the account this customer posts to' : undefined}
                         style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 8px', background: '#dcfce7', color: '#166534', borderRadius: 99, fontSize: '0.72rem', fontWeight: 600, cursor: canRelink ? 'pointer' : 'default' }}>
                        <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: 99, background: '#16a34a' }} />
                        COA: <code style={{ fontFamily: 'monospace' }}>{status.GLCode}</code> · {status.GLTitle}
                        {canRelink && <span style={{ opacity: 0.7, fontWeight: 400 }}>· change</span>}
                    </div>
                ) : (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 8px', background: '#fef3c7', color: '#92400e', borderRadius: 99, fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}
                         onClick={() => setShowModal(true)}>
                        <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: 99, background: '#f59e0b' }} />
                        COA not linked — click to set up
                    </div>
                )}
            </div>
            {showModal && (
                <CoaLinkModal partyId={partyId} partyName={status.PartyName}
                    currentGLCode={status.linked ? status.GLCode : null}
                    currentGLTitle={status.linked ? status.GLTitle : null}
                    onClose={() => setShowModal(false)}
                    onSaved={() => { setShowModal(false); load(); onLinked?.(); }} />
            )}
        </>
    );
}

function CoaLinkModal({ partyId, partyName, currentGLCode, currentGLTitle, onClose, onSaved }) {
    // Set when the server refuses because the account being left already has
    // posted entries on it. Those entries stay where they are; the person
    // doing this has to say they know that.
    const [inUse, setInUse] = useState(null);
    const [tab, setTab] = useState('existing');   // 'existing' | 'auto'
    const [leaves, setLeaves] = useState([]);
    const [selected, setSelected] = useState('');
    const [title, setTitle] = useState(partyName || '');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    useEffect(() => {
        axios.get(`${API}/sales/coa/vehicle-party-leaves`).then(r => setLeaves(r.data || [])).catch(() => {});
    }, []);

    const linkExisting = async () => {
        if (!selected) { setErr('Pick a leaf to link.'); return; }
        setBusy(true); setErr(null);
        try {
            await axios.post(`${API}/sales/parties/${partyId}/link-coa`,
                             { GLCAID: Number(selected), Acknowledge: !!inUse });
            onSaved();
        } catch (e) {
            setErr(e.response?.data?.error || e.message);
            // The account being left still has posted entries on it. Say so,
            // and let them confirm rather than silently moving the link.
            if (e.response?.data?.code === 'old_account_in_use') setInUse(e.response.data);
        }
        setBusy(false);
    };

    const createAndLink = async () => {
        if (!title.trim()) { setErr('Title required.'); return; }
        setBusy(true); setErr(null);
        try {
            await axios.post(`${API}/sales/parties/${partyId}/create-coa-leaf`, { Title: title.trim() });
            onSaved();
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    return (
        <Shell title={`Link ${partyName} to Chart of Accounts`} onClose={onClose}>
            {/* Which account the customer is on now, so it is clear this is a
                move and not a first-time link (owner ask 2026-10-02). */}
            {currentGLCode && (
                <div style={{ fontSize: '0.8rem', color: '#475569', marginBottom: 10 }}>
                    Currently on <code style={{ fontFamily: 'monospace' }}>{currentGLCode}</code>
                    {currentGLTitle ? ` · ${currentGLTitle}` : ''}. Picking another moves the
                    customer onto it. Entries already posted stay where they are.
                </div>
            )}

            {err && <Err>{err}</Err>}

            {inUse && (
                <div style={{ margin: '8px 0', padding: '9px 11px', borderRadius: 6, fontSize: '0.8rem',
                              background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}>
                    <strong>{inUse.GLCode}</strong> has {inUse.Entries} posted
                    entr{inUse.Entries === 1 ? 'y' : 'ies'} on it, balance{' '}
                    {Number(inUse.Balance).toLocaleString('en-PK', { minimumFractionDigits: 2 })}.
                    That balance stays on that account. Press the button again to go ahead anyway.
                </div>
            )}
            <p style={{ fontSize: '0.85rem', color: '#475569', marginTop: 0 }}>
                Each customer's vehicle account lives under <code>201002</code> "Customer Advances - Vehicle Parties". Pick an existing leaf or auto-create one.
            </p>
            <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                {[['existing','Link Existing'],['auto','Auto-Create']].map(([k,l]) => (
                    <button key={k} type="button" onClick={() => setTab(k)}
                        style={{ flex: 1, padding: 8, border: '2px solid ' + (tab===k?'#1e40af':'#cbd5e1'), background: tab===k?'#dbeafe':'white', borderRadius: 6, fontWeight: 600, cursor: 'pointer', fontSize: '0.82rem' }}>
                        {l}
                    </button>
                ))}
            </div>
            {tab === 'existing' && (
                <>
                    <Field label="Available leaves under 201002">
                        <SearchableSelect
                            value={selected}
                            onChange={setSelected}
                            placeholder="— Pick a leaf —"
                            title="Pick GL Leaf"
                            options={leaves.map(l => ({
                                id: l.GLCAID,
                                label: l.GLTitle + (l.LinkedPartyID ? ` (taken by ${l.LinkedPartyName})` : ''),
                                sub: l.GLCode,
                            }))}
                        />
                    </Field>
                    <Actions onCancel={onClose} onConfirm={linkExisting} confirmLabel="Link" busy={busy} disabled={!selected} />
                </>
            )}
            {tab === 'auto' && (
                <>
                    <Field label="New leaf title (defaults to customer name)">
                        <input value={title} onChange={e => setTitle(e.target.value)} style={inputStyle} />
                    </Field>
                    <div style={{ padding: 8, background: '#f0f9ff', borderRadius: 4, fontSize: '0.78rem', color: '#1e3a8a', marginBottom: 10 }}>
                        Will create a new leaf with the next sequential code under <code>201002</code> (e.g. 201002021) and link it to this customer.
                    </div>
                    <Actions onCancel={onClose} onConfirm={createAndLink} confirmLabel="Create & Link" busy={busy} disabled={!title.trim()} />
                </>
            )}
        </Shell>
    );
}

/**
 * Reassign the sales executive on a live booking (owner ask 2026-09-11).
 * CreatedBy_SalesExecutiveID drives the "my bookings" filter and the incentive
 * workings, so getting it wrong pays the wrong person — but it could only ever
 * be set from whoever happened to create the booking.
 */
function ChangeExecutiveModal({ booking, onClose, onSaved }) {
    const executive = useSalesExecutives(booking.CreatedBy_SalesExecutiveID);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    const save = async () => {
        if (!executive.valid) { setErr('Choose an enabled sales executive.'); return; }
        setBusy(true); setErr(null);
        try {
            const r = await axios.patch(`${API}/sales/bookings/${booking.BookingID}/executive`,
                                        { SalesExecutiveID: Number(executive.id) });
            onSaved(r.data?.SalesExecutiveName || 'the selected executive');
        } catch (e) { setErr(e.response?.data?.error || e.message); }
        setBusy(false);
    };

    return (
        <Shell title={`Sales executive — ${booking.BookingNo}`} onClose={onClose}>
            {err && <Err>{err}</Err>}
            <div style={{ padding: 10, background: '#f8fafc', borderRadius: 6, marginBottom: 12, fontSize: '0.85rem' }}>
                Currently: <strong>{(booking.SalesExecutiveName || '').trim() || '—'}</strong>
            </div>
            <BookingExecutiveField choice={executive} disabled={busy} />
            <div style={{ fontSize: '0.72rem', color: '#64748b', marginBottom: 10 }}>
                This is who the booking counts towards for targets and incentives.
            </div>
            <Actions onCancel={onClose} onConfirm={save} confirmLabel="Save" busy={busy} disabled={!executive.valid} />
        </Shell>
    );
}


/**
 * Moving a booking to the right customer.
 *
 * Owner ask 2026-10-02. The server refuses this once anything has posted
 * against the booking -- the ledger carries the old customer -- and says
 * which vouchers are in the way, so that is shown here rather than a bare
 * failure.
 */
function ChangeCustomerModal({ booking, onClose, onDone }) {
    const [parties, setParties] = useState([]);
    const [partyId, setPartyId] = useState('');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);
    const [blocking, setBlocking] = useState([]);

    useEffect(() => {
        axios.get('/api/workshop/parties')
            .then(r => setParties(Array.isArray(r.data) ? r.data : (r.data?.rows || [])))
            .catch(() => setParties([]));
    }, []);

    const save = async () => {
        setBusy(true); setErr(null); setBlocking([]);
        try {
            const { data } = await axios.put(`/api/sales/bookings/${booking.BookingID}/party`,
                                             { PartyID: Number(partyId), Reason: reason.trim() });
            onDone(data.message || 'Customer changed.');
        } catch (e) {
            setErr(e.response?.data?.error || e.message);
            setBlocking(e.response?.data?.vouchers || []);
        } finally { setBusy(false); }
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content" style={{ width: 460, maxWidth: '95vw' }} onClick={e => e.stopPropagation()}>
                <div className="modal-header">
                    <h3>Change the customer on {booking.BookingNo}</h3>
                    <button onClick={onClose}><X size={18} /></button>
                </div>
                <div style={{ padding: 18 }}>
                    <div style={{ fontSize: '0.82rem', color: '#475569', marginBottom: 12 }}>
                        Currently <strong>{booking.PartyName}</strong>. This moves the booking only —
                        anything already posted keeps the customer it was posted against.
                    </div>

                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: 4 }}>New customer</div>
                    <SearchableSelect
                        value={partyId}
                        onChange={v => setPartyId(v ? String(v) : '')}
                        placeholder="Search customers…"
                        title="Pick the customer"
                        options={parties
                            .filter(p => p.PartyID !== booking.PartyID)
                            .map(p => ({ id: p.PartyID, label: p.PartyName, sub: p.PhoneOne || undefined }))} />

                    <div style={{ fontSize: '0.78rem', color: '#64748b', margin: '12px 0 4px' }}>
                        Why? This goes on the record.
                    </div>
                    <textarea value={reason} onChange={e => setReason(e.target.value)}
                              placeholder="e.g. booked against the wrong customer at the counter"
                              style={{ width: '100%', minHeight: 70, padding: 8, fontSize: '0.85rem',
                                       border: '1px solid #cbd5e1', borderRadius: 6, resize: 'vertical' }} />

                    {err && (
                        <div style={{ marginTop: 12, padding: '9px 11px', borderRadius: 6, fontSize: '0.82rem',
                                      background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b' }}>
                            {err}
                            {blocking.length > 0 && (
                                <div style={{ marginTop: 6 }}>
                                    In the way: <strong>{blocking.join(', ')}</strong>
                                </div>
                            )}
                        </div>
                    )}

                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                        <button onClick={onClose} style={{ padding: '8px 14px', background: '#fff',
                                border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }}>Cancel</button>
                        <button className="btn" onClick={save}
                                disabled={busy || !partyId || reason.trim().length < 5}
                                style={{ padding: '8px 16px' }}>
                            {busy ? 'Changing…' : 'Change customer'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}


/**
 * Putting a booking on a different vehicle.
 *
 * Owner ask 2026-10-02: allowed at any stage, gate pass included. The server
 * reports what still carries the OLD chassis -- the master invoice, the
 * delivery voucher, the gate pass -- because changing the allocation does not
 * rewrite them, and someone has to correct those by hand.
 */
function SwapVehicleModal({ booking, onClose, onDone }) {
    const locked = booking.VehicleDeliveryLocked || booking.GatePassIssuedAt || ['GatePassIssued','Delivered','Closed'].includes(booking.Status);
    const [vehicles, setVehicles] = useState([]);
    const [vehicleId, setVehicleId] = useState('');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);

    useEffect(() => {
        // Same variant only -- the server refuses anything else, because the
        // price was agreed for the booked variant. No status filter: an admin
        // correcting an allocation may need a unit that is not sitting at the
        // dealer, and the server refuses one that belongs to another booking.
        axios.get(`${API}/sales/vehicles`, { params: { variantId: booking.VehicleVariantID } })
            .then(r => setVehicles(Array.isArray(r.data) ? r.data : (r.data?.rows || [])))
            .catch(() => setVehicles([]));
    }, [booking.VehicleVariantID]);

    const save = async () => {
        setBusy(true); setErr(null);
        try {
            const { data } = await axios.post(`${API}/sales/bookings/${booking.BookingID}/swap-vehicle`,
                                              { VehicleID: Number(vehicleId), Reason: reason.trim() });
            const stale = data.stillNamingOldVehicle || [];
            onDone(stale.length
                ? `${data.message} These still show the old chassis and need correcting by hand: ${stale.join(', ')}.`
                : data.message);
        } catch (e) {
            setErr(e.response?.data?.error || e.message);
        } finally { setBusy(false); }
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content" style={{ width: 460, maxWidth: '95vw' }} onClick={e => e.stopPropagation()}>
                <div className="modal-header">
                    <h3>Change the vehicle on {booking.BookingNo}</h3>
                    <button onClick={onClose}><X size={18} /></button>
                </div>
                <div style={{ padding: 18 }}>
                    <div style={{ fontSize: '0.82rem', color: '#475569', marginBottom: 12 }}>
                        Currently <strong>{booking.ChasisNo || booking.AllocatedVehicleID}</strong>. The old
                        vehicle goes back on the yard and the booking keeps its stage.
                    </div>

                    {locked && (
                        <div style={{ marginBottom: 12, padding: '9px 11px', borderRadius: 6, fontSize: '0.8rem',
                                      background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e' }}>
                            This vehicle has been delivered and is locked. Its chassis cannot be changed.
                        </div>
                    )}

                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: 4 }}>New vehicle</div>
                    <SearchableSelect
                        value={vehicleId}
                        onChange={v => setVehicleId(v ? String(v) : '')}
                        placeholder="Search by chassis…"
                        title="Pick the vehicle"
                        options={vehicles
                            .filter(v => v.VehicleID !== booking.AllocatedVehicleID && !v.IsDeliveryLocked && !['Delivered','Sold'].includes(v.Status))
                            .map(v => ({ id: v.VehicleID, label: v.ChasisNo,
                                         sub: v.EngineNo || v.Status || undefined }))} />

                    <div style={{ fontSize: '0.78rem', color: '#64748b', margin: '12px 0 4px' }}>
                        Why? This goes on the record.
                    </div>
                    <textarea value={reason} onChange={e => setReason(e.target.value)}
                              placeholder="e.g. the wrong unit was handed over at the gate"
                              style={{ width: '100%', minHeight: 70, padding: 8, fontSize: '0.85rem',
                                       border: '1px solid #cbd5e1', borderRadius: 6, resize: 'vertical' }} />

                    {err && (
                        <div style={{ marginTop: 12, padding: '9px 11px', borderRadius: 6, fontSize: '0.82rem',
                                      background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b' }}>
                            {err}
                        </div>
                    )}

                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                        <button onClick={onClose} style={{ padding: '8px 14px', background: '#fff',
                                border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }}>Cancel</button>
                        <button className="btn" onClick={save}
                                disabled={locked || busy || !vehicleId || reason.trim().length < 5}
                                style={{ padding: '8px 16px' }}>
                            {busy ? 'Changing…' : 'Change vehicle'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
