import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { PackageSearch, Ship, CreditCard, Users, ArrowRight } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { mtcDataApi, tradeApi, type OperationalExceptionRecord } from "@/lib/mtc-api";
import { DemoLabel, RequestDialog, Status } from "./shared";
import { Shell } from "./shell";
import { RoleDashboard } from "./role-dashboard";
import { useAccessRole, useAccount } from "./account";

type DashboardSummary = Awaited<ReturnType<typeof mtcDataApi.summary>>;
export function RevenueChart({ summary }: { summary?: DashboardSummary | null }) { const points = summary ? [{ label: "Customers", value: summary.customers }, { label: "Sourcing", value: summary.sourcingRequests }, { label: "Receipts", value: summary.paymentReceipts }, { label: "Shipments", value: summary.shipments }] : []; return <section className="panel dashboard-chart-panel"><div className="panel-header"><div><h2>Activity trend</h2><p>Live operational counts from the MTC Global backend.</p></div><Link to="/analytics" className="text-secondary no-underline text-xs">View analytics</Link></div><div className="dashboard-line-chart">{summary ? <ResponsiveContainer width="100%" height="100%"><LineChart data={points} margin={{ top: 12, right: 18, left: -18, bottom: 4 }}><CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} width={34} tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 6, fontSize: 11 }} /><Line type="monotone" dataKey="value" name="Records" stroke="var(--secondary)" strokeWidth={3} dot={{ r: 4, fill: 'var(--secondary)', stroke: 'var(--card)', strokeWidth: 2 }} activeDot={{ r: 6 }} /></LineChart></ResponsiveContainer> : <div className="empty-state">Loading live activity…</div>}</div></section>; }

function ExecutiveExceptions() {
  const [items, setItems] = useState<OperationalExceptionRecord[]>([]); const [error, setError] = useState('');
  useEffect(() => { let active = true; void tradeApi.exceptions().then(result => { if (active) setItems(result.items ?? []); }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Exceptions could not be loaded.'); }); return () => { active = false; }; }, []);
  return <section className="panel mt-5"><div className="panel-header"><div><h2>Priority exceptions</h2><p>Human intervention queue from the operations service.</p></div><Link to="/exceptions" className="text-secondary no-underline text-xs">Open queue <ArrowRight size={13} className="inline" /></Link></div>{error ? <div className="notice m-4" role="alert">{error}</div> : items.length ? items.slice(0, 5).map(item => <div className="detail-row px-5" key={item.id}><div><strong>{String(item.reference ?? item["type"] ?? item.id)}</strong><small className="block text-muted-foreground">{String(item.reason ?? '')}</small></div><span>{item.severity}</span><Status status={item.status ?? 'OPEN'} /></div>) : <div className="empty-state">No exceptions returned by the backend.</div>}</section>;
}

export function Dashboard() {
  const role = useAccessRole();
  const account = useAccount();
  const canReadSummary = !account.user || account.permissions.includes('*') || account.permissions.includes('reports.view');
  return role === "Super Admin" ? <ExecutiveDashboard key={`${role}:${account.role ?? ''}`} canReadSummary={canReadSummary} /> : <RoleDashboard key={`${role}:${account.role ?? ''}`} role={role} roleLabel={account.role ?? role} />;
}

function ExecutiveDashboard({ canReadSummary }: { canReadSummary: boolean }) {
  const account = useAccount();
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof mtcDataApi.summary>> | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [request, setRequest] = useState(false);
  useEffect(() => {
    if (!canReadSummary) return;
    let current = true;
    setError('');
    void mtcDataApi.summary().then(data => { if (current) setSummary(data); }).catch(cause => { if (current) setError(cause instanceof Error ? cause.message : 'Overview data could not be loaded.'); });
    return () => { current = false; };
  }, [canReadSummary, reload]);
  const items = summary ? [["Active customers", summary.customers, Users], ["Open requests", summary.sourcingRequests, PackageSearch], ["Shipment records", summary.shipments, Ship], ["Payment receipt records", summary.paymentReceipts, CreditCard]] as const : [];
  return <Shell hideFooter><div className="page-heading"><div><div className="flex items-center gap-2 mb-2"><span className="text-[10px] text-muted-foreground">Executive workspace</span><DemoLabel>{canReadSummary ? 'Live backend data' : 'Overview'}</DemoLabel></div><h1>Business overview</h1><p>Live organisation counts. Revenue and payment balances appear when provided by the connected finance API.</p></div>{account.user && (account.permissions.includes('*') || account.permissions.includes('sourcing.create')) && <Button variant="secondary" size="sm" onClick={() => setRequest(true)}><PackageSearch />New customer request</Button>}</div>{canReadSummary && <>{error && <div className="notice mb-5" role="alert"><span>Live overview data could not be loaded. {error}</span><Button variant="outline" size="sm" className="ml-auto" onClick={() => setReload(value => value + 1)}>Retry</Button></div>}{summary && <div className="metrics-grid">{items.map(([label, value, Icon]) => <div className="metric" key={label}><div className="metric-top"><span>{label}</span><span className="metric-icon teal"><Icon size={16} /></span></div><div className="metric-value">{value}</div><div className="metric-foot"><Status status="Live count" /></div></div>)}</div>}{!summary && !error && <div className="empty-state"><p>Loading live dashboard data…</p></div>}</>}{canReadSummary && <><RevenueChart summary={summary} /><ExecutiveExceptions /></>}{account.user && (account.permissions.includes('*') || account.permissions.includes('sourcing.create')) && <RequestDialog open={request} onClose={() => setRequest(false)} page="sourcing" />}</Shell>;
}
