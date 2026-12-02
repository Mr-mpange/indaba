import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowLeft, Chrome } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Brand } from '@/components/mtc/shell';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/auth/google')({
  head: () => pageHead('Google sign-in', 'Continue to MTC Global with Google.'),
  component: GoogleSignIn,
});

function GoogleSignIn() {
  return <main className="min-h-screen flex items-center justify-center bg-background px-6 py-10"><div className="w-full max-w-sm"><Brand /><div className="panel mt-8 p-6 text-center"><Chrome className="mx-auto mb-4 text-secondary" size={30} /><h1 className="text-xl font-semibold">Continue with Google</h1><p className="mt-3 text-sm text-muted-foreground">Google OAuth is ready for configuration. Add the backend Google client and callback settings to complete sign-in.</p><Button asChild variant="secondary" className="mt-6 w-full"><Link to="/login"><ArrowLeft />Back to sign in</Link></Button></div></div></main>;
}
