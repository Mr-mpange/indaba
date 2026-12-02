import { createFileRoute } from '@tanstack/react-router';
import { Dashboard } from '@/components/mtc/dashboard';

export const Route = createFileRoute('/dashboard')({
  head: () => ({ meta: [{ title: 'Dashboard | MTC Global' }, { name: 'description', content: 'Your MTC Global trade workspace dashboard.' }] }),
  component: Dashboard,
});
