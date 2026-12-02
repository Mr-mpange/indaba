import { createFileRoute } from '@tanstack/react-router';
import { AuthForm } from '@/components/mtc/auth-form';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/reset-password')({ head: () => pageHead('Set a new password', 'Securely update your MTC Global password using your recovery link.'), component: () => <AuthForm mode="reset" /> });