import { useEffect, useState } from "react";
import { ArrowLeftRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mtcDataApi } from "@/lib/mtc-api";
import { Workspace } from "./workspace";
import { Status } from "./shared";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { tradeApi } from "@/lib/mtc-api";
import { useAccount } from './account';

function amountToMinorUnits(value: string, currency: string) {
  const decimals = currency === "TZS" ? 0 : 2;
  const normalized = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) throw new Error("Enter a valid amount before requesting an exchange.");
  const [whole, fraction = ""] = normalized.split(".");
  if (fraction.length > decimals) throw new Error(`${currency} accepts at most ${decimals} decimal places.`);
  return (BigInt(whole ?? "0") * (10n ** BigInt(decimals)) + BigInt(fraction.padEnd(decimals, "0") || "0")).toString();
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

export function DigitalPaymentsWorkspace() {
  const account = useAccount();
  const canInitiatePayment = Boolean(account.user && (account.permissions.includes('*') || account.permissions.includes('payments.create')));
  const [invoices, setInvoices] = useState<any[]>([]); const [availability, setAvailability] = useState<any>(null); const [selectedInvoiceId, setSelectedInvoiceId] = useState("");
  const [phoneNumber, setPhoneNumber] = useState(""); const [authorized, setAuthorized] = useState(false); const [payment, setPayment] = useState<any>(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [now, setNow] = useState(Date.now());
  const selectedInvoice = invoices.find(invoice => invoice.id === selectedInvoiceId);
  async function refresh(silent = false) { if (!silent) setLoading(true); setError(""); try { const [invoiceRows, provider] = await Promise.all([tradeApi.snippeInvoices(), tradeApi.paymentMethods()]); setInvoices(invoiceRows); setAvailability(provider); if (!selectedInvoiceId && invoiceRows[0]) setSelectedInvoiceId(invoiceRows[0].id); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invoices could not be loaded from the backend.'); } finally { setLoading(false); } }
  useEffect(() => { const countdown = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(countdown); }, []);
  useEffect(() => { void refresh(); const interval = window.setInterval(() => { void refresh(true); if (payment?.paymentIntentId) void tradeApi.snippePaymentStatus(payment.paymentIntentId).then(setPayment).catch(() => undefined); }, 20000); return () => window.clearInterval(interval); }, [payment?.paymentIntentId]);
  async function payNow(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); if (!canInitiatePayment || !selectedInvoice || !authorized) return; setBusy(true); setError(''); setMessage(''); try { const result = await tradeApi.initiateMobileMoney({ invoiceId: selectedInvoice.id, phoneNumber, authorized: true, idempotencyKey: crypto.randomUUID() }); if (result.requiresCustomerDetails) throw new Error(`Please update the customer profile: ${result.missing.join(' and ')} required.`); setPayment(result); setMessage('Payment request sent. Authorize it on your phone; never share your PIN.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Mobile money request could not be started.'); } finally { setBusy(false); } }
  async function payLater() { if (!canInitiatePayment || !selectedInvoice || !authorized) return; setBusy(true); setError(''); setMessage(''); try { const result = await tradeApi.createSnippeCheckout({ invoiceId: selectedInvoice.id, authorized: true }); setPayment(result); setMessage('Secure fixed amount checkout created.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Checkout could not be created.'); } finally { setBusy(false); } }
  async function copyLink() { if (!payment?.shortPaymentUrl && !payment?.checkoutUrl) return; await navigator.clipboard.writeText(payment.shortPaymentUrl ?? payment.checkoutUrl); setMessage('Payment link copied.'); }
  const remainingSeconds = payment?.expiresAt ? Math.max(0, Math.floor((new Date(payment.expiresAt).getTime() - now) / 1000)) : null;
  const expiryCountdown = remainingSeconds === null ? null : remainingSeconds === 0 ? 'Expired' : `${Math.floor(remainingSeconds / 60)}m ${String(remainingSeconds % 60).padStart(2, '0')}s remaining`;
  return <Workspace page="payments" action={<Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}><RefreshCw size={14} />Refresh</Button>}><div className="two-column"><section className="panel form-section"><h2>Pay an MTC Global invoice</h2><p className="text-muted-foreground">Choose a persisted invoice. Amounts come from the invoice balance and are confirmed by Snippe.</p>{!canInitiatePayment && <div className="notice mb-3">Sign in with payment permissions to continue.</div>}{availability && !availability.enabled && <div className="notice mb-3" role="status">{availability.reason ?? `Snippe collections are currently unavailable (${availability.status.toLowerCase()}).`}</div>}<label className="field">Outstanding invoice<select value={selectedInvoiceId} onChange={event => { setSelectedInvoiceId(event.target.value); setPayment(null); setAuthorized(false); }}><option value="">Select an invoice</option>{invoices.map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.reference} · {invoice.orderReference ?? 'Order'} · {formatCurrency(Number(invoice.outstandingMinor), invoice.currency)}</option>)}</select></label>{selectedInvoice && <div className="notice mb-3"><strong>{selectedInvoice.reference}</strong><br />Order {selectedInvoice.orderReference ?? '—'} · Amount due {formatCurrency(Number(selectedInvoice.outstandingMinor), selectedInvoice.currency)}</div>}<form className="users-form" onSubmit={event => void payNow(event)}><label className="field">Tanzanian mobile money number<input required inputMode="tel" autoComplete="tel" value={phoneNumber} onChange={event => setPhoneNumber(event.target.value)} placeholder="07XXXXXXXX or 2557XXXXXXXX" /></label><label className="field flex-row items-start gap-2"><input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} />I authorize Snippe to send a one-time USSD payment request for the selected invoice.</label>{error && <p className="field-error" role="alert">{error}</p>}{message && <p className="notice" role="status">{message}</p>}<div className="flex flex-wrap gap-2"><Button type="submit" variant="secondary" disabled={busy || !selectedInvoice || !authorized || !availability?.enabled || !canInitiatePayment}>{busy ? 'Sending secure request…' : 'Pay Now · Mobile Money'}</Button><Button type="button" variant="outline" onClick={() => void payLater()} disabled={busy || !selectedInvoice || !authorized || !availability?.enabled || !canInitiatePayment}>{busy ? 'Preparing…' : 'Pay Later · Checkout Link'}</Button></div></form></section><section className="panel"><div className="panel-header"><div><h2>Payment status</h2><p>Snippe provider confirmation updates this record automatically.</p></div></div>{payment ? <><article className="detail-row"><div><strong>{payment.paymentReference ?? payment.sessionReference}</strong><small className="block text-muted-foreground">{payment.amountMinor ? formatCurrency(Number(payment.amountMinor), payment.currency ?? 'TZS') : 'Amount from invoice'}</small></div><Status status={payment.status ?? 'PENDING'} /></article>{payment.instructions && <p className="notice">{payment.instructions}</p>}{(payment.shortPaymentUrl || payment.checkoutUrl) && <div className="space-y-2"><p className="break-all text-sm">{payment.shortPaymentUrl ?? payment.checkoutUrl}</p><div className="flex gap-2"><Button variant="outline" onClick={() => void copyLink()}>Copy payment link</Button><Button variant="secondary" onClick={() => window.open(payment.shortPaymentUrl ?? payment.checkoutUrl, '_blank', 'noopener,noreferrer')}>Open checkout</Button></div></div>}<p className="text-xs text-muted-foreground">{expiryCountdown}{payment.expiresAt ? ` · Expires ${new Date(payment.expiresAt).toLocaleString()}` : ''}</p>{expiryCountdown === 'Expired' && payment.method === 'CHECKOUT' && <Button variant="secondary" disabled={busy || !authorized || !availability?.enabled} onClick={() => void payLater()}>Create replacement checkout link</Button>}</> : loading ? <div className="loading-state">Loading invoices…</div> : invoices.length ? <div className="empty-state">Choose an invoice and one of the two Snippe payment options.</div> : <div className="empty-state">No outstanding invoices were returned for this account.</div>}</section></div></Workspace>;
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
