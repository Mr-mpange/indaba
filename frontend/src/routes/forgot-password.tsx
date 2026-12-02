import { createFileRoute } from '@tanstack/react-router';
import { AuthForm } from '@/components/mtc/auth-form';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/forgot-password')({ head: () => pageHead('Password recovery', 'Request a secure password reset link for your MTC Global account.'), component: () => <AuthForm mode="forgot" /> });