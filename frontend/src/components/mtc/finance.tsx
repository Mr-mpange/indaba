import { useEffect, useState } from "react";
import { ArrowLeftRight, FileText, ShieldAlert, ShieldCheck, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mtcDataApi } from "@/lib/mtc-api";
import { Workspace } from "./workspace";
import { Status } from "./shared";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

function amountToMinorUnits(value: string, currency: string) {
  const decimals = currency === "TZS" ? 0 : 2;
  const normalized = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) throw new Error("Enter a valid amount before requesting an exchange.");
  const [whole, fraction = ""] = normalized.split(".");
  if (fraction.length > decimals) throw new Error(`${currency} accepts at most ${decimals} decimal places.`);
  return (BigInt(whole) * (10n ** BigInt(decimals)) + BigInt(fraction.padEnd(decimals, "0") || "0")).toString();
}

function ExchangeRequestAction({ amount, from, to, rate, rateDate, disabled, onSaved }: { amount: string; from: string; to: string; rate: number | null; rateDate: string; disabled: boolean; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [requestKey, setRequestKey] = useState("");
  const [quoteExpiresAt, setQuoteExpiresAt] = useState("");
  const converted = Number(amount) * (rate ?? 0);
  async function createRequest() {
    if (busy || rate === null) return;
    setBusy(true); setError("");
    try {
      const sourceAmountMinor = amountToMinorUnits(amount, from);
      await mtcDataApi.createExchange({
        fromCurrency: from,
        toCurrency: to,
        sourceAmountMinor,
        indicativeRate: String(rate),
        feeMinor: "0",
        quoteExpiresAt,
        idempotencyKey: requestKey,
      });
      setSaved(true);
      await onSaved();
      toast.success("Exchange request saved.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Exchange request could not be saved.";
      setError(message);
      toast.error(message);
    } finally { setBusy(false); }
  }
  function close(next: boolean) { if (!busy) { setOpen(next); if (!next) { setError(""); setSaved(false); } } }
  return <>
    <Button variant="secondary" size="sm" disabled={disabled} onClick={() => { setSaved(false); setError(""); setRequestKey(globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`); setQuoteExpiresAt(new Date(Date.now() + 15 * 60 * 1000).toISOString()); setOpen(true); }}>Request exchange</Button>
    <Dialog open={open} onOpenChange={close}><DialogContent className="exchange-request-dialog">
      <DialogTitle>{saved ? "Exchange request saved" : "Review exchange request"}</DialogTitle>
      <DialogDescription>{saved ? "Your request was recorded by the MTC Global backend." : "Confirm the amount and reference rate before saving this exchange request."}</DialogDescription>
      {saved ? <div className="exchange-request-result"><strong>{formatCurrency(Number(amount), from)} → {formatCurrency(converted, to)}</strong><span>Rate: 1 {from} = {rate?.toLocaleString(undefined, { maximumSignificantDigits: 8 })} {to}</span><Button variant="secondary" onClick={() => close(false)}>Done</Button></div> : <>
        <div className="exchange-request-summary"><div><span>Amount</span><strong>{formatCurrency(Number(amount), from)}</strong></div><div><span>Estimated to receive</span><strong>{formatCurrency(converted, to)}</strong></div><div><span>Reference rate</span><strong>1 {from} = {rate?.toLocaleString(undefined, { maximumSignificantDigits: 8 })} {to}</strong></div>{rateDate && <small>Rate date: {new Date(`${rateDate}T00:00:00`).toLocaleDateString()}</small>}</div>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="exchange-request-actions"><Button variant="outline" disabled={busy} onClick={() => close(false)}>Cancel</Button><Button variant="secondary" disabled={busy || disabled} onClick={() => void createRequest()}>{busy ? "Saving…" : "Save request"}</Button></div>
      </>}
    </DialogContent></Dialog>
  </>;
}

function formatCurrency(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: currency === "TZS" ? 0 : 2 }).format(value);
}

function ExchangeRequestsPanel() {
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  async function load() {
    setError("");
    try { const result = await mtcDataApi.exchanges(); setRequests(result.requests ?? []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Exchange requests could not be loaded."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  return <section className="panel exchange-requests-panel">
    <div className="panel-header"><div><h2>Exchange requests</h2><p>Requests saved to your organisation</p></div><Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>Refresh</Button></div>
    {error && <p className="notice" role="alert">{error}</p>}
    {loading ? <div className="empty-state">Loading exchange requests…</div> : requests.length ? <div className="exchange-requests-list">{requests.map(request => {
      const amount = Number(request.sourceAmountMinor ?? 0) / (request.fromCurrency === "TZS" ? 1 : 100);
      return <article className="exchange-request-row" key={request.id}><div className="exchange-request-pair"><strong>{request.fromCurrency}</strong><ArrowLeftRight size={15} /><strong>{request.toCurrency}</strong></div><div><span>Amount requested</span><strong>{formatCurrency(amount, request.fromCurrency)}</strong></div><div><span>Indicative rate</span><strong>1 {request.fromCurrency} = {Number(request.indicativeRate).toLocaleString(undefined, { maximumSignificantDigits: 8 })} {request.toCurrency}</strong></div><div><span>Created</span><strong>{request.createdAt ? new Date(request.createdAt).toLocaleDateString() : "—"}</strong></div><Status status={request.status ?? "DRAFT"} /></article>;
    })}</div> : <div className="empty-state"><ArrowLeftRight className="mx-auto mb-3" /><p>No exchange requests yet. Saved requests will appear here.</p></div>}
  </section>;
}

export function VerificationWorkspace() {
  const [receipts, setReceipts] = useState<any[]>([]); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  async function load() { try { const result = await mtcDataApi.receipts(); setReceipts(result.receipts ?? []); } catch (e) { setMessage(e instanceof Error ? e.message : "Receipts could not be loaded"); } }
  useEffect(() => { void load(); }, []);
  async function upload() { if (!file || busy) return; setBusy(true); setMessage(""); try { const result = await mtcDataApi.uploadReceipt(file); setFile(null); await load(); setMessage(result.processingError ? `Receipt saved, but AI extraction failed: ${result.processingError}` : "Receipt uploaded and AI extraction finished. Review the extracted details below; funds are not confirmed until matched with trusted transaction records."); } catch (e) { setMessage(e instanceof Error ? e.message : "Receipt upload failed"); } finally { setBusy(false); } }
  return <Workspace page="verification" action={<span className="text-xs text-muted-foreground">Receipt extraction and review</span>}><div className="notice mb-5"><ShieldAlert size={20} />AI reads payment details from the receipt. A successful extraction is not proof that funds were received; verification requires trusted transaction evidence.</div><section className="panel form-section"><h3>Upload payment receipt</h3><label className="upload-zone"><UploadCloud size={30} /><strong>{file?.name ?? "Choose an image or PDF"}</strong><span>Receipt details are extracted by the configured AI service</span><input className="sr-only" type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label><Button variant="secondary" className="mt-4" disabled={!file || busy} onClick={() => void upload()}><ShieldCheck />{busy ? "Uploading and extracting…" : "Upload receipt"}</Button>{message && <p className="text-sm mt-4" role="status">{message}</p>}</section><section className="panel mt-6"><div className="panel-header"><div><h2>Receipt review queue</h2><p>Extracted receipt details and verification status</p></div><Button variant="outline" size="sm" onClick={() => void load()}>Refresh</Button></div>{receipts.length ? <div className="space-y-4">{receipts.map((r) => { const extracted = r.extracted && typeof r.extracted === "object" ? r.extracted as Record<string, any> : {}; const fields = Object.entries(extracted).filter(([, field]) => field && typeof field === "object" && field.value).slice(0, 8); const warnings = Array.isArray(r.riskIndicators?.warnings) ? r.riskIndicators.warnings : []; return <article className="detail-row items-start gap-4" key={r.id}><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><strong className="truncate">{r.document?.originalName ?? `Receipt ${String(r.id).slice(0, 8)}`}</strong><Status status={r.reviewState ?? r.status ?? "PROCESSING"} /></div>{fields.length ? <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">{fields.map(([key, field]) => <div className="text-sm" key={key}><dt className="text-muted-foreground">{key.replaceAll("_", " ")}</dt><dd className="font-medium">{String(field.value)}{Number.isFinite(field.confidence) && <span className="ml-2 text-xs text-muted-foreground">{Math.round(field.confidence * 100)}% confidence</span>}</dd></div>)}</dl> : <p className="mt-2 text-sm text-muted-foreground">{r.reviewState === "PROCESSING" ? "AI extraction is in progress." : "No receipt details were extracted; this receipt needs manual review."}</p>}{warnings.length > 0 && <p className="mt-2 text-sm text-amber-700">Review notes: {warnings.join(" · ")}</p>}<p className="mt-2 text-xs text-muted-foreground">{r.status === "VERIFIED" ? "Verified against trusted transaction evidence." : "Receipt extraction does not confirm payment."}</p></div></article>; })}</div> : <div className="empty-state"><FileText className="mx-auto mb-3" /><p>No payment receipts uploaded yet.</p></div>}</section></Workspace>;
}

export function ExchangeWorkspace() {
  const [amount, setAmount] = useState("1000");
  const [from, setFrom] = useState("USD");
  const [to, setTo] = useState("CNY");
  const [rate, setRate] = useState<number | null>(null);
  const [rateDate, setRateDate] = useState("");
  const [rateLoading, setRateLoading] = useState(true);
  const [rateError, setRateError] = useState("");
  const [rateRefresh, setRateRefresh] = useState(0);
  const [requestsRefresh, setRequestsRefresh] = useState(0);
  async function refreshRequests() { setRequestsRefresh(value => value + 1); }

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setRate(null);
    setRateError("");
    setRateLoading(true);

    async function loadRate() {
      try {
        const cacheKey = `mtc.fx.${from}.${to}`;
        const cached = window.localStorage.getItem(cacheKey);
        let quote: { base: string; quote: string; date: string; rate: number } | null = null;
        if (cached) {
          const parsed = JSON.parse(cached) as { savedAt: number; quote: typeof quote };
          if (Date.now() - parsed.savedAt < 60 * 60 * 1000) quote = parsed.quote;
        }
        if (!quote) {
          const response = await fetch(`https://api.frankfurter.dev/v2/rate/${from.toLowerCase()}/${to.toLowerCase()}`, { signal: controller.signal });
          if (!response.ok) throw new Error(`Rate service returned ${response.status}`);
          quote = await response.json();
          if (quote?.base?.toUpperCase() !== from || quote?.quote?.toUpperCase() !== to || !Number.isFinite(Number(quote.rate)) || Number(quote.rate) <= 0) {
            throw new Error(`A ${from} to ${to} reference rate is unavailable.`);
          }
          window.localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), quote }));
        }
        if (current && quote) {
          setRate(Number(quote.rate));
          setRateDate(quote.date);
        }
      } catch (cause) {
        if (current && !controller.signal.aborted) setRateError(cause instanceof Error ? cause.message : "Could not load an exchange rate.");
      } finally {
        if (current) setRateLoading(false);
      }
    }
    void loadRate();
    return () => { current = false; controller.abort(); };
  }, [from, to, rateRefresh]);

  const amountValue = Number(amount);
  const validAmount = Number.isFinite(amountValue) && amountValue > 0;
  const converted = validAmount && rate !== null ? amountValue * rate : null;
  const currencyDigits: Record<string, number> = { TZS: 0, USD: 2, CNY: 2 };
  function formatCurrency(value: number, currency: string) {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: currencyDigits[currency] ?? 2 }).format(value);
  }

  return <Workspace page="exchange" action={<ExchangeRequestAction amount={amount} from={from} to={to} rate={rate} rateDate={rateDate} disabled={!validAmount || rate === null || rateLoading || !!rateError} onSaved={refreshRequests} />}>
    <section className="panel exchange-quote-panel">
      <div className="exchange-quote-heading"><div><span className="exchange-eyebrow">Currency converter</span><h2>Exchange rate</h2><p>Convert between Tanzanian shillings, US dollars and Chinese yuan.</p></div><span className="exchange-icon"><ArrowLeftRight /></span></div>
      <div className="exchange-form">
        <label className="field">Amount<input aria-label="Amount to convert" type="number" min={from === "TZS" ? "1" : "0.01"} step={from === "TZS" ? "1" : "0.01"} value={amount} onChange={event => setAmount(event.target.value)} /></label>
        <label className="field">From<select aria-label="Source currency" value={from} onChange={event => { const next = event.target.value; if (next === to) setTo(from); setFrom(next); }}>{["USD", "TZS", "CNY"].map(currency => <option key={currency}>{currency}</option>)}</select></label>
        <button className="exchange-swap" type="button" aria-label="Swap currencies" onClick={() => { setFrom(to); setTo(from); }}><ArrowLeftRight size={17} /></button>
        <label className="field">To<select aria-label="Target currency" value={to} onChange={event => { const next = event.target.value; if (next === from) setFrom(to); setTo(next); }}>{["CNY", "USD", "TZS"].map(currency => <option key={currency}>{currency}</option>)}</select></label>
        <div className="exchange-conversion" aria-live="polite">
          {rateLoading ? <span>Loading reference rate…</span> : rateError ? <><span className="text-destructive">{rateError}</span><Button type="button" variant="outline" size="sm" className="mt-2 self-start" onClick={() => setRateRefresh(value => value + 1)}>Retry rate lookup</Button></> : rate !== null && converted !== null ? <><span className="exchange-converted-label">Converted amount</span><strong>{formatCurrency(converted, to)}</strong><span>1 {from} = {rate.toLocaleString(undefined, { maximumSignificantDigits: 8 })} {to}{rateDate && <> · Reference date {new Date(`${rateDate}T00:00:00`).toLocaleDateString()}</>}</span></> : null}
        </div>
      </div>
    </section>
    <div key={requestsRefresh}><ExchangeRequestsPanel /></div>
  </Workspace>;
}
