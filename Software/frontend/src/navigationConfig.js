/**
 * Central navigation config for the ERP-style module launcher.
 * Owner ask 2026-07-05: replace the endless scrolling sidebar with 10 top-
 * level module groups; each group opens a landing page listing only the
 * screens the logged-in user has permission for.
 *
 * Design rules:
 *   - Frontend-only. Real security stays on the backend ProtectedRoute.
 *   - Each item declares either `moduleKey` (checked via hasModule) or
 *     `permission` (report key checked via hasPermission('report:slug')).
 *   - `moduleGroup` maps items to top-level groups in the sidebar +
 *     module launcher.
 *   - The dashboard tiles use the same `MODULE_GROUPS` list, so hidden
 *     modules automatically drop off both the sidebar and dashboard.
 *
 * DO NOT hard-code visibility rules elsewhere. Add items here and the
 * whole nav layer picks them up.
 */
import {
    LayoutDashboard, Wrench, Package, Paintbrush, Wallet, HeartHandshake,
    Car, Users, ShieldCheck, FileBarChart, Workflow,
    Truck, Undo2, Store, RotateCcw, Award, Ticket, Boxes, Settings as SettingsIcon,
    SlidersHorizontal, Landmark, CreditCard, Receipt, ListChecks, UserCog,
    ClipboardList, ClipboardCheck, MessageSquare, Bell, Percent, LineChart,
    Handshake, Palette, TrendingUp, PieChart, Fingerprint, KeyRound, DollarSign,
    Gauge, ScrollText, Monitor, MonitorPlay, Building2, Utensils, FileClock, History,
} from 'lucide-react';

// Top-level module groups (order = sidebar order). Each has an id / label /
// icon / description. `path` is the module landing route.
export const MODULE_GROUPS = [
    { id: 'dashboard',  label: 'Dashboard',        icon: LayoutDashboard, path: '/',                 description: 'Home overview' },
    { id: 'workshop',   label: 'Workshop',         icon: Wrench,          path: '/module/workshop',  description: 'Job cards, service, labour, gate pass' },
    { id: 'parts',      label: 'Parts & Inventory',icon: Package,         path: '/module/parts',     description: 'Spare parts, GRN, GRTN, store sale' },
    { id: 'paint-lab',  label: 'Paint Lab',        icon: Paintbrush,      path: '/module/paint-lab', description: 'Paint stock, receiving, issue' },
    { id: 'finance',    label: 'Finance',          icon: Wallet,          path: '/module/finance',   description: 'Vouchers, payments, cheques, setup' },
    { id: 'crm',        label: 'CRM / CRO',        icon: HeartHandshake,  path: '/module/crm',       description: 'Follow-ups, complaints, surveys, KYC' },
    { id: 'sales',      label: 'Vehicle Sales',    icon: Car,             path: '/module/sales',     description: 'Bookings, inventory, incentives' },
    { id: 'sales-reports', label: 'Sale Module Reports', icon: FileBarChart, path: '/module/sales-reports', description: 'Vehicle bookings, customer balances, inventory, performance and reconciliation reports' },
    { id: 'hr',         label: 'HR',               icon: Users,           path: '/module/hr',        description: 'Employees, departments' },
    { id: 'admin',      label: 'Admin',            icon: ShieldCheck,     path: '/module/admin',     description: 'Users, permissions' },
    { id: 'reports',    label: 'Reports',          icon: FileBarChart,    path: '/module/reports',   description: 'Financial + operational reports' },
    { id: 'workflow',   label: 'Workflow',         icon: Workflow,        path: '/module/workflow',  description: 'Unfinalize approvals' },
];

