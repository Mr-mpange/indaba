import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { pages, type PageKey, canPreviewPage } from '@/lib/mtc-data';
import { Shell } from './shell';
import { DemoLabel, RequestDialog } from './shared';
import { previewAction } from '@/lib/mtc-actions';
import { useAccessRole, useAccount } from './account';
import { canCreatePageWithPermissions, canOpenPageWithPermissions } from '@/lib/mtc-actions';

export function Workspace({ page, children, action }: { page: PageKey; children: ReactNode; action?: ReactNode }) {
  const role = useAccessRole();
  const account = useAccount();
  const mode = previewAction(role, page);
  const canView = account.user ? canOpenPageWithPermissions(page, account.permissions) : canPreviewPage(role, page);
  // A preview can show role-specific navigation and pages, but it never grants mutation capability.
  const canAct = account.user ? canCreatePageWithPermissions(page, account.permissions) : false;
  const canUseGenericRequest = ['sourcing', 'suppliers', 'procurement', 'payments', 'warehouses', 'shipments', 'customers'].includes(page);
  const staffWarehouseView = role === 'Warehouse & Logistics Staff' && page === 'warehouses';
  const headerAction = staffWarehouseView ? null : account.user ? (canAct ? action ?? (canUseGenericRequest ? <CreateRequestAction page={page} /> : null) : null) : (canAct ? action ?? (mode === 'create' ? <CreateRequestAction page={page} /> : null) : null);
  return <Shell page={page}><div className="page-heading"><div><div className="mb-2"><DemoLabel>Live backend data</DemoLabel></div><h1>{pages[page].title}</h1><p>{pages[page].description}</p></div><div className="page-actions">{canView && headerAction}</div></div>{canView ? children : <div className="empty-state"><h2>Not included in this role</h2><p>Your account does not have permission to open this workspace.</p></div>}</Shell>;
}

function CreateRequestAction({ page }: { page: PageKey }) {
  const [request, setRequest] = useState(false);
  return <><Button type="button" variant="secondary" size="sm" onClick={() => setRequest(true)}><Plus />{pages[page].action}</Button><RequestDialog page={page} open={request} onClose={() => setRequest(false)} /></>;
}
