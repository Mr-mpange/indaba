import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { roles, type Role } from '@/lib/mtc-data';
import { useTradeStore } from '@/lib/mtc-store';
import { mtcAuth, mtcDataApi } from '@/lib/mtc-api';

type Account = { user: { id: string; email: string; name: string } | null; profile: { company?: string } | null; role: string | null; permissions: string[]; loading: boolean; error: string; refresh: () => Promise<void> };
const AccountContext = createContext<Account>({ user: null, profile: null, role: null, permissions: [], loading: true, error: '', refresh: async () => {} });

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<Account, 'refresh'>>({ user: null, profile: null, role: null, permissions: [], loading: true, error: '' });
  async function refresh() {
    if (!mtcAuth.currentUserId()) {
      setState({ user: null, profile: null, role: null, permissions: [], loading: false, error: '' });
      return;
    }
    try {
      const organisation = await mtcDataApi.organisation();
      const signedInUserId = mtcAuth.currentUserId();
      const membership = organisation.memberships?.find(item => item.user.id === signedInUserId);
      if (!membership) throw new Error('No active organisation membership');
      setState({ user: membership.user, profile: { company: organisation.name }, role: membership.role.name, permissions: membership.role.permissions ?? [], loading: false, error: '' });
    } catch (error) {
      // mtcApi clears the token only after an unauthorized response cannot be
      // refreshed. Network errors and server failures should not sign the user
      // out or bounce them back to the login page.
      setState({ user: null, profile: null, role: null, permissions: [], loading: false, error: error instanceof Error && !/401|Unauthorized/i.test(error.message) ? error.message : '' });
    }
  }
  useEffect(() => {
    void refresh();
    const onSessionChange = () => { void refresh(); };
    window.addEventListener('mtc:session-change', onSessionChange);
    return () => window.removeEventListener('mtc:session-change', onSessionChange);
  }, []);
  return <AccountContext.Provider value={{ ...state, refresh }}>{children}</AccountContext.Provider>;
}
export function useAccount() { return useContext(AccountContext); }
export function useAccessRole() {
  const account = useAccount(); const preview = useTradeStore(s => s.role);
  if (!account.user) return preview;
  if (account.role && (roles as readonly string[]).includes(account.role)) return account.role as Role;
  const permissions = account.permissions;
  if (permissions.includes('*') || permissions.includes('platform.users.manage')) return 'Super Admin';
  if (permissions.some(permission => permission.startsWith('warehouse.') || permission.startsWith('logistics.'))) return 'Warehouse & Logistics Staff';
  if (permissions.some(permission => ['payments.', 'procurement.', 'sourcing.', 'crm.'].some(prefix => permission.startsWith(prefix)))) return 'Operator';
  return 'Customer';
}
