import { createFileRoute } from '@tanstack/react-router';
import { AuthForm } from '@/components/mtc/auth-form';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/register')({ head: () => pageHead('Create an account', 'Register your MTC Global account to submit and track trade requests.'), component: () => <AuthForm mode="register" /> });