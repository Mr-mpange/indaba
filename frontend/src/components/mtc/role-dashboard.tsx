import { useEffect, useState } from "react";
import { CreditCard, PackageSearch, Ship, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { mtcDataApi } from "@/lib/mtc-api";
import { roleDashboards } from "@/lib/mtc-dashboard";
import { roles, type Role } from "@/lib/mtc-data";
import { Shell } from "./shell";
import { DemoLabel, Status } from "./shared";
import { useAccount } from "./account";

const summaryMetrics = [
  ["Customers", "customers", Users],
  ["Sourcing requests", "sourcingRequests", PackageSearch],
  ["Payment receipts", "paymentReceipts", CreditCard],
  ["Shipments", "shipments", Ship],
] as const;

export function RoleDashboard({ role, roleLabel }: { role: Exclude<Role, "Super Administrator">; roleLabel: string }) {
  const account = useAccount();
  const { permissions } = account;
  const canReadSummary = permissions.includes("*") || permissions.includes("reports.view");
  const profile = roleDashboards[role];
  const customRole = Boolean(account.user && !roles.includes(roleLabel as Role));
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof mtcDataApi.summary>> | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!canReadSummary) return;
    let current = true;
    setError("");
    void mtcDataApi.summary()
      .then(data => { if (current) setSummary(data); })
      .catch(cause => { if (current) setError(cause instanceof Error ? cause.message : "Overview data could not be loaded"); });
    return () => { current = false; };
  }, [canReadSummary, reload]);

  return <Shell hideFooter><div className="page-heading"><div><div className="flex items-center gap-2 mb-2"><span className="text-[10px] text-muted-foreground">{roleLabel}</span><DemoLabel>{canReadSummary ? "Live backend data" : "Overview"}</DemoLabel></div><h1>{customRole ? `${roleLabel} overview` : profile.title}</h1><p>{customRole ? "Overview of your organisation workspace." : profile.description}</p></div></div>
    {canReadSummary && <>{error && <div className="notice mb-5" role="alert"><span>Live overview data could not be loaded. Your workspaces are still available. {error}</span><Button variant="outline" size="sm" className="ml-auto" onClick={() => setReload(value => value + 1)}>Retry</Button></div>}{summary && <><div className="metrics-grid">{summaryMetrics.map(([label, key, Icon]) => <div className="metric" key={key}><div className="metric-top"><span>{label}</span><span className="metric-icon teal"><Icon size={16} /></span></div><div className="metric-value">{summary[key]}</div><div className="metric-foot"><Status status="Live" /></div></div>)}</div><section className="panel dashboard-chart-panel role-overview-chart"><div className="panel-header"><div><h2>Current activity by business area</h2><p>Live record counts from your organisation.</p></div><Status status="Live" /></div><div className="dashboard-line-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={[{ area: "Customers", records: summary.customers }, { area: "Sourcing", records: summary.sourcingRequests }, { area: "Receipts", records: summary.paymentReceipts }, { area: "Shipments", records: summary.shipments }]} margin={{ top: 12, right: 18, left: -12, bottom: 4 }}><CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="area" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} width={34} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 11 }} /><Line type="monotone" dataKey="records" name="Records" stroke="var(--secondary)" strokeWidth={3} dot={{ r: 4, fill: "var(--secondary)", stroke: "var(--card)", strokeWidth: 2 }} activeDot={{ r: 6 }} /></LineChart></ResponsiveContainer></div></section></>}{!summary && !error && <div className="empty-state"><p>Loading your live overview…</p></div>}</>}
  </Shell>;
}
