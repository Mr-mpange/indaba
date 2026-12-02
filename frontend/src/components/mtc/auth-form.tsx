import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { toast } from 'sonner';
import { mtcAuth } from '@/lib/mtc-api';
import { Button } from '@/components/ui/button';
import { Brand } from './shell';

export function AuthForm({ mode }: { mode: 'login' | 'register' | 'forgot' | 'reset' }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [name, setName] = useState(''); const [company, setCompany] = useState(''); const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  const navigate = useNavigate();
  async function submit(event: FormEvent) {
    event.preventDefault();
    // Native Enter submission and button clicks both arrive here. Ignore any
    // second submit while the first request is still in flight.
    if (busy) return;
    setError(''); setSuccess('');
    if ((mode === 'register' || mode === 'reset') && password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      if (mode === 'register') { const organisationName = company.trim() || `${name.trim()} workspace`; await mtcAuth.register(email, password, name, organisationName); setSuccess('Your account and workspace are ready.'); }
      else if (mode === 'login') { const session = await mtcAuth.login(email, password); if (session.mfaRequired) throw new Error('Multi-factor authentication is enabled. MFA challenge UI is not connected yet.'); toast.success('Signed in successfully'); await navigate({ to: '/dashboard', replace: true }); }
      else if (mode === 'forgot') { await mtcAuth.forgotPassword(email); setSuccess('If an account exists for this email, a password reset link will arrive shortly.'); }
      else { const token = new URLSearchParams(window.location.search).get('token') || window.location.hash.match(/token=([^&]+)/)?.[1]; if (!token) throw new Error('Open the password reset link from your email first.'); await mtcAuth.resetPassword(decodeURIComponent(token), password); setSuccess('Your password has been updated. You can return to your workspace.'); }
    } catch (err) { setError(err instanceof Error ? err.message : 'Please try again.'); }
    finally { setBusy(false); }
  }
  const title = { login: 'Sign in to MTC Global', register: 'Create your account', forgot: 'Reset your password', reset: 'Set a new password' }[mode];
  return <main className="min-h-screen flex items-center justify-center bg-background px-6 py-10"><div className="w-full max-w-sm"><Brand /><h1 className="text-2xl font-semibold mt-8 mb-3">{title}</h1>{mode !== 'register' && <p className="text-sm text-muted-foreground mb-6">Your Tanzania–China trade workspace.</p>}
    {success ? <div role="status" className="notice info-notice mb-5"><div><strong>{mode === 'register' ? 'Registration complete' : success}</strong>{mode === 'register' && <p className="mt-1 mb-0">{success}</p>}</div></div> : <form onSubmit={submit} className="space-y-4">
      {mode === 'register' && <><label className="field"><span>Display name</span><input autoComplete="name" required minLength={2} maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label><label className="field"><span>Company <span className="text-muted-foreground">(optional; your workspace will use your name if blank)</span></span><input autoComplete="organization" minLength={2} maxLength={200} value={company} onChange={e => setCompany(e.target.value)} /></label></>}
      {mode !== 'reset' && <label className="field"><span>Email address</span><input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>}
      {mode !== 'forgot' && <><label className="field"><span>Password</span><div className="relative"><input className="w-full pr-12" type={show ? 'text' : 'password'} minLength={8} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /><Button type="button" variant="ghost" size="icon" className="absolute right-1 top-1" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(v => !v)}>{show ? <EyeOff /> : <Eye />}</Button></div></label>{(mode === 'register' || mode === 'reset') && <label className="field"><span>Confirm password</span><input type={show ? 'text' : 'password'} minLength={8} required autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></label>}</>}
      {error && <p role="alert" aria-live="assertive" className="text-destructive text-sm">{error}</p>}
      <Button variant="secondary" type="submit" className="w-full h-11" disabled={busy}><LockKeyhole />{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Update password'}<ArrowRight /></Button>
    </form>}
    {mode === 'register' && success && <Button asChild variant="secondary" className="w-full h-11"><a href="/dashboard">Continue to dashboard<ArrowRight /></a></Button>}
    {(mode === 'login' || mode === 'register') && !success && <div className="mt-5 space-y-3"><div className="text-center text-xs text-muted-foreground">or continue with</div><Button asChild className="google-sign-in w-full h-11" variant="outline"><Link to="/auth/google"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08-.72-2.45-1.16-4.07-1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>Continue with Google</Link></Button></div>}
    <div className="flex flex-col gap-3 text-sm mt-6">{mode === 'login' ? <div className="flex items-center justify-between gap-4"><Link to="/register" className="text-secondary">Create an account</Link><Link to="/forgot-password" className="text-muted-foreground">Forgot password?</Link></div> : <Link to="/login" className="text-secondary">Back to sign in</Link>}{mode === 'reset' && success && <Link to="/dashboard">Open dashboard</Link>}</div>
  </div></main>;
}
