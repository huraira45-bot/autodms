import { useAuth } from './AuthContext';
import { useSalesAccess } from './useSalesAccess';
export function useTrackerPermissions() {
  const access = useSalesAccess('tracker_installations'),
    { hasModule } = useAuth();
  const legacy = hasModule('sales_admin_settings') || hasModule('sales_master_settlement');
  return Object.fromEntries(
    ['view', 'insert', 'edit', 'delete'].map((a) => [a, access.allows(a, legacy)]),
  );
}
