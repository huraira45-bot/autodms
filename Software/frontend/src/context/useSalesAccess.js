import { useAuth } from './AuthContext';
import catalog from '../../../shared/salesAccess.json';
export function useSalesAccess(id) {
  const { user, hasPermission } = useAuth();
  const individual = user?.groupId !== 1 && user?.permissions?.includes(catalog.marker);
  return {
    individual,
    allows: (action, legacy = true) =>
      user?.groupId === 1
        ? true
        : individual
          ? hasPermission(`sales_form_${id}:${action}`)
          : legacy,
  };
}
export function salesLocationAllowed(location, user) {
  if (user?.groupId === 1 || !user?.permissions?.includes(catalog.marker)) return null;
  const keys = new Set(user.permissions);
  const path = location.pathname;
  if (path === '/module/sales-reports') return catalog.reports.some((r) => keys.has(r.key));
  const report =
    catalog.reports.find((r) => r.path === path + (location.search || '')) ||
    catalog.reports.find((r) => r.path === path);
  if (report) return keys.has(report.key);
  if (path === '/sales/reports') {
    const tab = new URLSearchParams(location.search).get('tab');
    const id = {
      pipeline: 'booking_pipeline',
      miAging: 'master_invoice_aging',
      incAging: 'incentive_receivable_aging',
      bvrRecon: 'booking_account_reconciliation',
      customerBalances: 'customer_balances',
    }[tab];
    return id ? keys.has('report:' + id) : catalog.reports.some((r) => keys.has(r.key));
  }
  const form = catalog.forms.find((f) => path === f.path || path.startsWith(f.path + '/'));
  if (form && form.id === 'historical')
    return keys.has(form.key + ':view') || keys.has(form.key + ':insert');
  if (form) {
    const action = path === '/sales/bookings/new' ? 'insert' : 'view';
    return keys.has(form.key + ':' + action);
  }
  return null;
}
