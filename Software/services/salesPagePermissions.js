const catalog = require('../shared/salesAccess.json');
const ACTIONS = ['view', 'insert', 'edit', 'delete'];
const formKey = (id, action = 'view') => `sales_form_${id}:${action}`;
const strict = (user) => user?.permissions?.includes(catalog.marker);
function expandSalesPermissions(keys, admin = false) {
  const out = new Set(keys);
  if (out.has(catalog.marker)) return [...out];
  for (const form of catalog.forms)
    for (const action of ACTIONS) {
      if (admin || form.legacy[action].some((k) => out.has(k))) out.add(`${form.key}:${action}`);
    }
  for (const report of catalog.reports)
    if (admin || out.has('sales_reports') || out.has(report.legacy)) out.add(report.key);
  out.add(catalog.marker);
  return [...out];
}
const f = (id, action) => formKey(id, action);
const anyForm = (ids, actions = ['view', 'insert', 'edit']) =>
  ids.flatMap((id) => actions.map((a) => f(id, a)));
const reports = (ids) => catalog.reports.filter((r) => ids.includes(r.id)).map((r) => r.key);
const options = [
  ...anyForm([
    'bookings',
    'historical',
    'historical_links',
    'inventory',
    'models',
    'variants',
    'master_rates',
  ]),
  ...catalog.reports.map((r) => r.key),
];
function classify(path, method) {
  const read = method === 'get';
  let action = read
    ? 'view'
    : method === 'delete'
      ? 'delete'
      : method === 'post'
        ? 'insert'
        : 'edit';
  const policy = (id, a = action, protectedAction = false) => ({
    keys: [f(id, a)],
    protectedAction,
  });
  if (path.startsWith('/booking-month-locks'))
    return { keys: [], protectedAction: true, legacyOnly: true };
  if (
    path.endsWith('/date') ||
    path.endsWith('/cancel-closed') ||
    path.endsWith('/customer') ||
    path.endsWith('/party')
  )
    return {
      keys: [f('bookings', read ? 'view' : path.endsWith('/cancel-closed') ? 'delete' : 'edit')],
      protectedAction: true,
    };
  if (path === '/customers')
    return { keys: [f('bookings', 'insert'), f('historical', 'insert')], protectedAction: true };
  if (/\/(link-coa|create-coa-leaf)$/.test(path))
    return { keys: [f('bookings', 'edit'), f('historical_links', 'edit')], protectedAction: true };
  if (read && (path === '/models' || path === '/variants' || path === '/executives'))
    return { keys: options };
  if (path === '/staff-options')
    return {
      keys: anyForm([
        'hierarchy',
        'incentive_policies',
        'incentive_disbursement',
        'master_incentive',
        'bookings',
        'executives',
      ]),
    };
  if (path.startsWith('/models')) return policy('models');
  if (path.startsWith('/variants')) return policy('variants');
  if (path.startsWith('/executives')) return policy('executives', read ? 'view' : 'edit');
  if (
    read &&
    (path.startsWith('/customers/') ||
      path === '/customer-identity-warnings' ||
      path.startsWith('/coa/') ||
      path.startsWith('/parties/'))
  )
    return { keys: anyForm(['bookings', 'historical', 'historical_links']) };
  if (path.startsWith('/vehicle-swaps/'))
    return read
      ? { keys: [...anyForm(['inventory']), 'report:vehicle_swaps'] }
      : policy('inventory', 'edit');
  if (path.startsWith('/vehicles')) {
    if (read && path.includes('/freight-slips/') && path.endsWith('/download'))
      return { keys: [f('inventory'), 'report:gr_report'] };
    if (read)
      return {
        keys: [
          ...anyForm(['inventory', 'bookings', 'historical', 'historical_links']),
          ...reports([
            'vehicle_inventory',
            'vehicle_stock_allocation',
            'vehicle_inventory_by_variant',
            'vehicle_inventory_ledger',
          ]),
        ],
      };
    return policy(
      'inventory',
      method === 'delete'
        ? 'delete'
        : path.includes('/freight-slips') || path.endsWith('/swap')
          ? 'edit'
          : action,
    );
  }
  if (path === '/bookings/cancelled') return policy('cancelled_bookings');
  if (path.startsWith('/bookings')) {
    if (read)
      return {
        keys: [f('bookings'), ...anyForm(['historical_links', 'cancellations', 'payment_voids'])],
      };
    if (path.endsWith('/cancel') || path.includes('/documents/:docId'))
      return policy('bookings', 'delete');
    if (path === '/bookings') return policy('bookings', 'insert');
    // Financial settlement and approval authorities remain additional requirements.
    const sensitive =
      /(discount|master-agreed-amount|payments|pay-master|master-payments|post-master-invoice|enable-partial-delivery|finance-cosign|issue-gate-pass|swap-vehicle)$/.test(
        path,
      ) || path.includes('/master-payments/');
    return policy('bookings', 'edit', sensitive);
  }
  if (path.startsWith('/historical')) {
    if (path === '/historical/bookings') return policy('historical', 'insert');
    if (read) return { keys: [...anyForm(['historical', 'historical_links']), f('bookings')] };
    return {
      keys: [
        f(
          'historical_links',
          method === 'delete' || path.endsWith('/unlink-master') || path.endsWith('/unlink')
            ? 'delete'
            : 'edit',
        ),
        f('bookings', 'edit'),
      ],
    };
  }
  if (path.startsWith('/payment-voids'))
    return policy('payment_voids', read ? 'view' : 'edit', !read);
  if (path.startsWith('/cancellations'))
    return policy('cancellations', read ? 'view' : 'edit', !read);
  if (path.startsWith('/inquiries')) return policy('inquiries', read ? 'view' : 'edit');
  if (path.startsWith('/negotiations'))
    return policy('negotiations', read ? 'view' : 'edit', !read);
  if (path.startsWith('/incentive-policies')) return policy('incentive_policies');
  if (path.startsWith('/incentive-assignments'))
    return policy(
      'incentive_policies',
      read ? 'view' : path.endsWith('/deactivate') ? 'edit' : 'insert',
    );
  if (path.startsWith('/incentives'))
    return policy('incentive_disbursement', read ? 'view' : 'insert', !read);
  if (path.startsWith('/master-incentive/rate'))
    return read
      ? { keys: [...anyForm(['master_rates']), ...reports(['incentive_receivable_aging'])] }
      : policy('master_rates', path.endsWith('/end') ? 'edit' : 'insert');
  if (path.startsWith('/master-incentive'))
    return policy(
      'master_incentive',
      read ? 'view' : /\/(revoke|mark-cert-received)$/.test(path) ? 'edit' : 'insert',
      !read,
    );
  if (path.startsWith('/recovery'))
    return policy(
      'recovery',
      read
        ? 'view'
        : path.endsWith('/write-off')
          ? 'delete'
          : path.endsWith('/mark-paid') || path.endsWith('/sweep-overdue')
            ? 'edit'
            : 'insert',
      !read,
    );
  if (path.startsWith('/hierarchy') || path.startsWith('/targets'))
    return policy('hierarchy', read ? 'view' : path.endsWith('/end') ? 'edit' : 'insert');
  if (path === '/draft-vouchers') return policy('draft_vouchers');
  return { keys: [] };
}
const reportEndpoints = {
  'vehicle-swaps': 'vehicle_swaps',
  'gr-report': 'gr_report',
  'gi-report': 'gi_report',
  'vehicle-deliveries': 'vehicle_deliveries',
  'account-bookings': 'account_bookings',
  'delivered-master-invoices': 'delivered_master_invoices',
  'vehicle-stock-allocation': 'vehicle_stock_allocation',
  'vehicle-inventory-by-variant': 'vehicle_inventory_by_variant',
  'vehicle-inventory-ledger': 'vehicle_inventory_ledger',
  'booking-payments': 'booking_payments',
  'booking-register': 'booking_register',
  'cancelled-booking-register': 'cancelled_booking_register',
  'customer-balances': 'customer_balances',
  'vehicle-inventory': 'vehicle_inventory',
  'executive-performance': 'executive_performance',
  'customer-advances-aging': 'customer_advances_aging',
  'booking-pipeline': 'booking_pipeline',
  'master-invoice-aging': 'master_invoice_aging',
  'incentive-receivable-aging': 'incentive_receivable_aging',
  'master-incentive-aging': 'incentive_receivable_aging',
  'booking-account-reconciliation': 'booking_account_reconciliation',
};
function reportPolicy(path) {
  const endpoint = path.slice(1).split('/')[0];
  if (endpoint === 'vehicle-inventory-options')
    return {
      keys: reports([
        'vehicle_inventory',
        'vehicle_stock_allocation',
        'vehicle_inventory_by_variant',
        'vehicle_inventory_ledger',
      ]),
    };
  if (endpoint === 'master-incentive-options')
    return { keys: reports(['incentive_receivable_aging']) };
  const id = reportEndpoints[endpoint];
  const report = catalog.reports.find((r) => r.id === id);
  return { keys: report ? [report.key] : [] };
}
function installSalesPermissions(router, isReport = false) {
  for (const layer of router.stack) {
    if (!layer.route) continue;
    const method = Object.keys(layer.route.methods)[0];
    const policy = isReport ? reportPolicy(layer.route.path) : classify(layer.route.path, method);
    const original = layer.route.stack[0].handle;
    layer.route.stack[0].handle = function salesPageGuard(req, res, next) {
      if (req.user?.groupId === 1) return next();
      if (!strict(req.user)) return original(req, res, next);
      if (policy.legacyOnly) return original(req, res, next);
      if (!policy.keys.some((k) => req.user.permissions.includes(k)))
        return res.status(403).json({
          error: 'Permission denied',
          missing: policy.keys.join(' OR ') || 'Sales form access',
        });
      if (policy.protectedAction) return original(req, res, next);
      return next();
    };
  }
}
module.exports = {
  catalog,
  strict,
  formKey,
  expandSalesPermissions,
  classify,
  reportPolicy,
  installSalesPermissions,
};
