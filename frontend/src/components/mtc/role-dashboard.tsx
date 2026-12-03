import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowRight, ClipboardList, CreditCard, Package, Ship, Warehouse } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { mtcDataApi, tradeApi, type OperationalExceptionRecord } from '@/lib/mtc-api';
import { roleDashboards } from '@/lib/mtc-dashboard';
import { canPreviewPage, type Role } from '@/lib/mtc-data';
import { Shell } from './shell';
import { useAccount } from './account';

const actions = [
  { title: 'Submit a request', detail: 'Tell MTC Global what you need to move or store', to: '/sourcing', icon: ClipboardList },
  { title: 'Deals', detail: 'Review AI generated offers and accepted terms', to: '/deals', icon: ClipboardList },
  { title: 'Orders', detail: 'Follow fulfillment and payment status', to: '/orders', icon: Package },
  { title: 'Warehouses', detail: 'Find or manage storage capacity', to: '/warehouses', icon: Warehouse },
  { title: 'Shipments', detail: 'View confirmed shipment milestones', to: '/shipments', icon: Ship },
  { title: 'Payments', detail: 'Open digital payment activity', to: '/payments', icon: CreditCard },
];

export function RoleDashboard({ role, roleLabel }: { role: Role; roleLabel: string }) {
  const account = useAccount();
  const profile = roleDashboards[role];
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof mtcDataApi.summary>> | null>(null);
  const [error, setError] = useState('');
  const [exceptions, setExceptions] = useState<OperationalExceptionRecord[]>([]);
  const [exceptionError, setExceptionError] = useState('');
  const canReadSummary = !account.user || account.permissions.includes('*') || account.permissions.includes('reports.view');
  useEffect(() => {
    let active = true;
    if (!canReadSummary) { setSummary(null); setError(''); return () => { active = false; }; }
    void mtcDataApi.summary().then(data => { if (active) setSummary(data); }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Workspace data is unavailable.'); });
    return () => { active = false; };
  }, [canReadSummary]);
  useEffect(() => {
    if (role !== 'Operator' && role !== 'Super Admin') return;
    let active = true;
    void tradeApi.exceptions().then(result => { if (active) setExceptions(result.items ?? []); }).catch(cause => { if (active) setExceptionError(cause instanceof Error ? cause.message : 'Exceptions could not be loaded.'); });
    return () => { active = false; };
  }, [role]);
  const available = actions.filter(item => {
    const page = item.to.slice(1) as 'deals' | 'orders' | 'warehouses' | 'shipments' | 'payments';
    if (!canPreviewPage(role, page)) return false;
    if (!account.user) return true;
    const permissions = account.permissions;
    const map: Record<string, string> = { '/sourcing': 'sourcing.create', '/deals': 'sourcing.view', '/orders': 'procurement.view', '/warehouses': 'warehouse.view', '/shipments': 'logistics.view', '/payments': 'payments.view' };
    return permissions.includes('*') || permissions.includes(map[item.to] ?? "");
  });
  const numbers = summary ? [summary.customers, summary.sourcingRequests, summary.shipments] : null;
  return <Shell><div className="page-heading"><div><span className="text-xs text-muted-foreground">{roleLabel}</span><h1>{profile.title}</h1><p>{profile.description}</p></div></div>
    {error && <div className="notice mb-5" role="alert">Live workspace data could not be loaded. {error}<Button variant="outline" size="sm" className="ml-auto" onClick={() => location.reload()}>Retry</Button></div>}
    {numbers && <div className="metrics-grid">{[['Customers', numbers[0]], ['Active requests', numbers[1]], ['Shipments', numbers[2]]].map(([label, value]) => <div className="metric" key={String(label)}><div className="metric-top"><span>{label}</span></div><div className="metric-value">{value}</div><div className="metric-foot">Live organisation count</div></div>)}</div>}
    {canReadSummary && !summary && !error && <div className="panel p-6 mb-5" aria-live="polite">Loading live business overview…</div>}
    <section className="panel"><div className="panel-header"><div><h2>Business workspaces</h2><p>Open a workspace to review current backend records and exceptions.</p></div></div><div className="workspace-links">{available.map(({ title, detail, to, icon: Icon }) => <Link key={to} to={to as never} className="workspace-link"><span className="workspace-link-icon"><Icon size={18} /></span><span className="flex-1"><strong>{title}</strong><small>{detail}</small></span><ArrowRight size={16} /></Link>)}</div>{!available.length && <div className="empty-state">No workspaces are available for this account.</div>}</section>
    {(role === 'Operator' || role === 'Super Admin') && <section className="panel mt-5"><div className="panel-header"><div><h2>Human attention queue</h2><p>Open exceptions are the operational situations that need staff review.</p></div><Link to="/exceptions" className="text-secondary no-underline text-xs">View all <ArrowRight size={13} className="inline" /></Link></div>{exceptionError ? <div className="notice m-4" role="alert">{exceptionError}</div> : exceptions.length ? exceptions.slice(0, 5).map(item => <div className="detail-row px-5" key={item.id}><div><strong>{String(item.reference ?? item["type"] ?? item.id)}</strong><small className="block text-muted-foreground">{String(item.reason ?? "")}</small></div><span>{String(item.severity)}</span><span>{String(item.status)}</span></div>) : <div className="empty-state">No backend exceptions were returned.</div>}</section>}
  </Shell>;
}
