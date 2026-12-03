import { useEffect, useState } from 'react';
import { Search, RefreshCw, PackageSearch, CircleAlert, Activity, Columns3, List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { tradeApi } from '@/lib/mtc-api';
import { type PageKey, pages } from '@/lib/mtc-data';
import { Workspace } from './workspace';
import { Status } from './shared';
import { useAccount, useAccessRole } from './account';

type WorkPage = 'deals' | 'orders' | 'transactions' | 'payouts' | 'tracking' | 'exceptions' | 'ai-activity';
const endpoints: Record<Exclude<WorkPage, 'tracking'>, { load: () => Promise<{ items: Record<string, unknown>[] }>; columns: string[] }> = {
  deals: { load: () => tradeApi.deals(), columns: ['id', 'customerId', 'status', 'acceptedPriceMinor', 'currency', 'updatedAt'] },
  orders: { load: () => tradeApi.orders(), columns: ['reference', 'customerId', 'status', 'totalMinor', 'currency', 'createdAt'] },
  transactions: { load: () => tradeApi.transactions(), columns: ['externalReference', 'source', 'amountMinor', 'currency', 'status', 'occurredAt'] },
  payouts: { load: () => tradeApi.payouts(), columns: ['reference', 'supplierId', 'amountMinor', 'currency', 'status'] },
  exceptions: { load: () => tradeApi.exceptions(), columns: ['severity', 'workflow', 'resourceId', 'status', 'createdAt'] },
  'ai-activity': { load: () => tradeApi.aiActivity(), columns: ['provider', 'model', 'sourceMessageId', 'status', 'durationMs', 'createdAt'] },
};

export function BusinessWorkspace({ page }: { page: WorkPage }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [trackingId, setTrackingId] = useState('');
  const [searched, setSearched] = useState(false);
  const [tracking, setTracking] = useState<Record<string, unknown> | null>(null);
  const [dealView, setDealView] = useState<'pipeline' | 'table'>('pipeline');
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [resolution, setResolution] = useState('');
  const account = useAccount();
  const role = useAccessRole();
  async function load() {
    setLoading(true); setError('');
    try {
      if (page === 'tracking') { setRows([]); return; }
      const result = await endpoints[page].load();
      setRows(Array.isArray(result.items) ? result.items : []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Records could not be loaded.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [page]);
  async function searchTracking(event: React.FormEvent) {
    event.preventDefault(); if (!trackingId.trim()) return;
    setSearched(true); setLoading(true); setError(''); setTracking(null);
    try { setTracking(await tradeApi.trackShipment(trackingId.trim()) as unknown as Record<string, unknown>); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Tracking information is unavailable.'); }
    finally { setLoading(false); }
  }
  const pageMeta = pages[page as PageKey];
  return <Workspace page={page as PageKey} action={<Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw size={14} />Refresh</Button>}>
    {page === 'tracking' ? (
      <section className="panel p-5">
        <h2>Track a shipment</h2><p className="text-muted-foreground">Enter a tracking reference to retrieve the latest confirmed backend update.</p>
        <form className="tracking-search" onSubmit={searchTracking}><Search size={17} /><input aria-label="Tracking ID" placeholder="Tracking ID" value={trackingId} onChange={event => setTrackingId(event.target.value)} required /><Button variant="secondary" type="submit" disabled={loading}>Track</Button></form>
        {error && <div className="notice mt-4" role="alert">{error}</div>}
        {tracking && <div className="tracking-result"><h3>{String(tracking['reference'] ?? tracking['trackingId'] ?? trackingId)}</h3><Status status={String(tracking['status'] ?? 'Status unavailable')} /><div className="detail-row"><span>Last confirmed update</span><strong>{String(tracking['lastConfirmedAt'] ?? 'Not provided')}</strong></div><div className="detail-row"><span>Last reported location</span><strong>{String(tracking['lastConfirmedLocation'] ?? 'Not provided')}</strong></div>{Array.isArray(tracking['milestones']) && <ol className="tracking-milestones">{(tracking['milestones'] as Array<Record<string, unknown>>).map((milestone, index) => <li key={String(milestone['id'] ?? index)}><span className="tracking-dot" /><div><strong>{String(milestone['name'] ?? milestone['status'] ?? 'Milestone')}</strong><small>{String(milestone['occurredAt'] ?? 'Time not provided')}</small></div></li>)}</ol>}<p className="text-xs text-muted-foreground mt-4">This shows the last reported carrier or warehouse event. No live GPS movement is simulated.</p></div>}
        {searched && !tracking && !error && <div className="empty-state">No tracking result returned.</div>}
      </section>
    ) : (
      <section className="panel">
        <div className="panel-header"><div><h2>{pageMeta.title}</h2><p>{pageMeta.description}</p></div>{page === 'deals' && <div className="flex gap-2"><Button variant={dealView === 'pipeline' ? 'secondary' : 'outline'} size="sm" onClick={() => setDealView('pipeline')}><Columns3 size={14} />Pipeline</Button><Button variant={dealView === 'table' ? 'secondary' : 'outline'} size="sm" onClick={() => setDealView('table')}><List size={14} />Table</Button></div>}</div>
        {loading ? <div className="loading-state">Loading records…</div> : error ? <div className="notice m-4" role="alert"><CircleAlert size={16} />{error}</div> : rows.length ? page === 'deals' && dealView === 'pipeline' ? <div className="deal-pipeline">{['NEW', 'REQUIREMENTS_GATHERING', 'NEGOTIATING', 'OFFER_PRESENTED', 'CONVERTED_TO_ORDER', 'EXPIRED', 'CANCELLED'].map(stage => { const stageRows = rows.filter(row => String(row['status'] ?? '').toUpperCase() === stage); return <section key={stage} className="deal-lane"><h3>{stage.replaceAll('_', ' ')} <span>{stageRows.length}</span></h3>{stageRows.map((row, index) => <button type="button" className="deal-card" key={String(row['id'] ?? index)} onClick={() => setSelected(row)}><strong>{String(row['reference'] ?? row['id'] ?? 'Deal')}</strong><span>{String(row['customerName'] ?? row['customerId'] ?? 'Customer')}</span><Status status={stage.replaceAll('_', ' ')} /></button>)}</section>; })}</div> : <div className="table-scroll"><table className="trade-table"><thead><tr>{endpoints[page].columns.map(column => <th key={column}>{column.replace(/[A-Z]/g, char => ' ' + char).replace(/^./, char => char.toUpperCase())}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={String(row['id'] ?? row['reference'] ?? index)} onClick={() => setSelected(row)}>{endpoints[page].columns.map(column => <td key={column}>{/status|stage/i.test(column) ? <Status status={String(row[column] ?? 'Unknown')} /> : column === 'amountMinor' && row['currency'] ? new Intl.NumberFormat(undefined, { style: 'currency', currency: String(row['currency']), maximumFractionDigits: String(row['currency']) === 'TZS' ? 0 : 2 }).format(Number(row[column] ?? 0) / (String(row['currency']) === 'TZS' ? 1 : 100)) : String(row[column] ?? '—')}</td>)}</tr>)}</tbody></table></div> : <div className="business-empty-state"><span className="business-empty-icon"><Activity size={20} aria-hidden="true" /></span><span className="business-empty-eyebrow">{page === 'ai-activity' ? 'AI OPERATIONS' : 'LIVE BUSINESS RECORDS'}</span><strong>{page === 'ai-activity' ? 'No AI activity yet' : `No ${pageMeta.title.toLowerCase()} to show`}</strong><p>{page === 'ai-activity' ? 'AI runs, tool executions and escalations will appear here once recorded by the backend.' : 'New records will appear here as they are created in the connected workspace.'}</p><Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw size={14} />Refresh {page === 'ai-activity' ? 'activity' : 'records'}</Button></div>}
      </section>
    )}
    <Dialog open={!!selected} onOpenChange={open => { if (!open) { setSelected(null); setActionError(''); setResolution(''); } }}><DialogContent><DialogTitle>{String(selected?.['reference'] ?? selected?.['id'] ?? 'Record details')}</DialogTitle><DialogDescription>Business record returned by the connected backend.</DialogDescription>{selected && Object.entries(selected).map(([key, value]) => <div className="detail-row" key={key}><span>{key.replace(/[A-Z]/g, char => ' ' + char).replace(/^./, char => char.toUpperCase())}</span><strong className="max-w-[65%] break-words text-right">{value === null || value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)}</strong></div>)}{actionError && <p className="field-error" role="alert">{actionError}</p>}{page === 'exceptions' && account.user && (role === 'Operator' || role === 'Super Admin') && (account.permissions.includes('*') || account.permissions.includes('logistics.manage') || account.permissions.includes('payments.review')) && selected && !/resolved|closed/i.test(String(selected['status'])) && <div className="mt-4 space-y-3"><label className="field">Resolution note<textarea rows={3} value={resolution} onChange={event => setResolution(event.target.value)} placeholder="Describe the action taken" /></label><Button variant="secondary" disabled={actionBusy || resolution.trim().length < 4} onClick={() => { const id = String(selected['id']); setActionBusy(true); setActionError(''); void tradeApi.resolveException(id, resolution.trim()).then(async () => { setSelected(null); setResolution(''); await load(); }).catch(cause => setActionError(cause instanceof Error ? cause.message : 'Exception resolution could not be saved.')).finally(() => setActionBusy(false)); }}>{actionBusy ? 'Saving resolution…' : 'Resolve exception'}</Button></div>}</DialogContent></Dialog>
  </Workspace>;
}
