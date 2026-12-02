import { createFileRoute } from '@tanstack/react-router';
import { AuthForm } from '@/components/mtc/auth-form';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/login')({
  head: () => pageHead('Sign in', 'Sign in to your MTC Global account to manage your trade requests.'),
  component: () => <AuthForm mode="login" />,
});