// Individual actions. Every item picks its group via `moduleGroup`.
// Guard rule (`canAccess`):
//   - If `moduleKey` is present → hasModule(moduleKey) must be true.
//   - If `permission` is present → hasPermission(permission) must be true.
//   - If both are present, EITHER passes.
// `keywords` help future command-palette search.
export const NAV_ITEMS = [
    // ── Workshop ─────────────────────────────────────────────
    // `priority` promotes an item into the dashboard's "My Workspace" strip
    // (higher = more prominent). `isQueue` flags items that represent an
    // inbox / worklist for the "My Queues" section.
    { id: 'w-gr-odometer', moduleGroup: 'workshop', label: 'GR Monthly Odometer Report', path: '/reports/service/gr-odometer', icon: ListChecks, permission: 'report:gr_odometer', description: 'Monthly GR visits at 12,500-17,500 or 22,500-27,500 km, customer, vehicle and work details.', keywords: 'odometer mileage monthly general repair services work done' },
    { id: 'w-tech-report', moduleGroup: 'workshop', label: 'Technician Performance', path: '/reports/service/technician-performance', icon: ListChecks, permission: 'report:mechanic_productivity', description: 'Job Controller work assignments and labour business by technician.', keywords: 'technician mechanic work business performance' },
    { id: 'w-dept-report', moduleGroup: 'workshop', label: 'Department Performance', path: '/reports/service/department-performance', icon: ListChecks, permission: 'report:workshop_department_performance', description: 'Compare job Business Units by business, jobs and average value.', keywords: 'department business unit best worst workshop performance' },
    { id: 'w-customers', moduleGroup: 'workshop', label: 'Workshop Customers',   path: '/workshop/customers',       icon: Users,          moduleKey: 'workshop_customers', description: 'Customer master used by Job Cards.', keywords: 'customer end-user' },
    { id: 'w-jc-new',    moduleGroup: 'workshop', label: 'Create Job Card',      path: '/workshop/jobs/new',        icon: ClipboardList,  moduleKey: 'workshop_jobs',      description: 'Open a new RO.', keywords: 'new ro repair', priority: 10 },
    { id: 'w-jc-search', moduleGroup: 'workshop', label: 'Search Job Cards',     path: '/workshop/jobs',            icon: ClipboardList,  moduleKey: 'workshop_jobs',      description: 'Open, active, finalized RO search.', keywords: 'ro job card search', priority: 9 },
    { id: 'w-dms-jc', moduleGroup: 'workshop', label: 'DMS Job Card Lookup', path: '/reports/service/dms-job-cards', icon: ClipboardList, anyPermissions: ['workshop_jobs:view', 'report:job_card_register'], description: 'View job cards by date or DMS number, with print and Excel export.', keywords: 'dms job card number lookup report date' },
    { id: 'w-veh-hist',  moduleGroup: 'workshop', label: 'Vehicle History',      path: '/workshop/vehicle-history', icon: Car,            moduleKey: 'workshop_jobs',      description: 'Every RO ever run on a vehicle.', keywords: 'chassis reg' },
    { id: 'w-labour',    moduleGroup: 'workshop', label: 'Labour & Services',   path: '/workshop/services',        icon: Wrench,         moduleKey: 'workshop_labour',    description: 'Labour catalogue master.', keywords: 'services' },
    { id: 'w-sublet',    moduleGroup: 'workshop', label: 'Sublet Repairs',       path: '/workshop/sublet',          icon: Handshake,      moduleKey: 'workshop_sublet',    description: 'Sublet vendors + jobs.', keywords: 'sublet outsource' },
    { id: 'w-settings',  moduleGroup: 'workshop', label: 'Workshop Settings',    path: '/workshop/settings',        icon: SettingsIcon,   moduleKey: 'workshop_settings',  description: 'Job types, departments, care-off.', keywords: 'setup config' },
    { id: 'w-campaigns', moduleGroup: 'workshop', label: 'Campaigns',            path: '/workshop/campaigns',       icon: Ticket,         moduleKey: 'workshop_settings',  description: 'Free-service / MCML campaign master.', keywords: 'ffs sfs pds ppm' },
    { id: 'w-careoff',   moduleGroup: 'workshop', label: 'Care-Off Discounts',   path: '/workshop/care-off',        icon: Percent,        moduleKey: 'workshop_careoff',   description: 'Discount authorization caps.', keywords: 'discount' },
    { id: 'w-careoff-elev', moduleGroup: 'workshop', label: 'Cap Elevation Requests', path: '/workshop/careoff-elevations', icon: Percent, anyPermissions: ['careoff_request_elevation', 'careoff_approve_elevation'], description: 'Request/approve raising a care-off discount cap for one JC.', keywords: 'discount elevation approval' },
    { id: 'w-access',    moduleGroup: 'workshop', label: 'Accessories',          path: '/workshop/accessories',     icon: Boxes,          moduleKey: 'workshop_accessories', description: 'JC accessory checklist master.', keywords: 'accessory' },
    { id: 'w-ctrl',      moduleGroup: 'workshop', label: 'Job Controller',       path: '/workshop/controller',      icon: Gauge,          moduleKey: 'workshop_controller', description: 'Real-time RO status board.', keywords: 'status bay', isQueue: true },
    { id: 'w-gatepass',  moduleGroup: 'workshop', label: 'Gate Pass',            path: '/gatepass',                 icon: ClipboardCheck, moduleKey: 'workshop_gatepass',  description: 'Issue and audit vehicle gate passes.', keywords: 'gate exit' },
    { id: 'w-kiosk',     moduleGroup: 'workshop', label: 'Lobby Job Kiosk',      path: '/kiosk/jobs',               icon: Monitor,        moduleKey: 'workshop_jobs',      description: 'Big-screen public job status board (opens in a new tab).', keywords: 'kiosk tv lobby big-screen', newTab: true },
    { id: 'w-lobbyvid',  moduleGroup: 'workshop', label: 'Lobby Videos',         path: '/workshop/lobby-videos',    icon: MonitorPlay,    moduleKey: 'workshop_kiosk_videos', description: 'Videos the lobby board plays between job updates.', keywords: 'kiosk tv lobby video advert promo playlist' },

    // ── Parts & Inventory ────────────────────────────────────
    { id: 'p-spare',     moduleGroup: 'parts', label: 'Spare Parts',              path: '/parts',        icon: Package, moduleKey: 'parts_spare',           description: 'Parts master + stock.', keywords: 'inventory items', priority: 6 },
    { id: 'p-grn',       moduleGroup: 'parts', label: 'GRN (Receiving)',          path: '/grn',          icon: Truck,   moduleKey: 'procurement_grn',       description: 'Receive parts from suppliers.', keywords: 'purchase receive', priority: 8 },
    { id: 'p-grtn',      moduleGroup: 'parts', label: 'GRTN (Returns)',           path: '/grtn',         icon: Undo2,   moduleKey: 'procurement_grtn',      description: 'Return parts to supplier.', keywords: 'return supplier' },
    { id: 'p-store',     moduleGroup: 'parts', label: 'Store Sale',               path: '/store-sale',   icon: Store,   moduleKey: 'sales_store',           description: 'Counter parts sale (SS invoice).', keywords: 'counter sale', priority: 7 },
    { id: 'p-ssr',       moduleGroup: 'parts', label: 'Store Sale Returns (SSR)', path: '/ssr',          icon: RotateCcw, moduleKey: 'sales_ssr',           description: 'Customer returns from Store Sale.', keywords: 'return customer' },
    { id: 'p-issue',     moduleGroup: 'parts', label: 'Parts Issue to JC',        path: '/parts-issue', icon: Package, moduleKey: 'workshop_parts_issue', description: 'Issue parts against a Job Card.', keywords: 'sir', priority: 8 },
    { id: 'p-requisitions', moduleGroup: 'parts', label: 'Parts Counter (Tablet Requests)', path: '/parts-requisitions', icon: Package, moduleKey: 'parts_requisition', description: 'Issue the parts customers signed for on the service tablet.', keywords: 'requisition tablet counter pr', priority: 9 },
    { id: 'p-settings',  moduleGroup: 'parts', label: 'Inventory Settings',       path: '/inventory-settings', icon: SlidersHorizontal, moduleKey: 'inventory_settings', description: 'Tax rates, warehouses, brands.', keywords: 'config setup' },

    // ── Paint Lab ────────────────────────────────────────────
    { id: 'pl-dash',     moduleGroup: 'paint-lab', label: 'Paint Dashboard',      path: '/paint/dashboard', icon: PieChart,    moduleKey: 'paint_lab_dashboard', description: 'Stock KPIs + recent activity.', keywords: 'kpi' },
    { id: 'pl-items',    moduleGroup: 'paint-lab', label: 'Paint Items',          path: '/paint/items',     icon: Palette,     moduleKey: 'paint_lab_items',     description: 'Paint master.', keywords: 'inventory' },
    { id: 'pl-grn',      moduleGroup: 'paint-lab', label: 'Paint GRN',            path: '/paint/grn',       icon: Truck,       moduleKey: 'paint_lab_grn',       description: 'Receive paint from supplier.', keywords: 'purchase', priority: 7, isQueue: true },
    { id: 'pl-grtn',     moduleGroup: 'paint-lab', label: 'Paint GRTN',           path: '/paint/grtn',      icon: Undo2,       moduleKey: 'paint_lab_grtn',      description: 'Return paint to supplier.', keywords: 'return' },
    { id: 'pl-issue',    moduleGroup: 'paint-lab', label: 'Paint Issue',          path: '/paint/issue',     icon: Wrench,      moduleKey: 'paint_lab_issue',     description: 'Issue paint to Job Card.', keywords: 'consume', priority: 8 },
    { id: 'pl-reports',  moduleGroup: 'paint-lab', label: 'Paint Reports',        path: '/paint/reports',   icon: FileBarChart,moduleKey: 'paint_lab_reports',   description: 'Stock ledger, purchase, consumption.', keywords: 'reports' },
    { id: 'pl-settings', moduleGroup: 'paint-lab', label: 'Paint Settings',       path: '/paint/settings',  icon: SettingsIcon,moduleKey: 'paint_lab_settings',  description: 'UOM, categories, warehouses.', keywords: 'config' },

    // ── Finance ──────────────────────────────────────────────
    { id: 'f-coa',       moduleGroup: 'finance', label: 'Chart of Accounts',      path: '/coa',                     icon: Landmark,    moduleKey: 'finance_coa',       description: 'COA hierarchy master.', keywords: 'gl accounts' },
    { id: 'f-fixed-assets', moduleGroup: 'finance', label: 'Fixed Assets',       path: '/fixed-assets',            icon: Percent,     moduleKey: 'finance_fixed_assets', description: 'IAS 16 non-current asset register and SLM depreciation runs.', keywords: 'depreciation asset ias16 slm' },
    { id: 'f-cpv',       moduleGroup: 'finance', label: 'Cash Payment (CPV)',     path: '/vouchers/cpv',            icon: Wallet,      moduleKey: 'finance_vouchers',  description: 'Cash-out voucher.', keywords: 'voucher' },
    { id: 'f-crv',       moduleGroup: 'finance', label: 'Cash Receipt (CRV)',     path: '/vouchers/crv',            icon: Receipt,     moduleKey: 'finance_vouchers',  description: 'Cash-in voucher.', keywords: 'voucher' },
    { id: 'f-bpv',       moduleGroup: 'finance', label: 'Bank Payment (BPV)',     path: '/vouchers/bpv',            icon: CreditCard,  moduleKey: 'finance_vouchers',  description: 'Bank payment voucher.', keywords: 'voucher' },
    { id: 'f-brv',       moduleGroup: 'finance', label: 'Bank Receipt (BRV)',     path: '/vouchers/brv',            icon: Landmark,    moduleKey: 'finance_vouchers',  description: 'Bank receipt voucher.', keywords: 'voucher' },
    { id: 'f-jv',        moduleGroup: 'finance', label: 'Journal Voucher (JV)',   path: '/vouchers/jv',             icon: ScrollText,  moduleKey: 'finance_vouchers',  description: 'General journal voucher.', keywords: 'voucher' },
    { id: 'f-vsearch',   moduleGroup: 'finance', label: 'Voucher Search',         path: '/vouchers',                icon: ListChecks,  moduleKey: 'finance_vouchers',  description: 'Find any posted voucher.', keywords: 'search', priority: 8 },
    { id: 'f-deptTag',   moduleGroup: 'finance', label: 'Tag Departments',        path: '/vouchers/department-tagging', icon: Building2, moduleKey: 'finance_vouchers',  description: 'Assign HR department to posted CPV/BPV/JV missing one.', keywords: 'department segregate' },
    { id: 'f-rcv',       moduleGroup: 'finance', label: 'Receive Payment',        path: '/payments/receive',        icon: Receipt,     moduleKey: 'payments',          description: 'Customer receipts with allocation.', keywords: 'payment', priority: 10 },
    { id: 'f-mkp',       moduleGroup: 'finance', label: 'Make Payment',           path: '/payments/make',           icon: Wallet,      moduleKey: 'payments',          description: 'Supplier / vendor payments.', keywords: 'payment', priority: 9 },
    { id: 'f-pos',       moduleGroup: 'finance', label: 'POS Settlement',         path: '/payments/pos-settlement', icon: CreditCard,  moduleKey: 'payments',          description: 'POS clearance to bank.', keywords: 'card', isQueue: true },
    { id: 'f-cheques',   moduleGroup: 'finance', label: 'Cheque Clearance',       path: '/payments/cheques',        icon: Receipt,     moduleKey: 'finance_cheques',   description: 'Move cheques from holding to bank.', keywords: 'cheque', isQueue: true },
    { id: 'f-acc-setup', moduleGroup: 'finance', label: 'Accounting Setup',       path: '/accounting/setup',        icon: SettingsIcon,moduleKey: 'accounting_setup',  description: 'System-account GL role mapping.', keywords: 'setup' },
    { id: 'f-tax-rates', moduleGroup: 'finance', label: 'Tax Rates',              path: '/accounting/tax-rates',    icon: SlidersHorizontal, moduleKey: 'accounting_setup', description: 'GST + PST rate config.', keywords: 'gst pst' },
    { id: 'f-banks',     moduleGroup: 'finance', label: 'Bank Accounts',          path: '/accounting/bank-accounts',icon: Landmark,    moduleKey: 'accounting_setup',  description: 'Registered bank accounts.', keywords: 'bank' },
    { id: 'f-biz-prof',  moduleGroup: 'finance', label: 'Business Profile',       path: '/settings/business-profile', icon: SettingsIcon, moduleKey: 'settings_business_profile', description: 'Legal name, NTN, letterhead.', keywords: 'company' },

    { id:'cro-appointments',moduleGroup:'crm',label:'CRO Appointments',path:'/cro/appointments',icon:Bell,anyPermissions:['cro_appointments','cro_workspace','cro_admin'],description:'Book workshop visits by customer, vehicle, department and campaign.',keywords:'appointment arrival schedule' },
    { id:'cro-appointment-arrivals',moduleGroup:'reports',section:'Customer Relations (CRO)',label:'Appointment Arrivals',path:'/reports/cro/appointment-arrivals',icon:Bell,permission:'report:cro_appointment_arrivals',description:'Expected customers by appointment date/time, department and visit status.',keywords:'appointment arrivals schedule no show' },
    { id:'cro-appointment-revenue',moduleGroup:'reports',section:'Customer Relations (CRO)',label:'Appointment Revenue',path:'/reports/cro/appointment-revenue',icon:LineChart,permission:'report:cro_appointment_revenue',description:'Finalized workshop business generated by appointed customers.',keywords:'appointment revenue business' },
    // ── CRM / CRO ────────────────────────────────────────────
    { id: 'crm-fu',      moduleGroup: 'crm', label: 'CRD Follow-Ups',           path: '/crd/follow-ups',       icon: Bell,           moduleKey: 'crd_followups',    description: 'Post-JC customer follow-up queue.', keywords: 'callback', priority: 8, isQueue: true },
    { id: 'crm-ws',      moduleGroup: 'crm', label: 'CRO Workspace',            path: '/cro/workspace',        icon: MessageSquare,  moduleKey: 'cro_workspace',    description: 'Complaint intake + assignment.', keywords: 'complaint', priority: 9, isQueue: true },
    { id: 'crm-ws-r',    moduleGroup: 'crm', label: 'My Complaints (Advisor)',  path: '/cro/workspace',        icon: MessageSquare,  moduleKey: 'cro_dept_responder', description: 'My assigned complaints.', keywords: 'complaint', priority: 10, isQueue: true },
    { id: 'crm-srv',     moduleGroup: 'crm', label: 'Post-Service Surveys',     path: '/cro/surveys',          icon: ClipboardCheck, moduleKey: 'cro_surveys',      description: 'Survey results.', keywords: 'nps' },
    { id: 'crm-srv-t',   moduleGroup: 'crm', label: 'Survey Templates',         path: '/cro/survey-templates', icon: SettingsIcon,   moduleKey: 'cro_admin',        description: 'Question set master.', keywords: 'template' },
    { id: 'crm-rem',     moduleGroup: 'crm', label: 'Service Reminders',        path: '/cro/reminders',        icon: Bell,           moduleKey: 'cro_reminders',    description: 'Upcoming service reminders.', keywords: 'reminder' },
    { id: 'crm-kyc',     moduleGroup: 'crm', label: 'KYC Flags',                path: '/cro/kyc-flags',        icon: Fingerprint,    moduleKey: 'cro_kyc',          description: 'Customer KYC anomalies.', keywords: 'kyc' },
    { id: 'crm-inq',     moduleGroup: 'crm', label: 'CRO Inquiries',            path: '/cro/inquiries',        icon: MessageSquare,  moduleKey: 'cro_inquiries',    description: 'General customer inquiries.', keywords: 'inquiry' },
    { id: 'crm-camp',    moduleGroup: 'crm', label: 'CRO Campaigns',            path: '/cro/campaigns',        icon: Ticket,         moduleKey: 'cro_admin',        description: 'Campaign broadcast manager.', keywords: 'campaign' },

    // ── Vehicle Sales ────────────────────────────────────────
    // moduleKey/anyPermissions values below match the actual role-based keys
    // each screen's own hasModule()/backend requireAny() checks use (see
    // pages/sales/*.jsx, routes/salesRoutes.js) — NOT the ad-hoc per-screen
    // keys this file originally had (sales_models, sales_bookings, etc.),
    // which were never registered in config/modules.js or granted to any
    // group, so every one of these tiles was silently filtered out of the
    // nav for every user, including admin (owner report 2026-08-07).
    // OR-lists below mirror App.jsx's sidebar guards for these same routes
    // (lines ~704-773) exactly, so the hub tile and the sidebar link never
    // disagree about who can see a given screen.
    { id: 's-month-locks', moduleGroup: 'sales', label: 'Booking Month Locks', path: '/sales/booking-month-locks', icon: ShieldCheck, permission: 'admin:booking_month_locks', description: 'Admin locks and unlocks booking months, with change history.', keywords: 'booking month lock unlock close period' },
    { id: 's-tracker-installations', salesForm: 'sales_form_tracker_installations', moduleGroup: 'sales', label: 'Tracker Installation', path: '/sales/tracker-installations', icon: Receipt, anyPermissions: ['sales_admin_settings','sales_master_settlement'], description: 'Record tracker company, installer, installation date and mobile for a booking.' },
    { id: 's-booking-services', salesForm: 'sales_form_booking_services', moduleGroup: 'sales', label: 'Insurance / Tracker / Registration', path: '/sales/booking-services', icon: Receipt, anyPermissions: ['sales_executive', 'sales_admin_settings'] },
    { id: 's-service-vendors', salesForm: 'sales_form_service_vendors', moduleGroup: 'sales', label: 'Service Vendors', path: '/sales/service-vendors', icon: Receipt, anyPermissions: ['sales_admin_settings', 'sales_admin_settings'] },
    { id: 's-service-bills', salesForm: 'sales_form_service_bills', moduleGroup: 'sales', label: 'Service Vendor Bills & Settlement', path: '/sales/service-bills', icon: Receipt, anyPermissions: ['sales_master_settlement', 'sales_admin_settings'] },
    { id: 'r-s-service-vendor', salesReport: 'report:booking_service_vendor', moduleGroup: 'sales-reports', section: 'Insurance, Tracker & Registration', label: 'Service Vendor Report', path: '/reports/sales/booking-service-vendor', icon: Receipt, permission: 'report:booking_service_vendor' },
    { id: 'r-s-service-salesperson', salesReport: 'report:booking_service_salesperson', moduleGroup: 'sales-reports', section: 'Insurance, Tracker & Registration', label: 'Service Salesperson Report', path: '/reports/sales/booking-service-salesperson', icon: Receipt, permission: 'report:booking_service_salesperson' },
    { id: 'r-s-service-incentives', salesReport: 'report:booking_service_incentives', moduleGroup: 'sales-reports', section: 'Insurance, Tracker & Registration', label: 'Service Incentive Sheet', path: '/reports/sales/booking-service-incentives', icon: Receipt, permission: 'report:booking_service_incentives' },
    { id: 's-executives', salesForm:'sales_form_executives',moduleGroup: 'sales', label: 'Sales Executives', path: '/sales/executives', icon: Users, anyPermissions: ['sales_admin_settings'], description: 'Choose who appears in booking salesperson lists.', keywords: 'salesperson executive setup staff' },
    { id: 's-models',    salesForm:'sales_form_models',moduleGroup: 'sales', label: 'Models',                path: '/sales/models',            icon: Car,          anyPermissions: ['sales_admin_settings', 'sales_executive', 'sales_agm', 'sales_gm', 'sales_reports'], description: 'Model master.', keywords: 'car' },
    { id: 's-variants',  salesForm:'sales_form_variants',moduleGroup: 'sales', label: 'Variants',              path: '/sales/variants',          icon: Car,          anyPermissions: ['sales_admin_settings', 'sales_executive', 'sales_agm', 'sales_gm', 'sales_reports'], description: 'Variant + pricing.', keywords: 'trim' },
    { id: 's-inv',       salesForm:'sales_form_inventory',moduleGroup: 'sales', label: 'Vehicle Inventory',     path: '/sales/inventory',         icon: Package,      anyPermissions: ['sales_admin_settings', 'sales_master_settlement', 'sales_executive', 'sales_agm', 'sales_gm', 'sales_reports'], description: 'On-hand chassis.', keywords: 'chassis' },
    { id: 's-book',      salesForm:'sales_form_bookings',moduleGroup: 'sales', label: 'Bookings',              path: '/sales/bookings',          icon: ClipboardList,anyPermissions: ['sales_executive', 'sales_agm', 'sales_gm', 'sales_reports', 'sales_admin_pricing', 'sales_admin_settings', 'sales_master_settlement'], description: 'Customer bookings.', keywords: 'sales', priority: 9 },
    { id: 's-cancelled-book', salesForm:'sales_form_cancelled_bookings',moduleGroup: 'sales', label: 'Cancelled Bookings', path: '/sales/cancelled-bookings', icon: ClipboardList, anyPermissions: ['sales_executive', 'sales_agm', 'sales_gm', 'sales_reports', 'sales_admin_pricing', 'sales_admin_settings'], description: 'View cancelled bookings, dates and reasons.', keywords: 'cancelled booking register' },
    { id: 's-inq',       salesForm:'sales_form_inquiries',moduleGroup: 'sales', label: 'Sales Inquiries',       path: '/sales/inquiries',         icon: MessageSquare,anyPermissions: ['sales_executive', 'sales_agm', 'sales_gm', 'sales_admin_settings', 'sales_reports'], description: 'Pre-booking inquiries.', keywords: 'lead' },
    { id: 's-neg',       salesForm:'sales_form_negotiations',moduleGroup: 'sales', label: 'Negotiations',          path: '/sales/negotiations',      icon: Handshake,    moduleKey: 'sales_admin_pricing',  description: 'Price + discount approvals.', keywords: 'discount', isQueue: true },
    { id: 's-cancel',    salesForm:'sales_form_cancellations',moduleGroup: 'sales', label: 'Cancellations',         path: '/sales/cancellations',     icon: Undo2,        anyPermissions: ['sales_executive', 'sales_agm', 'sales_gm', 'am_approve', 'admin_unfinalize', 'sales_admin_settings'], description: 'Booking cancellations.', keywords: 'cancel' },
    { id: 's-payvoid',   salesForm:'sales_form_payment_voids',moduleGroup: 'sales', label: 'Payment Voids',         path: '/sales/payment-voids',     icon: Undo2,        anyPermissions: ['sales_executive', 'sales_agm', 'sales_gm', 'am_approve', 'admin_unfinalize', 'sales_admin_settings'], description: 'Undo a payment recorded by mistake: AM approves, admin executes.', keywords: 'void payment reverse refund mistake', isQueue: true },
    { id: 's-histbook',  salesForm:'sales_form_historical',moduleGroup: 'sales', label: 'Historical Booking',    path: '/sales/historical-booking', icon: Undo2,       anyPermissions: ['sales_admin_settings', 'sales_gm'], description: 'Enter a deal done before DealerDesk and link its payments to vouchers already in the ledger.', keywords: 'historical past old backdated legacy link voucher' },
    { id: 's-histlink',  salesForm:'sales_form_historical_links',moduleGroup: 'sales', label: 'Historical Payment Links', path: '/sales/historical-links', icon: Undo2,      anyPermissions: ['sales_admin_settings', 'sales_gm', 'sales_agm'], description: 'Tie payments on old bookings to the vouchers already posted in the ledger.', keywords: 'historical link voucher ledger payment match', isQueue: true },
    { id: 's-inc-pol',   salesForm:'sales_form_incentive_policies',moduleGroup: 'sales', label: 'Incentive Policies',    path: '/sales/incentive-policies',icon: SlidersHorizontal, anyPermissions: ['sales_admin_settings', 'sales_gm', 'sales_reports'], description: 'Sales-staff incentive rules.', keywords: 'incentive' },
    { id: 's-inc-disb',  salesForm:'sales_form_incentive_disbursement',moduleGroup: 'sales', label: 'Incentive Disbursement',path: '/sales/incentive-disbursement', icon: DollarSign, anyPermissions: ['sales_admin_settings', 'sales_gm', 'sales_reports'], description: 'Pay incentives to staff.', keywords: 'incentive' },
    { id: 's-mst-inc',   salesForm:'sales_form_master_incentive',moduleGroup: 'sales', label: 'Master Incentive',      path: '/sales/master-incentive',  icon: Award,        anyPermissions: ['sales_master_settlement', 'sales_admin_settings', 'sales_gm', 'sales_reports'], description: 'Master-Changan incentive tracking.', keywords: 'master' },
    { id: 's-mst-rates', salesForm:'sales_form_master_rates',moduleGroup: 'sales', label: 'Master Incentive Rates', path: '/sales/master-incentive-rates', icon: SlidersHorizontal, anyPermissions: ['sales_admin_settings', 'sales_reports', 'sales_gm', 'sales_master_settlement'], description: 'Variant incentive amounts by effective dates, with previous rates retained.', keywords: 'master incentive policy history from to date' },
    { id: 's-mst-aging', salesReport:'report:incentive_receivable_aging',moduleGroup: 'sales', label: 'Master Incentive Aging', path: '/reports/sales/master-incentive-aging', icon: Award, anyPermissions: ['sales_reports', 'report:incentive_receivable_aging'], description: 'Booking-wise incentive balances, DMS numbers, posting status and age.', keywords: 'master incentive receivable booking dms aging' },
    { id: 's-recov',     salesForm:'sales_form_recovery',moduleGroup: 'sales', label: 'Sales Recovery',        path: '/sales/recovery',          icon: TrendingUp,   anyPermissions: ['sales_recovery', 'sales_admin_settings', 'sales_gm', 'sales_agm', 'sales_reports'], description: 'Payment recovery queue.', keywords: 'recovery' },
    { id: 's-draft-vou', salesForm:'sales_form_draft_vouchers',moduleGroup: 'sales', label: 'Draft Vouchers',        path: '/sales/draft-vouchers',    icon: FileClock,    anyPermissions: ['sales_master_settlement', 'sales_admin_settings', 'sales_gm'], description: 'Booking vouchers awaiting review + Finalize.', keywords: 'draft finalize voucher gl' },
    { id: 's-targets',   salesForm:'sales_form_hierarchy',moduleGroup: 'sales', label: 'Hierarchy & Targets',   path: '/sales/hierarchy-targets', icon: TrendingUp,   anyPermissions: ['sales_hierarchy', 'sales_admin_settings', 'sales_gm', 'sales_reports'], description: 'Sales-staff structure + monthly targets.', keywords: 'target' },
    { id: 's-reports', moduleGroup: 'sales', label: 'Sale Module Reports', path: '/module/sales-reports', icon: LineChart, anyPermissions: ['sales_reports', 'report:booking_register', 'report:vehicle_inventory', 'report:executive_performance', 'report:customer_advances_aging', 'report:booking_pipeline', 'report:vehicle_gr', 'report:vehicle_gi', 'report:vehicle_swaps', 'report:master_invoice_aging', 'report:incentive_receivable_aging', 'report:booking_account_reconciliation'], description: 'All vehicle-sales reports in one place.', keywords: 'reports balance cancelled aging pipeline' },
    { id: 's-cro-rep',   moduleGroup: 'sales', label: 'CRO Reports',           path: '/cro/reports',             icon: LineChart,    moduleKey: 'cro_reports',         description: 'Customer-relations reports.', keywords: 'cro' },

    // ── HR ───────────────────────────────────────────────────
    { id: 'hr-emp',      moduleGroup: 'hr', label: 'Employees',                 path: '/employees',              icon: Users,        moduleKey: 'hr_employees',  description: 'Employee master.', keywords: 'staff' },
    { id: 'hr-esalary',  moduleGroup: 'hr', label: 'Employee Salary Settings',  path: '/hr/employees-salary',    icon: Users,        moduleKey: 'hr_employees',  description: 'Per-employee salary / allowances / bank.', keywords: 'salary employee' },
    { id: 'hr-att',      moduleGroup: 'hr', label: 'Attendance',                path: '/hr/attendance',          icon: Users,        moduleKey: 'hr_attendance', description: 'Monthly absents / late / leave / working days.', keywords: 'attendance late absent' },
    { id: 'hr-sheet',    moduleGroup: 'hr', label: 'Salary Sheet',              path: '/hr/salary-sheet',        icon: Users,        moduleKey: 'hr_salary',     description: 'Monthly salary sheet + voucher posting.', keywords: 'salary payroll' },
    { id: 'hr-mess',     moduleGroup: 'hr', label: 'Mess Sheet',                path: '/hr/mess-sheet',          icon: Utensils,     moduleKey: 'hr_salary',     description: 'Monthly mess days + rate per employee.', keywords: 'mess food canteen' },
    { id: 'hr-fine',     moduleGroup: 'hr', label: 'Fine Settings',             path: '/hr/fine-settings',       icon: SettingsIcon, moduleKey: 'hr_settings',   description: 'Late-fine and absent-fine rates (global + monthly).', keywords: 'fine' },
    { id: 'hr-dept-acct',moduleGroup: 'hr', label: 'Dept Salary Accounts',      path: '/hr/dept-accounts',       icon: SettingsIcon, moduleKey: 'hr_settings',   description: 'Per-department GLs for salary / fuel / fine / mess / EOBI.', keywords: 'gl account salary dept' },
    { id: 'hr-cfg',      moduleGroup: 'hr', label: 'HR Config',                 path: '/hr-settings',            icon: SettingsIcon, moduleKey: 'hr_settings',   description: 'Departments, designations.', keywords: 'setup' },

    // ── Admin ────────────────────────────────────────────────
    { id: 'a-users',     moduleGroup: 'admin', label: 'User Management',      path: '/admin/users',       icon: UserCog,     moduleKey: 'admin_users',       description: 'Create / edit users.', keywords: 'user' },
    { id: 'a-perms',     moduleGroup: 'admin', label: 'Role Permissions',      path: '/admin/permissions', icon: KeyRound,    moduleKey: 'admin_permissions', description: 'Group ⇢ permission matrix.', keywords: 'rbac' },

    // ── Parties (grouped under Admin section for compactness) ─
    { id: 'a-parties',   moduleGroup: 'admin', label: 'Credit Parties',        path: '/customers',            icon: Users, moduleKey: 'crm_parties',    description: 'Named customer / supplier master.', keywords: 'party' },
    { id: 'a-pba',       moduleGroup: 'admin', label: 'Party Business Access', path: '/party-business-access', icon: ShieldCheck, moduleKey: 'crm_parties', description: 'Which business each party belongs to.', keywords: 'access' },
    { id: 'a-pcat',      moduleGroup: 'admin', label: 'Party Categories',      path: '/parties/categories',   icon: Users, anyPermissions: ['crm_parties', 'crm_party_category'], description: 'Individual, Corporate, Insurance or Master Motors — what the unpaid and recovery reports group by.', keywords: 'category individual corporate insurance master motors classify' },

    // ── Reports ──────────────────────────────────────────────
    // Owner ask 2026-07-17: each report tagged with a `section` label so the
    // Reports launcher tiles render under section headings instead of one
    // flat grid. Section order below drives display order on the launcher.
    { id: 'r-tb',        moduleGroup: 'reports', section: 'Financial Statements',  label: 'Trial Balance',       path: '/reports/trial-balance',       icon: FileBarChart, permission: 'report:trial_balance' },
    { id: 'r-tbx',       moduleGroup: 'reports', section: 'Financial Statements',  label: 'TB Extract',          path: '/reports/trial-balance-extract',icon: FileBarChart, permission: 'report:trial_balance_extract' },
    { id: 'r-gl',        moduleGroup: 'reports', section: 'Financial Statements',  label: 'GL Detail',           path: '/reports/gl-detail',           icon: ListChecks,   permission: 'report:gl_detail' },
    { id: 'r-recv-sub',  moduleGroup: 'reports', section: 'Financial Statements',  label: 'Receivables Sub-Ledger', path: '/reports/receivables-subledger', icon: ListChecks, permission: 'report:receivables_subledger', description: 'Trial-balance extract of one trade-receivables group, party by party, with each party ledger one click away.' },
    { id: 'r-pnl',       moduleGroup: 'reports', section: 'Financial Statements',  label: 'Profit & Loss',       path: '/reports/pnl',                 icon: ListChecks,   permission: 'report:pnl' },
    { id: 'r-pnl-dept',  moduleGroup: 'reports', section: 'Financial Statements',  label: 'P&L by Department',   path: '/reports/pnl-department',      icon: ListChecks,   permission: 'report:pnl_department', description: 'Sales / Service / Parts revenue vs cost, Admin (non-revenue) last.' },
    { id: 'r-exp-dept',  moduleGroup: 'reports', section: 'Financial Statements',  label: 'Expense by Department', path: '/reports/expense-by-department', icon: Building2,  permission: 'report:expense_by_department', description: 'Posted CPV/BPV/JV grouped by tagged HR department.' },
    { id: 'r-findash',   moduleGroup: 'reports', section: 'Financial Statements',  label: 'Financial Dashboard', path: '/reports/financial-dashboard', icon: PieChart,     anyPermissions: ['report:pnl_department', 'report:cash_credit_expense'], description: 'All charts in one place: P&L by Department + Cash/Credit vs Expense.' },
    { id: 'r-ratios',    moduleGroup: 'reports', section: 'Financial Statements',  label: 'Financial Ratios',    path: '/reports/financial-ratios',    icon: Gauge,        permission: 'report:financial_ratios', description: 'Absorption rate, gross margins, liquidity + solvency ratios, DSO/DPO, inventory turnover.' },
    { id: 'r-bs',        moduleGroup: 'reports', section: 'Financial Statements',  label: 'Balance Sheet',       path: '/reports/balance-sheet',       icon: ListChecks,   permission: 'report:balance_sheet' },
    { id: 'r-daybook',   moduleGroup: 'reports', section: 'Financial Statements',  label: 'Day Book',            path: '/reports/day-book',            icon: ListChecks,   permission: 'report:day_book' },
    { id: 'r-cust-stmt', moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Customer Statement',  path: '/reports/customer-statement',  icon: UserCog,      permission: 'report:customer_statement' },
    { id: 'r-sup-stmt',  moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Supplier Statement',  path: '/reports/supplier-statement',  icon: Truck,        permission: 'report:supplier_statement' },
    { id: 'r-p-open',    moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Party Open Invoices', path: '/reports/party-open-invoices', icon: ListChecks,   permission: 'report:party_open_invoices' },
    { id: 'r-p-cat',     moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Unpaid by Party Category', path: '/reports/unpaid-by-category', icon: Users, permission: 'report:party_outstanding_by_type', description: 'Who owes what, with aging, by Individual / Corporate / Insurance / Master Motors.', keywords: 'unpaid outstanding aging category individual corporate insurance' },
    { id: 'r-p-rec',     moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Recovery by Party Category', path: '/reports/recovery-by-category', icon: Wallet, permission: 'report:recovery_by_type', description: 'What was actually recovered in a period, by kind of party.', keywords: 'recovery recovered collection received category' },
    { id: 'r-p-jc',      moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Party Job Card History', path: '/reports/party-job-cards', icon: ClipboardList, permission: 'report:party_job_cards', description: 'Every job card for a party, paid or unpaid.', keywords: 'party job card paid unpaid history' },
    { id: 'r-p-ssr',     moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Store Sale Receivables', path: '/reports/store-sale-receivables', icon: ListChecks, permission: 'report:store_sale_receivables' },
    { id: 'r-p-ssr-custom', moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Store Sale Receivables (Custom View)', path: '/reports/store-sale-receivables-custom', icon: Wallet, permission: 'report:store_sale_receivables_custom', description: 'Same report, minus whichever parties are hidden via its settings page.' },
    { id: 'r-p-ssr-custom-settings', moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Hidden Parties (Custom View)', path: '/reports/store-sale-receivables-custom/settings', icon: SettingsIcon, permission: 'report:store_sale_receivables_custom', description: 'Pick which parties are left out of Store Sale Receivables (Custom View).' },
    { id: 'r-ra',        moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Receivables Aging',   path: '/reports/receivables-aging',   icon: ListChecks,   permission: 'report:receivables_aging' },
    { id: 'r-pa',        moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Payables Aging',      path: '/reports/payables-aging',      icon: ListChecks,   permission: 'report:payables_aging' },
    { id: 'r-ia',        moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Insurance Aging',     path: '/reports/insurance-aging',     icon: ListChecks,   permission: 'report:insurance_aging' },
    { id: 'r-walk',      moduleGroup: 'reports', section: 'Party Ledgers & Aging', label: 'Walk-in JC Pending',  path: '/reports/walkin-outstanding',  icon: ListChecks,   permission: 'report:walkin_outstanding' },
    { id: 'r-cash',      moduleGroup: 'reports', section: 'Cash & Bank',           label: 'Daily Cash Book',     path: '/reports/daily-cash-book',     icon: Wallet,       permission: 'report:daily_cash_book' },
    { id: 'r-bank',      moduleGroup: 'reports', section: 'Cash & Bank',           label: 'Bank Balances',       path: '/reports/bank-balances',       icon: Landmark,     permission: 'report:bank_balances' },
    { id: 'r-pos-p',     moduleGroup: 'reports', section: 'Cash & Bank',           label: 'POS Pending',         path: '/reports/pos-pending',         icon: CreditCard,   permission: 'report:pos_pending' },
    { id: 'r-chq',       moduleGroup: 'reports', section: 'Cash & Bank',           label: 'Cheques on Hand',     path: '/reports/cheques-on-hand',     icon: Receipt,      permission: 'report:cheques_on_hand' },
    { id: 'r-tax-s',     moduleGroup: 'reports', section: 'Tax',                   label: 'Tax Summary',         path: '/reports/tax-summary',         icon: Percent,      permission: 'report:tax_summary' },
    { id: 'r-tax-h',     moduleGroup: 'reports', section: 'Tax',                   label: 'Tax Rate History',    path: '/reports/tax-rate-history',    icon: Percent,      permission: 'report:tax_rate_history' },
    { id: 'r-sales',     moduleGroup: 'reports', section: 'Sales Analytics',       label: 'Sales Register',      path: '/reports/sales-register',      icon: ListChecks,   permission: 'report:sales_register' },
    { id: 'r-gm',        moduleGroup: 'reports', section: 'Sales Analytics',       label: 'Gross Margin',        path: '/reports/gross-margin',        icon: ListChecks,   permission: 'report:gross_margin' },
    { id: 'r-disc',      moduleGroup: 'reports', section: 'Sales Analytics',       label: 'Discount Given',      path: '/reports/discount-given',      icon: ListChecks,   permission: 'report:discount_given' },
    { id: 'r-gcr',       moduleGroup: 'reports', section: 'Audit',                 label: 'Gen-Customer Recon',  path: '/reports/gencust-reconciliation', icon: ListChecks,permission: 'report:gencust_reconciliation' },
    { id: 'r-va',        moduleGroup: 'reports', section: 'Audit',                 label: 'Voucher Audit Trail', path: '/reports/voucher-audit',       icon: ListChecks,   permission: 'report:voucher_audit' },
    { id: 'r-ve', moduleGroup: 'reports', section: 'Audit', label: 'Voucher Edit Audit', path: '/reports/voucher-edit-audit', icon: History, permission: 'report:voucher_audit', anyPermissions: ['report:voucher_audit', 'finance_vouchers:view'], description: 'Who edited each voucher on the selected dates, with before/after changes and usernames.', keywords: 'edit history changed user date voucher audit before after' },
    { id: 'r-saa',       moduleGroup: 'reports', section: 'Audit',                 label: 'System Account Audit',path: '/reports/system-account-audit',icon: ShieldCheck,  permission: 'report:system_account_audit' },
    { id: 'r-charity',   moduleGroup: 'reports', section: 'Audit',                 label: 'Charity Tracker',     path: '/reports/charity',              icon: HeartHandshake, permission: 'charity_view', description: 'Every 1% charity accrual with voucher detail.' },
    { id: 'r-unfin',     moduleGroup: 'reports', section: 'Audit',                 label: 'Unfinalize Log (JC)', path: '/reports/unfinalize-log',       icon: Undo2,        anyPermissions: ['report:unfinalize_log', 'am_approve', 'admin_unfinalize'], description: 'JC unfinalize requests: pending, approved, executed, rejected.' },
    { id: 'r-revsplit',  moduleGroup: 'reports', section: 'Sales Analytics',       label: 'Revenue Split',       path: '/reports/revenue-split',        icon: ListChecks,   permission: 'report:revenue_split', description: 'All revenue split into Cash (walk-in) vs Credit (named party).' },
    { id: 'r-cce',       moduleGroup: 'reports', section: 'Sales Analytics',       label: 'Cash/Credit vs Expense', path: '/reports/cash-credit-expense', icon: ListChecks, permission: 'report:cash_credit_expense', description: 'Store Sale & Job Card: Cash vs Credit revenue against direct cost.' },
    { id: 'r-bu-pnl',    moduleGroup: 'reports', section: 'Sales Analytics',       label: 'Business Unit P&L',   path: '/reports/bu-pnl',               icon: ListChecks,   permission: 'report:bu_pnl', description: 'Per-BU revenue (labour + parts) vs direct expenses (spares, paint, sublet), Cash/Credit split.' },
    { id: 'r-ss-pnl',    moduleGroup: 'reports', section: 'Sales Analytics',       label: 'Store Sale P&L',      path: '/reports/store-sale-pnl',       icon: ListChecks,   permission: 'report:store_sale_pnl', description: 'Store Sale revenue vs cost per finalized invoice, rolled up by party.' },
    { id: 'r-ss-care-of', moduleGroup: 'reports', section: 'Sales Analytics', label: 'Store Sale Care Of', path: '/reports/store-sale-care-of', icon: ListChecks, permission: 'report:store_sale_care_off', description: 'Business by Care Of with individual Store Sale invoices.', keywords: 'care off referral introduced business' },
    { id: 'r-jcr',       moduleGroup: 'reports', section: 'Workshop',              label: 'Job Card Register',   path: '/reports/service/job-card-register',   icon: ListChecks, permission: 'report:job_card_register' },
    { id: 'r-dms-jc', moduleGroup: 'reports', section: 'Workshop', label: 'DMS Job Card Lookup', path: '/reports/service/dms-job-cards', icon: ClipboardList, anyPermissions: ['workshop_jobs:view', 'report:job_card_register'], description: 'View all job cards in a date range, or search by DMS number.', keywords: 'dms job card number lookup date' },
    { id: 'r-jc-tax',    moduleGroup: 'reports', section: 'Workshop',              label: 'Tax Invoice Tracker', path: '/reports/service/tax-invoice-tracker', icon: ListChecks, permission: 'report:tax_invoice_tracker' },
    { id: 'r-adv',       moduleGroup: 'reports', section: 'Workshop',              label: 'Advisor Performance', path: '/reports/service/advisor-performance', icon: ListChecks, permission: 'report:advisor_performance' },
    { id: 'r-rev',       moduleGroup: 'reports', section: 'Workshop',              label: 'Revenue Summary',     path: '/reports/service/revenue-summary',     icon: ListChecks, permission: 'report:revenue_summary' },
    { id: 'r-ins',       moduleGroup: 'reports', section: 'Workshop',              label: 'Insurance Claims',    path: '/reports/service/insurance-claims',    icon: ListChecks, permission: 'report:insurance_claims' },
    { id: 'r-gr-odometer', moduleGroup: 'reports', section: 'Workshop', label: 'GR Monthly Odometer Report', path: '/reports/service/gr-odometer', icon: ListChecks, permission: 'report:gr_odometer', description: 'Customer, vehicle and work details in the selected month and odometer range.' },
    { id: 'r-mech',      moduleGroup: 'reports', section: 'Workshop',              label: 'Technician Performance',path: '/reports/service/technician-performance', icon: ListChecks, permission: 'report:mechanic_productivity' },
    { id: 'r-workshop-dept', moduleGroup: 'reports', section: 'Workshop', label: 'Workshop Department Performance', path: '/reports/service/department-performance', icon: ListChecks, permission: 'report:workshop_department_performance' },
    { id: 'r-lapsed',    moduleGroup: 'reports', section: 'Workshop',              label: 'Lapsed Customers',    path: '/reports/service/lapsed-customers',    icon: ListChecks, permission: 'report:lapsed_customers' },
    { id: 'r-inv-val',   moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Inventory Valuation', path: '/reports/inventory-valuation', icon: ListChecks,   permission: 'report:inventory_valuation' },
    { id: 'r-stk-mvt',   moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Stock Movement',      path: '/reports/parts/stock-movement',icon: ListChecks,   permission: 'report:stock_movement' },
    { id: 'r-reord',     moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Reorder Alert',       path: '/reports/parts/reorder-alert', icon: ListChecks,   permission: 'report:reorder_alert' },
    { id: 'r-p-sales',   moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Parts Sales Register',path: '/reports/parts/sales-register',icon: ListChecks,   permission: 'report:parts_sales_register' },
    { id: 'r-p-purch',   moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Purchase Summary',    path: '/reports/parts/purchase-summary',icon: ListChecks,  permission: 'report:purchase_summary' },
    { id: 'r-p-issued',  moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Parts Issued to JC',  path: '/reports/parts/issued-to-jc',  icon: ListChecks,   permission: 'report:parts_issued_to_jc' },
    { id: 'r-p-sold',    moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Parts Sold (Finalized)', path: '/reports/parts/sold-finalized', icon: ListChecks, permission: 'report:parts_sold_finalized', description: 'Parts sold via finalized JCs + optional Store Sales, split by BU and Cash/Credit.' },
    { id: 'r-p-margin',  moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'JC Parts Cost & Margin', path: '/reports/parts/jc-cost-margin', icon: ListChecks, permission: 'report:jc_parts_cost_margin', description: 'Part cost job-card-wise per business unit — each item with its purchase price, sale price and margin.' },
    { id: 'r-p-led',     moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Item Ledger',         path: '/reports/parts/item-ledger',   icon: ListChecks,   permission: 'report:item_ledger' },
    { id: 'r-ss-tax',    moduleGroup: 'reports', section: 'Parts & Inventory',     label: 'Store Sale Tax Invoice Tracker', path: '/reports/parts/tax-invoice-tracker', icon: ListChecks, permission: 'report:store_sale_tax_invoice_tracker' },
    { id:'r-s-deliveries',salesReport:'report:vehicle_deliveries',moduleGroup:'sales-reports',section:'Bookings',label:'Vehicle Deliveries - Daily & Monthly',path:'/reports/sales/vehicle-deliveries',icon:Truck,moduleKey:'sales_reports',permission:'report:booking_register',description:'Count delivered cars by day or month, with daily totals and customer/chassis details.',keywords:'delivered delivery cars daily monthly gate pass' },
    { id: 'r-s-book', salesReport:'report:booking_register',moduleGroup: 'sales-reports', section: 'Bookings', label: 'Booking Register', path: '/reports/sales/booking-register', icon: ListChecks, moduleKey: 'sales_reports', permission: 'report:booking_register', description: 'Active bookings, vehicle prices, payments and status.' },
    { id: 'r-s-cancel', salesReport:'report:cancelled_booking_register',moduleGroup: 'sales-reports', section: 'Bookings', label: 'Cancelled Booking Register', path: '/reports/sales/cancelled-booking-register', icon: ListChecks, moduleKey: 'sales_reports', permission: 'report:booking_register', description: 'Cancelled bookings with cancellation date and reason.', keywords: 'cancel cancellation' },
    { id: 'r-s-pipeline', salesReport:'report:booking_pipeline',moduleGroup: 'sales-reports', section: 'Bookings', label: 'Booking Pipeline', path: '/sales/reports?tab=pipeline', icon: LineChart, moduleKey: 'sales_reports', permission: 'report:booking_pipeline', description: 'Inquiries, bookings, allocation, invoicing and delivery.' },
    { id: 'r-s-bal', salesReport:'report:customer_balances',moduleGroup: 'sales-reports', section: 'Payments & Reconciliation', label: 'Customer Balance Payments', path: '/reports/sales/customer-balances', icon: ListChecks, moduleKey: 'sales_reports', permission: 'report:booking_register', description: 'Vehicle payments still due from customers, with promised delivery month.', keywords: 'outstanding unpaid car' },
    { id: 'r-s-payments', salesReport:'report:booking_payments',moduleGroup: 'sales-reports', section: 'Payments & Reconciliation', label: 'Booking Payment Status', path: '/reports/sales/booking-payments', icon: Wallet, moduleKey: 'sales_reports', permission: 'report:booking_register', description: 'Filter bookings by model, variant, salesperson and customer / Master payments: complete, partial or remaining.', keywords: 'car received sent master unpaid fully paid' },
    { id: 'r-s-account-bookings', salesReport:'report:account_bookings',moduleGroup: 'sales-reports', section: 'Payments & Reconciliation', label: 'Account Booking Links', path: '/reports/sales/account-bookings', icon: Landmark, moduleKey: 'sales_reports', permission: 'report:booking_register', description: 'Search an account code or name to see every linked sales booking, customer and vehicle.', keywords: 'coa ledger account attached linked customer booking' },
    { id: 'r-s-adv', salesReport:'report:customer_advances_aging',moduleGroup: 'sales-reports', section: 'Payments & Reconciliation', label: 'Customer Advances Aging', path: '/reports/sales/customer-advances-aging', icon: ListChecks, moduleKey: 'sales_reports', permission: 'report:customer_advances_aging', description: 'Customer advances grouped by booking age.' },
    { id: 'r-s-recon', salesReport:'report:booking_account_reconciliation',moduleGroup: 'sales-reports', section: 'Payments & Reconciliation', label: 'Booking Account Reconciliation', path: '/sales/reports?tab=bvrRecon', icon: ListChecks, moduleKey: 'sales_reports', permission: 'report:booking_account_reconciliation', description: 'Compare booking payments with their ledger entries.' },
    {id:'r-s-swaps',salesReport:'report:vehicle_swaps',moduleGroup:'sales-reports',section:'Inventory & Master Motors',label:'Swapped Vehicles',path:'/reports/sales/vehicle-swaps',icon:Truck,moduleKey:'sales_reports',permission:'report:vehicle_swaps',description:'Open Allocation vehicles swapped out of stock, with dates and supporting documents.',keywords:'swap swapped chassis inventory'},
    {id:'r-s-gr',salesReport:'report:gr_report',moduleGroup:'sales-reports',section:'Inventory & Master Motors',label:'GR Report',path:'/reports/sales/gr-report',icon:Truck,moduleKey:'sales_reports',permission:'report:vehicle_gr',description:'Vehicles At Dealership, with freight slips and arrival date range.',keywords:'at dealer arrival freight receipt GR'},
    {id:'r-s-gi',salesReport:'report:gi_report',moduleGroup:'sales-reports',section:'Inventory & Master Motors',label:'GI Report',path:'/reports/sales/gi-report',icon:Truck,moduleKey:'sales_reports',permission:'report:vehicle_gi',description:'Vehicles with issued gate passes, with delivery acceptance certificates and date range.',keywords:'gate pass delivery certificate GI'},
    { id: 'r-s-inv', salesReport:'report:vehicle_inventory',moduleGroup: 'sales-reports', section: 'Inventory & Master Motors', label: 'Vehicle Inventory', path: '/reports/sales/vehicle-inventory', icon: ListChecks, moduleKey: 'sales_reports', permission: 'report:vehicle_inventory', description: 'Vehicle stock, chassis, cost and inventory status.' },
    { id: 'r-s-stock-allocation', salesReport:'report:vehicle_stock_allocation',moduleGroup: 'sales-reports', section: 'Inventory & Master Motors', label: 'Vehicle Stock Allocation', path: '/reports/sales/vehicle-stock-allocation', icon: Truck, moduleKey: 'sales_reports', permission: 'report:vehicle_inventory', description: 'Vehicle chassis linked to bookings and customers; search DMS number or name, with booked / open allocation stock.', keywords: 'chassis customer name dms assigned open allocation' },
    { id: 'r-s-inv-variant', salesReport:'report:vehicle_inventory_by_variant',moduleGroup: 'sales-reports', section: 'Inventory & Master Motors', label: 'Vehicle Inventory by Variant', path: '/reports/sales/vehicle-inventory-by-variant', icon: Boxes, moduleKey: 'sales_reports', permission: 'report:vehicle_inventory', description: 'Model and variant stock counts: at Master, transit, dealer, allocated, delivered and returned.', keywords: 'car quantity available stock summary' },
    { id: 'r-s-inv-ledger', salesReport:'report:vehicle_inventory_ledger',moduleGroup: 'sales-reports', section: 'Inventory & Master Motors', label: 'Vehicle Inventory Ledger', path: '/reports/sales/vehicle-inventory-ledger', icon: ScrollText, moduleKey: 'sales_reports', permission: 'report:vehicle_inventory', description: 'Opening stock, chassis movements and running stock balance by variant.', keywords: 'car in out receipt delivery history' },
    { id: 'r-s-mi-aging', salesReport:'report:master_invoice_aging',moduleGroup: 'sales-reports', section: 'Inventory & Master Motors', label: 'Master Invoice Aging', path: '/sales/reports?tab=miAging', icon: FileClock, moduleKey: 'sales_reports', permission: 'report:master_invoice_aging', description: 'Allocated bookings waiting for Master invoicing.' },
    { id: 'r-s-mi-delivered', salesReport:'report:delivered_master_invoices',moduleGroup: 'sales-reports', section: 'Inventory & Master Motors', label: 'Delivered Vehicles — Master Invoice Pending', path: '/reports/sales/delivered-master-invoices', icon: FileClock, moduleKey: 'sales_reports', permission: 'report:master_invoice_aging', description: 'Delivered non-historical bookings awaiting invoice upload. Search customer name or CNIC and upload directly.', keywords: 'actual delivery missing master invoice upload customer cnic' },
    { id: 'r-s-inc-aging', salesReport:'report:incentive_receivable_aging',moduleGroup: 'sales-reports', section: 'Inventory & Master Motors', label: 'Master Incentive Aging — Booking Wise', path: '/reports/sales/master-incentive-aging', icon: Award, moduleKey: 'sales_reports', permission: 'report:incentive_receivable_aging', description: 'DMS and booking numbers, customer, variant, incentive accrued, received, outstanding and age.' },
    { id: 'r-s-exec', salesReport:'report:executive_performance',moduleGroup: 'sales-reports', section: 'Performance', label: 'Executive Performance', path: '/reports/sales/executive-performance', icon: ListChecks, moduleKey: 'sales_reports', permission: 'report:executive_performance', description: 'Bookings, payments and deliveries by sales executive.' },

    // ── Workflow ─────────────────────────────────────────────
    { id: 'wf-unfin',    moduleGroup: 'workflow', label: 'Unfinalize Requests', path: '/unfinalize-requests', icon: Workflow, moduleKey: 'am_approve', description: 'Approve reversal requests.', keywords: 'reverse approve', priority: 8, isQueue: true },
];

// ────────────────────────────────────────────────────────────
// Access helpers
// ────────────────────────────────────────────────────────────

/**
 * True if the given nav item's guard passes for the current user.
 * `hasModule` and `hasPermission` come from useAuth().
 */
export function canAccessNavItem(item, hasModule, hasPermission) {
    if (!item) return false;
    if(hasPermission?.('sales_individual_access')){
      if(item.salesForm)return hasPermission(item.salesForm+':view')||hasPermission(item.salesForm+':insert');
      if(item.salesReport)return hasPermission(item.salesReport);
      if(item.id==='s-reports')return NAV_ITEMS.some(i=>i.salesReport&&hasPermission(i.salesReport));
    }
    const okModule = item.moduleKey ? !!hasModule(item.moduleKey) : false;
    const okPerm   = item.permission
        ? !!(hasPermission && hasPermission(item.permission))
        : false;
    // Optional list-form guard for items reachable via multiple roles
    // (e.g. an Unfinalize report visible to AMs, admins, or dedicated
    // report-viewers). Item is visible if the user matches ANY entry.
    const okAny = Array.isArray(item.anyPermissions) && item.anyPermissions.length
        ? item.anyPermissions.some(k => hasModule(k) || (hasPermission && hasPermission(k)))
        : false;
    if (item.anyPermissions) return okAny;
    if (item.moduleKey && item.permission) return okModule || okPerm;
    if (item.moduleKey) return okModule;
    if (item.permission) return okPerm;
    return true;   // no guards → public
}

/** All nav items the current user can access. */
export function getVisibleNavItems(hasModule, hasPermission) {
    return NAV_ITEMS.filter(it => canAccessNavItem(it, hasModule, hasPermission));
}

/** Module groups (with items) that have at least one visible item. */
export function getVisibleModuleGroups(hasModule, hasPermission) {
    const visible = getVisibleNavItems(hasModule, hasPermission);
    const groupsInUse = new Set(visible.map(v => v.moduleGroup));
    // Always include the Dashboard group so `/` never disappears.
    groupsInUse.add('dashboard');
    return MODULE_GROUPS.filter(g => groupsInUse.has(g.id));
}

/** Items belonging to one group, filtered by access. */
export function getModuleActions(groupId, hasModule, hasPermission) {
    return NAV_ITEMS
        .filter(it => it.moduleGroup === groupId)
        .filter(it => canAccessNavItem(it, hasModule, hasPermission));
}

/** Look up a group's metadata by id. */
export function getGroup(groupId) {
    return MODULE_GROUPS.find(g => g.id === groupId) || null;
}

/**
 * Top-priority actions the user can access, ranked by `priority` descending.
 * Used by the dashboard's "My Workspace" strip. Pass `limit` (default 8) to
 * cap the returned list.
 */
export function getWorkspaceActions(hasModule, hasPermission, limit = 8) {
    return getVisibleNavItems(hasModule, hasPermission)
        .filter(it => Number(it.priority) > 0)
        .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0))
        .slice(0, limit);
}

/** Queue/worklist items the user can access (My Queues section). */
export function getQueueActions(hasModule, hasPermission) {
    return getVisibleNavItems(hasModule, hasPermission)
        .filter(it => it.isQueue);
}

/** Report items the user can access (My Reports section). */
export function getVisibleReports(hasModule, hasPermission) {
    return getVisibleNavItems(hasModule, hasPermission)
        .filter(it => it.moduleGroup === 'reports' || it.moduleGroup === 'sales-reports');
}

/** All content the dashboard needs, computed in one pass for a given auth. */
export function getDashboardForUser(hasModule, hasPermission) {
    const groups     = getVisibleModuleGroups(hasModule, hasPermission);
    const workspace  = getWorkspaceActions(hasModule, hasPermission);
    const queues     = getQueueActions(hasModule, hasPermission);
    const reports    = getVisibleReports(hasModule, hasPermission);
    // Non-Dashboard, non-Reports groups — used by "My Modules".
    const moduleCards = groups.filter(g => g.id !== 'dashboard' && g.id !== 'reports');
    const hasAnything = groups.some(g => g.id !== 'dashboard');
    return { groups, workspace, queues, reports, moduleCards, hasAnything };
}
